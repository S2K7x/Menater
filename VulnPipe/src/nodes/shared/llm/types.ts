/**
 * Contrat commun à tous les fournisseurs de LLM.
 *
 * `CLAUDE.md` §1 pose le low-cost comme promesse non négociable, mais ne dit
 * pas QUEL moteur : un utilisateur peut vouloir du 100 % local (Ollama), un
 * autre payer une API rapide. Les nodes de détection ne doivent donc jamais
 * connaître le fournisseur — ils reçoivent un `LlmClient` et rien d'autre.
 *
 * PHASE_3 impose `src/nodes/shared/` pour tout ce qui est générique : c'est ici.
 */

/**
 * Sous-ensemble de JSON Schema commun à tous les fournisseurs.
 *
 * Volontairement minimal : chaque fournisseur a son dialecte (Gemini utilise
 * un sous-ensemble OpenAPI, Ollama passe le schéma à une grammaire GBNF,
 * OpenAI exige `additionalProperties: false`). On ne garde que ce qui est
 * supporté partout, et chaque adaptateur traduit.
 */
export interface JsonSchema {
  type: 'object';
  properties: Record<string, JsonSchemaProperty>;
  required: string[];
}

export interface JsonSchemaProperty {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array';
  description?: string;
  enum?: string[];
  items?: JsonSchemaProperty;
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
}

/**
 * Profondeur de raisonnement demandée au modèle.
 *
 * C'est le levier coût/qualité le plus direct sur les modèles Claude : plus
 * l'effort est élevé, plus le modèle réfléchit avant de répondre — donc plus il
 * consomme de jetons de raisonnement, qui sont facturés comme des jetons de
 * sortie même si l'utilisateur ne les voit jamais.
 *
 * On l'expose comme un RÉGLAGE (porté par le client), pas comme un paramètre de
 * requête : c'est un arbitrage que la personne pose une fois pour toutes, pas
 * une décision que chaque node devrait prendre.
 *
 * Ignoré sans erreur par les fournisseurs qui ne le connaissent pas.
 */
export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export const EFFORT_LEVELS: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max'];

export interface LlmRequest {
  system: string;
  user: string;
  /** Schéma de sortie. Sans lui, les modèles répondent en prose — vérifié. */
  schema: JsonSchema;
  /** 0 = déterministe. Ignoré par les fournisseurs qui le refusent (voir anthropic.ts). */
  temperature?: number;
  maxOutputTokens?: number;
}

export interface LlmUsage {
  input_tokens: number;
  output_tokens: number;
  /**
   * Part de `input_tokens` relue depuis le cache du fournisseur, quand il
   * l'expose. Facturée ~10 % du tarif d'entrée.
   *
   * Comptée à part et jamais soustraite de `input_tokens` : le fournisseur les
   * annonce comme des jetons d'entrée, et un total qui ne correspondrait pas à
   * la facture serait pire qu'un total incomplet.
   */
  cached_input_tokens?: number;
  /**
   * Tokens de raisonnement interne, quand le fournisseur les expose.
   *
   * À surveiller de près : sur gemini-3.5-flash, un verdict de 104 tokens de
   * sortie en a consommé 634 de raisonnement — 6× le coût visible. C'est le
   * poste de dépense qui décide si la promesse low-cost tient.
   */
  thinking_tokens?: number;
  /**
   * Coût réel en dollars, quand le fournisseur le renvoie.
   * OpenRouter l'expose dans `usage.cost` — c'est la seule source fiable :
   * un calcul maison à partir d'une grille tarifaire est faux dès qu'un prix
   * change ou qu'un routeur bascule vers un autre modèle en cours de route.
   */
  cost_usd?: number;
  /**
   * Fournisseur réellement sollicité derrière un routeur.
   * `openrouter/free` peut servir la requête depuis n'importe quel modèle
   * gratuit : sans ce champ, un rapport ne sait pas qui l'a produit.
   */
  upstream_provider?: string;
  /** Modèle réellement utilisé, s'il diffère de celui demandé (routeurs). */
  resolved_model?: string;
}

export interface LlmResponse<T = unknown> {
  /** JSON déjà parsé et conforme au schéma demandé. */
  parsed: T;
  /** Texte brut renvoyé — conservé pour diagnostic quand le parse échoue. */
  raw: string;
  provider: string;
  model: string;
  usage: LlmUsage;
  latency_ms: number;
}

export interface LlmClient {
  readonly provider: string;
  readonly model: string;
  complete<T = unknown>(request: LlmRequest): Promise<LlmResponse<T>>;
}

/** Erreur normalisée : les nodes ne doivent pas connaître les codes de chaque API. */
export class LlmError extends Error {
  readonly provider: string;
  readonly kind: LlmErrorKind;
  /** true si un nouvel essai a une chance d'aboutir. */
  readonly retryable: boolean;

  constructor(provider: string, kind: LlmErrorKind, message: string, retryable: boolean) {
    super(message);
    this.name = 'LlmError';
    this.provider = provider;
    this.kind = kind;
    this.retryable = retryable;
  }
}

export type LlmErrorKind =
  | 'auth' // clé absente ou invalide
  | 'rate_limit' // quota dépassé
  | 'unavailable' // serveur injoignable ou tombé (fréquent en local)
  | 'bad_output' // réponse non conforme au schéma
  | 'unknown';

/** Statuses whose whole meaning is "ask somewhere else". */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * The destination by HOST alone — never its path and never its query.
 *
 * A configured base URL can carry a token in either half, and this sentence is
 * printed in a scan report. `null` when the header is not a URL at all.
 */
function redirectHost(location: string, from: string): string | null {
  try {
    return new URL(location, from).host || null;
  } catch {
    return null;
  }
}

/**
 * `fetch`, and a reply is never allowed to choose where the next request goes.
 *
 * Every call this module makes is a POST carrying two things worth stealing:
 * the api key, in a header, and the analysed SOURCE CODE, in the body. Node
 * follows a redirect by default and the specification strips exactly one
 * header across an origin — measured on 22.22.2, two servers, one hop:
 * `authorization` ABSENT at the second host, `x-goog-api-key` DELIVERED, and
 * on a 307 or 308 the whole body replayed there. So `Authorization` was safe
 * by an accident of the specification and nothing else was.
 *
 * The rule is therefore the narrowest one that covers every caller here: a
 * redirect is never followed on a WRITE, and every call in this directory is
 * one. The console's `fetchWithDeadline` also allows a same-host hop, because
 * it has GET callers and a trailing-slash 301 is the commonest redirect there
 * is; this half has none, so that branch would be a guard written for a state
 * it can never see.
 *
 * A 3xx carrying no `Location` redirected nothing, and is handed back as the
 * answer it is rather than dressed up as a redirect that did not happen.
 */
export async function fetchNoRedirect(
  provider: string,
  url: string,
  init: RequestInit
): Promise<Response> {
  // `manual` hands back the 3xx itself instead of undici deciding the next
  // address for us.
  const response = await fetch(url, { ...init, redirect: 'manual' });

  if (!REDIRECT_STATUSES.has(response.status)) return response;
  const location = response.headers.get('location');
  if (!location) return response;

  // Node keeps the socket checked out of the pool until the body is read or
  // cancelled, and nobody is going to read this one.
  await response.body?.cancel().catch(() => undefined);

  const host = redirectHost(location, url);
  throw new LlmError(
    provider,
    'unknown',
    `${provider}: the address answered HTTP ${response.status} and redirected this call `
      + `${host ? `to ${host}` : 'to an address that is not a valid URL'}. VulnPipe does not `
      + 'follow that: this request carries the analysed source code and the api key, so the '
      + 'destination would be chosen by whoever answered. Point the provider base URL at the '
      + 'final address.',
    // Asking the same endpoint again returns the same 3xx. A retry here spends
    // a paid call to learn what is already known.
    false
  );
}

/**
 * The cause code behind a `fetch` rejection, or `null` when it carries none.
 *
 * One walk over `err.cause`, so a caller that needs to know WHICH fault it was
 * does not re-type the lookup by hand. Only `describeFetchError` and the local
 * provider's `ollama serve` hint need it.
 */
export function fetchErrorCode(err: unknown): string | null {
  const cause = (err as { cause?: unknown } | undefined)?.cause as { code?: unknown } | undefined;
  return typeof cause?.code === 'string' ? cause.code : null;
}

/**
 * The code table, and it is the CONSOLE's table.
 *
 * `dashboard/server/http.ts` reached this conclusion first and its sentences
 * are the ones an operator has already read on the Health tab, the Ingestion
 * tab, Settings → MCP and the Lookup tab. The same refusal must not be
 * described two different ways depending on which half of the product
 * answered, so where both tables word a code they word it identically, and
 * `transport-error.test.ts` compares them. Separate packages: there is no
 * module both halves could import.
 *
 * `ERR_SSL_WRONG_VERSION_NUMBER` is this half's own addition, measured below.
 * A base URL is operator-typed on every adapter here, including at a local
 * model server that speaks plain HTTP, so `https://` in front of it is the
 * ordinary mistake rather than a corner. A code one half has not met is
 * coverage, not a disagreement.
 */
const EXPLAINED: Record<string, string> = {
  ECONNREFUSED: 'connection refused — nothing is listening at that address',
  ENOTFOUND: 'the host cannot be found — check the domain name',
  EAI_AGAIN: 'the name could not be resolved — the DNS server did not answer',
  EHOSTUNREACH: 'the host is unreachable from this machine',
  ENETUNREACH: 'the network is unreachable from this machine',
  ETIMEDOUT: 'the connection timed out — a firewall, or the host is switched off',
  ECONNRESET: 'the connection was reset by the other end',
  UND_ERR_SOCKET: 'the other end closed the connection before answering',
  UND_ERR_CONNECT_TIMEOUT: 'the connection could not be established in time',
  CERT_HAS_EXPIRED: 'the TLS certificate has expired',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'the TLS certificate is self-signed and not trusted here',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'the TLS certificate could not be verified',
  ERR_SSL_WRONG_VERSION_NUMBER: 'the other end did not answer TLS — is the address really https',
  ERR_INVALID_URL: 'that is not a valid address',
};

/**
 * Why a call could not be MADE, in words an operator can act on.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS EXISTS
 *
 * Node's `fetch` rejects every transport fault with the identical
 * `TypeError: "fetch failed"`. The reason is one level down in `err.cause`,
 * and all four adapters read `(error as Error).message` — so a hostname with a
 * typo, a model server that is switched off, a firewall and an `https` base
 * URL pointed at a plain-HTTP listener reached the scan report as those two
 * words. It is the trap this project records for `pg` (an empty message,
 * "an unreachable database became a failure with no cause") pointing the other
 * way: this message is not empty, it is merely worthless.
 *
 * MEASURED, NOT ASSUMED. Against Node 22.23.5's `fetch`:
 *
 *   refused port   TypeError "fetch failed" → cause.code ECONNREFUSED
 *   unknown host   → cause.code ENOTFOUND
 *   peer hung up   → cause.code UND_ERR_SOCKET, cause.message "other side closed"
 *   blocked port   → cause.message "bad port", and NO code at all
 *   https on plain → cause.code ERR_SSL_WRONG_VERSION_NUMBER, and a
 *                    cause.message of 150 characters of OpenSSL C file paths
 *   deadline fired DOMException, name "TimeoutError", NO cause
 *   aborted        DOMException, name "AbortError", NO cause
 *
 * The "bad port" line is why the code table alone is not enough: a cause can
 * carry a message and no code, and falling through to "fetch failed" for it
 * would rebuild the defect inside its own fix. The OpenSSL line is why the
 * code is named and that message is not quoted.
 *
 * These sentences are not in a catalogue, for the reason the root `CLAUDE.md`
 * gives for the engine's own strings: they are produced by infrastructure,
 * they live where they are produced, and they are English.
 */
export function describeFetchError(err: unknown): string {
  const e = err as { name?: string; message?: string } | undefined;

  // Our own deadline fired — `AbortSignal.timeout` on three adapters, the
  // SDK's on the fourth. The host accepted the connection, so nothing here
  // may send somebody to check an address or whether a service is running.
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError') {
    return 'the host did not answer before the deadline expired';
  }

  const code = fetchErrorCode(err);
  if (code !== null) return `${EXPLAINED[code] ?? `the call failed with ${code}`} (${code})`;

  // A cause with words but no code — "bad port" is the measured example.
  const causeMessage =
    ((err as { cause?: { message?: string } } | undefined)?.cause?.message ?? '').trim();
  if (causeMessage !== '') return causeMessage;

  // No cause at all. The outer message is still better than nothing, EXCEPT
  // when it is the one word that started all this.
  const own = (e?.message ?? '').trim();
  if (own !== '' && own !== 'fetch failed') return own;

  return `the call failed with no reason given (${(err as Error)?.constructor?.name ?? typeof err})`;
}

/**
 * Reads a provider's answer without putting a JSON parser in charge of the
 * diagnosis.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS EXISTS
 *
 * All three HTTP adapters read their answer with `await response.json()`,
 * placed AFTER the try that catches a call which could not be made and BEFORE
 * the status classification. So a refusal whose body is not JSON never reached
 * the classification at all: `response.json()` threw a `SyntaxError` about
 * JSON syntax, naming neither the provider nor the status — and `withRetry`
 * only retries an `LlmError`, so the retry went with it.
 *
 * MEASURED on Node 22.23.5, real loopback sockets, one server per shape:
 *
 *   answer                     before                              requests
 *   429 + text/html page       SyntaxError: Unexpected token '<'   1
 *   429 + JSON error (control) LlmError rate_limit, retryable      3
 *   401 + empty body           SyntaxError: Unexpected end of…     1
 *   502 + text/html page       SyntaxError: Unexpected token '<'   1
 *   200, body cut after head   TypeError: terminated               1
 *   200 + literal `null`       TypeError: Cannot read properties…  1
 *
 * The first row is the ordinary shape of a rate limit imposed by a gateway in
 * front of a provider rather than by the provider: Cloudflare answers HTML
 * carrying `error code: 1015`. So the one refusal `withRetry` was written for
 * was the one it could not see.
 *
 * ---------------------------------------------------------------------------
 * THE THREE STATES, KEPT DISTINCT
 *
 * `response.text()` rejects AFTER the status line is already in — a truncated
 * `content-length`, a connection the other end drops mid-answer. Reporting
 * that as an empty body sends somebody looking for the intermediary that
 * answered nothing when the fault is the network, so *unread*, *empty* and
 * *present but not a JSON object* are three sentences and not one.
 *
 * A body that PARSES is not therefore readable: `null`, a number and a string
 * are valid JSON naming no field, and `null.error` throws. What is handed back
 * is always an object, so a caller reading a field off it cannot crash.
 *
 * The quoted text is clipped and flattened to one line: it is chosen by
 * whoever answered, it is persisted in the run journal, and it is printed in a
 * scan report.
 */
export interface ProviderBody<T> {
  /**
   * The provider's own answer, or an EMPTY object when the body was not a
   * readable JSON object — never `null`, so a field read cannot throw.
   */
  json: T;
  /**
   * What arrived instead, as a sentence a caller can put after its status.
   * `null` when `json` really is the provider's answer.
   */
  unreadable: string | null;
}

/**
 * Enough of a foreign answer to recognise who sent it, on one line.
 *
 * Clipped and flattened because the text is chosen by whoever answered, it is
 * persisted in the run journal, and it is printed in a scan report.
 */
export function quoteBody(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > 120 ? `${oneLine.slice(0, 120)}…` : oneLine;
}

export async function readProviderBody<T>(response: Response): Promise<ProviderBody<T>> {
  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    // Measured: `TypeError: terminated`, cause `other side closed`, code
    // `UND_ERR_SOCKET`. The cause is the half that says what happened.
    const cause = (error as { cause?: { message?: string } }).cause?.message;
    return {
      json: {} as T,
      unreadable: `the answer was cut before it could be read (${cause ?? (error as Error).message})`,
    };
  }

  if (text.trim() === '') return { json: {} as T, unreadable: 'the body is empty' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    const type = response.headers.get('content-type')?.split(';')[0]?.trim();
    return {
      json: {} as T,
      unreadable: `the body is not JSON${type ? ` (${type})` : ''}: ${quoteBody(text)}`,
    };
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { json: {} as T, unreadable: `the body is JSON but not an object: ${quoteBody(text)}` };
  }

  return { json: parsed as T, unreadable: null };
}

/**
 * Réessaie un appel sur erreur transitoire (quota, serveur indisponible).
 *
 * Motivé par une observation : sur le palier gratuit Gemini (20 requêtes/min),
 * un scan de 7 routes fait échouer les dernières en `RESOURCE_EXHAUSTED`. Sans
 * reprise, la pipeline rend un rapport incomplet alors qu'il suffisait
 * d'attendre onze secondes — l'API donne d'ailleurs le délai à respecter.
 *
 * Les erreurs non transitoires (`auth`, `bad_output`) ne sont jamais réessayées :
 * insister sur une clé invalide ne fait que perdre du temps.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI DU JITTER, ET POURQUOI IL N'ÉTAIT PAS NÉCESSAIRE AVANT
 *
 * Tant que la détection analysait ses routes une par une, un seul appel
 * pouvait être en attente : le moment de la reprise n'avait aucune importance.
 * Depuis que les routes partent par lots (`orchestration/pool.ts`), quatre
 * appels franchissent le plafond de quota au même instant, reçoivent le même
 * délai suggéré, et repartiraient TOUS ENSEMBLE — pour se faire refuser en
 * bloc une deuxième fois. C'est le troupeau qui se reforme.
 *
 * `full jitter` : on tire au hasard dans [0, délai]. Le délai suggéré par
 * l'API reste un PLANCHER — il dit « pas avant », l'ignorer serait garantir un
 * second refus — et le hasard ne joue que sur ce qu'on ajoute au-dessus.
 * ---------------------------------------------------------------------------
 */
export interface RetryOptions {
  attempts?: number;
  onWait?: (ms: number, attempt: number) => void;
  /** Injectable pour rendre les tests déterministes. */
  random?: () => number;
  /**
   * L'attente elle-même, injectable.
   *
   * Un test qui vérifie le CALCUL du délai n'a aucune raison de le SUBIR :
   * il dormait plusieurs secondes pour vérifier une multiplication, ce qui le
   * rendait le premier à rougir dès que la machine était chargée — un test
   * intermittent qu'on finit par ignorer, donc un test qui ne sert plus.
   */
  sleep?: (ms: number) => Promise<void>;
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const attempts = options.attempts ?? 3;
  const random = options.random ?? Math.random;
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const isRetryable =
        error instanceof LlmError && error.retryable && error.kind !== 'bad_output';
      if (!isRetryable || attempt === attempts) break;

      // L'API indique souvent le délai à respecter : on le suit plutôt que
      // de deviner. Sinon, doublement classique.
      const hinted = /retry in ([\d.]+)\s*s/i.exec((error as Error).message)?.[1];
      const floorMs = hinted ? Math.ceil(Number(hinted) * 1000) + 500 : 0;
      const backoffMs = 2000 * 2 ** (attempt - 1);
      // Le plancher imposé par l'API est respecté ; le jitter s'ajoute par
      // dessus, il ne raccourcit jamais l'attente demandée.
      const waitMs = floorMs + Math.round(random() * (floorMs > 0 ? 1000 : backoffMs));
      options.onWait?.(waitMs, attempt);
      await (options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms))))(waitMs);
    }
  }

  throw lastError;
}

/**
 * Parse la sortie d'un modèle en tolérant les écarts les plus courants.
 *
 * Même sous contrainte de schéma, certains modèles encadrent le JSON de
 * balises markdown. On nettoie plutôt que d'échouer, mais on ne devine jamais
 * le contenu : si rien ne parse, on lève une LlmError `bad_output` avec le
 * texte brut pour que le diagnostic reste possible.
 */
export function parseJsonOutput<T>(provider: string, raw: string): T {
  const attempts = [
    raw,
    raw.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, ''),
    raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1),
  ];

  for (const candidate of attempts) {
    if (!candidate) continue;
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // essai suivant
    }
  }

  throw new LlmError(
    provider,
    'bad_output',
    `Réponse non parsable en JSON. Texte brut : ${raw.slice(0, 300)}`,
    true
  );
}

/**
 * Longueur minimale, en caractères, à partir de laquelle marquer un préfixe
 * pour le cache du fournisseur.
 *
 * Les API refusent de mettre en cache un préfixe trop court (de l'ordre du
 * millier de tokens) ; ~4 caractères par token est l'approximation déjà
 * retenue par `orchestration/estimator.ts`. En dessous du seuil, marquer
 * reviendrait à payer la prime d'écriture pour un bloc qui ne sera jamais relu.
 *
 * Vit ICI et non dans `anthropic.ts` parce que deux adaptateurs s'en servent,
 * et que le second ne doit pas charger le SDK Anthropic pour lire une constante.
 */
export const CACHE_MIN_SYSTEM_CHARS = 4_000;

/**
 * Rend un prompt système sous forme de bloc marqué pour le cache, ou tel quel
 * s'il est trop court pour que ce soit utile.
 *
 * Le texte envoyé est identique dans les deux cas : le marquage ne change ni
 * ce que le modèle voit, ni le verdict rendu. C'est une facture, pas un
 * comportement — d'où l'absence de réglage pour l'éteindre.
 */
export function cacheableSystem(system: string): string | Array<Record<string, unknown>> {
  if (system.length < CACHE_MIN_SYSTEM_CHARS) return system;
  return [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }];
}
