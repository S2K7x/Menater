/**
 * Fournisseur Anthropic (Claude) via le SDK officiel `@anthropic-ai/sdk`.
 *
 * Deux usages dans VulnPipe :
 *  - comme moteur d'un node de détection, si l'utilisateur préfère payer
 *    plutôt que faire tourner un modèle local ;
 *  - comme master en Phase 5, appelé par l'Agrégateur (CLAUDE.md §2).
 *
 * ============================================================================
 * CONTRAINTES D'API À NE PAS OUBLIER (SDK 0.117.1)
 *
 *  1. `temperature` est REFUSÉ (HTTP 400) sur les modèles récents
 *     (Opus 5, Sonnet 5, Opus 4.7/4.8). C'est le piège n°1 d'une couche
 *     multi-fournisseurs : le contrat `LlmRequest` porte un `temperature`
 *     que Gemini, Ollama et OpenAI acceptent — ici il doit être IGNORÉ,
 *     pas transmis. Le déterminisme se pilote par le prompt.
 *  2. Le prefill de tour assistant (« {"vulnerability": ») est également
 *     refusé sur ces modèles. Pour contraindre le JSON, on passe par
 *     `output_config.format` (sorties structurées), pas par un prefill.
 *  3. `max_tokens` : ~16000 en non-streaming (au-delà, risque de timeout HTTP
 *     côté SDK). On reste sous ce seuil, un verdict est court.
 *  4. La pensée est active par défaut sur Opus 5 et compte dans `max_tokens`.
 * ============================================================================
 */

import Anthropic from '@anthropic-ai/sdk';

import {
  cacheableSystem,
  describeFetchError,
  fetchNoRedirect,
  LlmError,
  parseJsonOutput,
  quoteBody,
  withRetry,
  type EffortLevel,
  type RetryOptions,
  type LlmClient,
  type LlmRequest,
  type LlmResponse,
} from './types.ts';

/** Modèle par défaut : le plus capable, cf. rôle d'arbitre en Phase 5. */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5';

export interface AnthropicOptions {
  apiKey?: string;
  model?: string;
  maxTokens?: number;
  /** Profondeur de raisonnement. Absent = défaut du modèle (`high`). */
  effort?: EffortLevel;
  /**
   * Réglage de la reprise sur erreur transitoire.
   *
   * Exposé pour les TESTS : sans lui, vérifier qu'une panne est bien signalée
   * demanderait d'attendre les vraies temporisations. La valeur de production
   * est le défaut de `withRetry` — il n'y a rien à régler pour l'utilisateur.
   */
  retry?: RetryOptions;
  /**
   * The SDK's OWN retry layer, which sits under `retry` above.
   *
   * Exposed for the same reason and on the same terms: the SDK re-issues
   * anything its transport throws, so a test asserting that a refusal is
   * reported would sit through the real backoff — 8.3 s for six of them here,
   * and an intermittent test is one people learn to ignore. Absent leaves the
   * SDK's own default untouched, so production behaviour is unchanged.
   */
  maxRetries?: number;
  /**
   * The SDK's request deadline, on the same terms as the two above.
   *
   * The other three adapters take `timeoutMs` and pass it to
   * `AbortSignal.timeout`; this one leaves the deadline to the SDK, whose
   * default is TEN MINUTES — so the branch that reports an expired deadline
   * could not be driven by a test at all, which is measurably why it was
   * reporting a timeout as a host it could not reach. Measured: 153 ms with
   * this set. Absent leaves the SDK's default untouched, so production
   * behaviour is unchanged.
   *
   * (A testability affordance present on three adapters out of four is the
   * `GeminiOptions` lesson this directory has already paid for once.)
   */
  timeoutMs?: number;
}

export class AnthropicClient implements LlmClient {
  readonly provider = 'anthropic';
  readonly model: string;

  private readonly client: Anthropic;
  private readonly maxTokens: number;
  private readonly effort?: EffortLevel;
  private readonly retry?: RetryOptions;

  constructor(options: AnthropicOptions = {}) {
    // A reply must not choose where the next request goes — see
    // `fetchNoRedirect`. This adapter needs it as much as the other three: the
    // SDK reads `ANTHROPIC_BASE_URL`, so the endpoint is operator-configured
    // the same way, and it authenticates with `x-api-key`, which the
    // specification does NOT strip across an origin. Measured on 22.22.2
    // against a real 307: the key AND the analysed code arrived at the second
    // host, and the SDK reported success.
    const transport = {
      fetch: (url: string | URL | Request, init?: RequestInit) =>
        fetchNoRedirect('anthropic', String(url), init ?? {}),
      ...(options.maxRetries === undefined ? {} : { maxRetries: options.maxRetries }),
      ...(options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
    };
    // Le SDK résout aussi ANTHROPIC_API_KEY / profil `ant auth login` seul.
    this.client = options.apiKey
      ? new Anthropic({ apiKey: options.apiKey, ...transport })
      : new Anthropic(transport);
    this.model = options.model ?? DEFAULT_ANTHROPIC_MODEL;
    this.maxTokens = options.maxTokens ?? 8_000;
    this.effort = options.effort;
    this.retry = options.retry;
  }

  async complete<T>(request: LlmRequest): Promise<LlmResponse<T>> {
    // La reprise sur erreur transitoire n'était câblée que sur Gemini. Un 429
    // ou un 529 côté Anthropic faisait donc perdre la route pour de bon —
    // et une route non analysée n'est pas une route saine.
    return withRetry(() => this.completeOnce<T>(request), this.retry);
  }

  private async completeOnce<T>(request: LlmRequest): Promise<LlmResponse<T>> {
    const started = Date.now();

    try {
      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: this.maxTokens,
        // Le prompt système part en BLOC MARQUÉ POUR LE CACHE quand il est
        // assez long pour que ce soit permis. C'est le seul texte strictement
        // invariant d'un scan : mêmes consignes et mêmes exemples de
        // calibration pour les quarante routes. Sans marquage, on repayait
        // ce préfixe plein tarif à chaque route ; avec, la première le paie
        // et les suivantes le relisent à 10 %.
        //
        // Le seuil vient de l'API : en dessous d'un millier de tokens un bloc
        // n'est pas mis en cache, et le marquer coûterait la prime d'écriture
        // sans jamais rien rendre. On estime en caractères (~4 par token),
        // parce que le compte exact n'est connu qu'après l'appel.
        system: cacheableSystem(request.system),
        messages: [{ role: 'user', content: request.user }],
        // Sorties structurées — remplace le prefill, refusé sur ces modèles.
        output_config: {
          format: {
            type: 'json_schema',
            schema: { ...request.schema, additionalProperties: false },
          },
          // Omis quand l'utilisateur n'a rien choisi : le défaut du modèle
          // (`high`) vaut mieux qu'une valeur qu'on aurait inventée.
          ...(this.effort ? { effort: this.effort } : {}),
        },
        // `temperature` volontairement ABSENT : 400 sur les modèles récents.
      } as Anthropic.MessageCreateParamsNonStreaming);

      // THE SHAPE YOU CAST TO IS A CLAIM, NOT A FACT, and it is checked
      // BEFORE any field is read off it. Once the status is a success the SDK
      // hands back whatever the far end sent, so a gateway or captive portal
      // answering 200 with an HTML page makes `message.content` undefined and
      // a body of literal `null` makes `message` itself null. Both then
      // reached a scan report as V8's own « Cannot read properties of … »,
      // naming neither Anthropic nor the fact that a call was made. Measured
      // on a real socket against SDK 0.117.1.
      //
      // It sits above the `stop_reason` read below, and the first version did
      // not: that read is a field access too, so on a null answer it threw
      // before the guard — the defect this guard exists to remove, rebuilt
      // one line above it. A test caught it.
      const envelope = message as unknown as { content?: unknown } | null;
      if (!envelope || typeof envelope !== 'object' || !Array.isArray(envelope.content)) {
        throw new LlmError(
          'anthropic',
          'bad_output',
          'Anthropic answered a success status and the answer is not a message: '
            + quoteBody(typeof message === 'string' ? message : JSON.stringify(message)),
          true
        );
      }

      if (message.stop_reason === 'refusal') {
        throw new LlmError(
          'anthropic',
          'bad_output',
          "Claude a refusé la requête (classificateurs de sécurité). L'analyse n'a pas eu lieu : ne pas considérer cette route comme saine.",
          false
        );
      }

      const raw = message.content
        .filter((block): block is Anthropic.TextBlock => block.type === 'text')
        .map((block) => block.text)
        .join('');

      if (!raw) {
        throw new LlmError(
          'anthropic',
          'bad_output',
          `Réponse sans texte (stop_reason=${message.stop_reason}).`,
          true
        );
      }

      return {
        parsed: parseJsonOutput<T>('anthropic', raw),
        raw,
        provider: this.provider,
        model: this.model,
        usage: {
          input_tokens: message.usage.input_tokens,
          output_tokens: message.usage.output_tokens,
          // Les jetons relus depuis le cache sont facturés à 10 % : les
          // confondre avec des jetons d'entrée pleins ferait afficher une
          // dépense que personne n'a payée.
          cached_input_tokens:
            (message.usage.cache_read_input_tokens ?? 0) || undefined,
        },
        latency_ms: Date.now() - started,
      };
    } catch (error) {
      if (error instanceof LlmError) throw error;

      // Exceptions typées du SDK — jamais de comparaison de chaînes.
      if (error instanceof Anthropic.AuthenticationError) {
        throw new LlmError('anthropic', 'auth', 'Clé API Anthropic invalide ou absente.', false);
      }
      if (error instanceof Anthropic.RateLimitError) {
        throw new LlmError('anthropic', 'rate_limit', 'Quota Anthropic dépassé.', true);
      }
      // The SDK wraps whatever its transport throws into an
      // `APIConnectionError` whose message is "Connection error." — a sentence
      // about a call that never got an answer. A refused redirect DID get one,
      // and it said "ask somewhere else". Measured: `.cause` is the exact
      // instance thrown, so the reason is recovered rather than re-worded.
      if (error instanceof Anthropic.APIConnectionError && error.cause instanceof LlmError) {
        throw error.cause;
      }
      // AND ITS OWN DEADLINE IS NOT A HOST IT COULD NOT REACH.
      // `APIConnectionTimeoutError` EXTENDS `APIConnectionError`, so the
      // branch below caught it and reported a host that accepted the
      // connection and did not answer in time as one that could not be
      // reached — sending an operator to check an address, a firewall and
      // whether the service is up. Measured: this one carries NO cause at
      // all, so `describeFetchError` has nothing to recover and the sentence
      // is ours. The deadline is the SDK's (ten minutes unless `timeoutMs`
      // sets it), which is why it does not name a number.
      if (error instanceof Anthropic.APIConnectionTimeoutError) {
        throw new LlmError(
          'anthropic',
          'unavailable',
          'Anthropic did not answer before the deadline expired.',
          true
        );
      }
      if (error instanceof Anthropic.APIConnectionError) {
        // `"Connection error."` is the SDK's sentence for a refused port, a
        // name that does not resolve, a firewall and a TLS fault alike.
        // Measured: `.cause` is the `TypeError` from `fetch`, whose own cause
        // carries the code — so the reason is recovered rather than replaced
        // by a sentence of ours that names nothing.
        throw new LlmError(
          'anthropic',
          'unavailable',
          `Call to Anthropic could not be made: ${describeFetchError(error.cause)}.`,
          true
        );
      }
      // THE PARSER IS NOT THE DIAGNOSTICIAN. The SDK reads the body itself,
      // and only once the status is a success — a refusal is raised as one of
      // the typed errors above, measured — so an empty or non-JSON body on a
      // 200 surfaces here as the parser's own `SyntaxError` « Unexpected end
      // of JSON input »: a sentence about JSON syntax, naming neither
      // Anthropic nor the fact that a call was made and answered. This is a
      // TYPE check and not a comparison of strings, which this file refuses.
      if (error instanceof SyntaxError) {
        throw new LlmError(
          'anthropic',
          'bad_output',
          'Anthropic answered a success status and its body could not be read as JSON.',
          true
        );
      }
      if (error instanceof Anthropic.APIError) {
        throw new LlmError(
          'anthropic',
          error.status && error.status >= 500 ? 'unavailable' : 'unknown',
          `Anthropic ${error.status} : ${error.message}`,
          !!error.status && error.status >= 500
        );
      }
      throw new LlmError('anthropic', 'unknown', (error as Error).message, false);
    }
  }
}
