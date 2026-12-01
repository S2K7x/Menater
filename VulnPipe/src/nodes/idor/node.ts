/**
 * Node de détection IDOR — gabarit pour les nodes suivants (XSS, SQLi, …).
 *
 * Enchaînement : MCP get_context -> scanner déterministe -> LLM -> garde-fous.
 * Seuls `prompt.ts` et `scanner.ts` sont spécifiques à IDOR ; le client MCP et
 * le client LLM sont génériques dans `../shared/` (exigence de PHASE_3).
 */

import { DEFAULT_LOCALE, type Locale } from '../../i18n/locale.ts';
import type { ContextBundle } from '../../mcp-server/resolver.ts';
import type { ContextProvider, RouteRef } from '../shared/mcp-client.ts';
import { McpAccessError } from '../shared/mcp-client.ts';
import { LlmError, type LlmClient } from '../shared/llm/types.ts';
import { buildIdorPrompt, idorSystemPrompt, IDOR_OUTPUT_SCHEMA } from './prompt.ts';
import { verdictCacheKey, type VerdictCache } from '../shared/verdict-cache.ts';
import { newFence } from '../../shared/untrusted.ts';
import { scanForIdor, type ScannerReport } from './scanner.ts';

export type DoubtReason = 'missing_context' | 'ambiguous_logic' | null;

export interface IdorFinding {
  vulnerability: string;
  line: number;
  proof_snippet: string;
}

/** Sortie brute attendue du LLM (`reason` en sentinelle "none"). */
interface RawVerdict {
  analysis: {
    resource_identifier: string;
    user_context: string;
    step_by_step_reasoning: string;
  };
  findings: IdorFinding[];
  confidence_score: number;
  reason: 'none' | 'missing_context' | 'ambiguous_logic';
  plain_language_summary: string;
}

export interface IdorVerdict {
  vulnerability: 'IDOR';
  route: string;
  http_method: string;
  handler: string;
  file: string;
  confidence_score: number;
  reason: DoubtReason;
  plain_language_summary: string;
  technical_detail: {
    analysis: RawVerdict['analysis'] | null;
    findings: IdorFinding[];
    scanner: ScannerReport;
    /** Profondeur de contexte finalement utilisée. */
    depth_used: number;
    /** true si le node a redemandé du contexte plus profond. */
    retried: boolean;
    /**
     * true si le verdict vient du cache : même question, déjà posée, déjà
     * payée. Distinct de `llm === null`, qui veut dire « tranché sans modèle
     * du tout ». Les deux sont gratuits, mais pas pour la même raison, et
     * l'utilisateur doit pouvoir faire la différence.
     */
    from_cache: boolean;
    /** Ajustements déterministes appliqués après coup au verdict du LLM. */
    adjustments: string[];
    llm: {
      provider: string;
      model: string;
      /** Nombre d'appels facturés pour cette route (0 = tranché sans LLM). */
      calls: number;
      input_tokens: number;
      output_tokens: number;
      thinking_tokens: number;
      latency_ms: number;
    } | null;
  };
}

export interface IdorNodeOptions {
  contextProvider: ContextProvider;
  llm: LlmClient;
  /** Profondeur initiale demandée au MCP. */
  initialDepth?: number;
  /** Plafond de profondeur pour le retry (spec : « inférieure à 3 »). */
  maxDepth?: number;
  /** Active les exemples de calibration dans le prompt. */
  includeFewShot?: boolean;
  /** Laisser le scanner déterministe court-circuiter le LLM quand il conclut seul. */
  allowDeterministicShortCircuit?: boolean;
  /** Langue des résumés, côté scanner comme côté modèle. */
  locale?: Locale;
  /**
   * Cache de verdicts, partagé entre les scans.
   *
   * Absent = aucun cache. C'est le serveur qui en possède un ; les scripts et
   * les tests n'en fournissent pas, pour ne jamais mesurer une calibration à
   * travers un état caché — même règle que le cache d'arbitrage.
   */
  verdictCache?: VerdictCache;
}

export const DEFAULT_INITIAL_DEPTH = 2;
export const DEFAULT_MAX_DEPTH = 3;

/**
 * Un contexte plus profond peut-il apporter quelque chose ?
 *
 * CORRECTION DE LA SPEC. Le prompt de phase dit : si `reason === "missing_context"`
 * et profondeur < 3, rappeler `get_context(route, depth+1)`. Appliqué tel quel,
 * ce retry est souvent une dépense pure : si le contexte manque parce qu'une
 * classe est absente de l'index (guard introuvable, ORM externe), descendre
 * d'un niveau ne la fera pas apparaître — on repaie un appel LLM pour obtenir
 * exactement le même contexte.
 *
 * On ne retente donc que si un appel DÉJÀ RÉSOLU a des appels sortants non
 * encore développés : là, un niveau de plus révèle réellement du code neuf.
 */
export function couldDeepenHelp(bundle: ContextBundle): boolean {
  const hasUnexpandedFrontier = (calls: ContextBundle['resolved_calls']): boolean =>
    calls.some(
      (call) =>
        (call.resolution_status === 'resolved' &&
          call.resolved_calls.length === 0 &&
          !call.already_expanded) ||
        hasUnexpandedFrontier(call.resolved_calls)
    );

  return (
    hasUnexpandedFrontier(bundle.resolved_calls) ||
    bundle.resolved_guards.some((guard) => guard.resolution_status === 'resolved' && guard.resolved_calls.length === 0)
  );
}

/** The two named doubts of the CLAUDE.md §3 contract. `null` is the third state. */
const NAMED_DOUBTS = new Set<string>(['missing_context', 'ambiguous_logic']);

/**
 * This engine's doubt, out of whatever the model answered.
 *
 * ============================================================================
 * `RawVerdict['reason']` IS A CLAIM ABOUT THE JSON, NOT A FACT ABOUT IT
 *
 * `parseJsonOutput` casts and validates nothing, and the guardrails below
 * already know the schema does not hold: rule 1 exists because a local model
 * answered `100.0` for a score that same schema declares as a 0-1 number. The
 * enum is therefore no safer than the number beside it — and this function
 * read `raw === 'none' ? null : raw`, i.e. it validated nothing and passed the
 * model's own string through, typed as a `DoubtReason`. Measured: an object, a
 * number, an array, a boolean and any string all travelled intact.
 *
 * WHY THAT IS AN INJECTION CHANNEL AND NOT A TIDINESS PROBLEM
 *
 * `reason` is the ONE field of this answer that `master/claude-client.ts`
 * reprints in the arbitration prompt IN THE CLEAR: `(doute : …)` on the
 * `Score du détecteur` line, a few characters after the sentence naming the
 * single-use marker. Everything else on those lines is ours and closed —
 * `vulnerability` is the literal this node writes, `severity` comes from
 * `severity-rules.ts`, `detected_by` from `pipeline.ts`, and
 * `confidence_score` is forced to a finite number by rule 1. Measured through
 * the real node and the real `arbitrate`: a `reason` carrying newlines left
 * the line the template put it on and arrived in the clear, in the middle of
 * our own instructions. The detector reads source code somebody else wrote,
 * so its prose is attacker-influenced text — the rule `shared/untrusted.ts`
 * applies to the summary beside it, which IS fenced.
 *
 * `ambiguous_logic` AND NOT `null`, WHICH IS THE WHOLE SAFETY ARGUMENT
 *
 * Rule 2 below reads `reason !== null` to pull a too-confident score back into
 * the grey zone. Making an unknown doubt mean "no doubt" would let the one
 * input nobody designed for switch that guardrail off and report a 0.9 as
 * certainty. `ambiguous_logic` is also the value rule 4 already picks when it
 * has to name a doubt it cannot identify: one vocabulary for "there is a doubt
 * and we cannot say which".
 *
 * AND IT MOVES NO ROUTING. An off-enum string was already truthy, so rule 2
 * already fired on it and the score already came out at 0.7; so were
 * `undefined` and `''`, since `undefined !== null`. Only `'none'` and an
 * explicit `null` mean "no doubt", and both are unchanged. What changes is the
 * VALUE and the sentence, never where the finding goes.
 * ============================================================================
 */
function readReason(raw: unknown): { reason: DoubtReason; corrected: boolean } {
  // The model has to SAY there is no doubt for us to record none: an absent
  // field is an incomplete answer, not an absence of doubt, and filling that
  // gap with a default is what this product refuses everywhere else.
  if (raw === 'none' || raw === null) return { reason: null, corrected: false };
  if (typeof raw === 'string' && NAMED_DOUBTS.has(raw)) {
    return { reason: raw as DoubtReason, corrected: false };
  }
  return { reason: 'ambiguous_logic', corrected: true };
}

/**
 * What arrived, on ONE line and bounded.
 *
 * This sentence travels in `adjustments`, so into the run journal. A 64 kB
 * `reason` would be copied there whole, and its newlines would turn one
 * adjustment into several lines of which only the first is ours.
 *
 * `\u2028` and `\u2029` are in the class with the C0 controls because they are
 * line breaks too, and leaving them out would make the sentence above false in
 * every reader that honours them — the console's own `CONTROL_CHARS` already
 * names both.
 */
function quoteRaw(raw: unknown): string {
  const text = typeof raw === 'string' ? raw : (JSON.stringify(raw) ?? String(raw));
  const flat = text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
  return flat.length > 80 ? `${flat.slice(0, 80)}\u2026` : flat;
}

/**
 * Garde-fous déterministes appliqués APRÈS le LLM.
 *
 * Un modèle peut renvoyer un JSON structurellement valide mais incohérent —
 * mesuré : `confidence_score: 0.9` avec `reason: "missing_context"`. Le
 * schéma ne peut pas attraper ça, seule une règle le peut. On corrige et on
 * trace chaque correction dans `adjustments` : un ajustement silencieux
 * rendrait la calibration du modèle impossible à mesurer.
 */
function applyGuardrails(
  verdict: RawVerdict,
  scanner: ScannerReport,
  bundle: ContextBundle
): { score: number; reason: DoubtReason; adjustments: string[] } {
  const adjustments: string[] = [];

  let score = verdict.confidence_score;
  const read = readReason(verdict.reason);
  let reason = read.reason;

  // 0. A doubt outside the vocabulary. Traced like the others: a silent
  //    adjustment would make the model's calibration impossible to measure,
  //    and this is the only record that a model answers beside its schema.
  if (read.corrected) {
    adjustments.push(
      `Doubt outside this engine's vocabulary ("${quoteRaw(verdict.reason)}"): read as "ambiguous_logic".`,
    );
  }

  // 1. Score hors plage — observé sur un modèle local (100.0 au lieu de 1.0).
  if (!Number.isFinite(score)) {
    adjustments.push(`Score non numérique (${verdict.confidence_score}) : ramené en zone grise à 0.5.`);
    score = 0.5;
  } else if (score > 1 || score < 0) {
    const clamped = Math.min(Math.max(score > 1 && score <= 100 ? score / 100 : score, 0), 1);
    adjustments.push(`Score hors plage (${verdict.confidence_score}) : normalisé à ${clamped}.`);
    score = clamped;
  }

  // 2. Couplage score/reason (CLAUDE.md §3). Un doute sur du contexte manquant
  // ne peut pas coexister avec une certitude : la zone grise prime.
  if (reason !== null && score >= 0.8) {
    adjustments.push(
      `Score ${score} incompatible avec reason="${reason}" : ramené à 0.7 (zone grise), le doute prime sur la certitude.`
    );
    score = 0.7;
  }
  if (reason !== null && score <= 0.3) {
    adjustments.push(
      `Score ${score} incompatible avec reason="${reason}" : remonté à 0.4 (zone grise), un doute ne peut pas conclure « sain ».`
    );
    score = 0.4;
  }
  if (reason === null && score > 0.3 && score < 0.8) {
    // Zone grise sans nature de doute : on la déduit du contexte plutôt que
    // de laisser l'Agrégateur (Phase 4) sans information de routage.
    reason = bundle.reason ?? 'ambiguous_logic';
    adjustments.push(`Score ${score} en zone grise sans reason : déduit à "${reason}" depuis le contexte.`);
  }

  // 3. Le scanner a la main sur un point factuel : si aucune requête n'est
  // non filtrée ET qu'un guard est résolu, un score très haut est suspect.
  if (score >= 0.8 && !scanner.has_unscoped_data_access && scanner.has_resolved_guard) {
    adjustments.push(
      "Le scanner déterministe n'a trouvé aucune requête non filtrée et un contrôle d'accès résolu : score ramené en zone grise pour arbitrage."
    );
    score = 0.6;
    reason = 'ambiguous_logic';
  }

  return { score: Number(score.toFixed(2)), reason, adjustments };
}

function verdictFromScanner(
  bundle: ContextBundle,
  scanner: ScannerReport,
  depth: number
): IdorVerdict {
  return {
    vulnerability: 'IDOR',
    route: bundle.endpoint.route,
    http_method: bundle.endpoint.http_method.toUpperCase(),
    handler: bundle.endpoint.handler,
    file: bundle.endpoint.source.file,
    confidence_score: scanner.decisive_score!,
    reason: null,
    plain_language_summary: scanner.plain_language_summary,
    technical_detail: {
      analysis: null,
      findings: [],
      scanner,
      depth_used: depth,
      retried: false,
      from_cache: false,
      adjustments: ['Verdict rendu sans appel LLM : le scanner déterministe a conclu seul.'],
      llm: null,
    },
  };
}

/** Analyse une route et rend un verdict IDOR. */
export async function analyzeRouteForIdor(
  ref: RouteRef,
  options: IdorNodeOptions
): Promise<IdorVerdict> {
  const initialDepth = options.initialDepth ?? DEFAULT_INITIAL_DEPTH;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const shortCircuit = options.allowDeterministicShortCircuit ?? true;
  const locale = options.locale ?? DEFAULT_LOCALE;

  let bundle: ContextBundle;
  try {
    bundle = await options.contextProvider.getContext(ref, initialDepth);
  } catch (error) {
    if (error instanceof McpAccessError) throw error;
    throw new McpAccessError(
      `Impossible d'obtenir le contexte de ${ref.route} : ${(error as Error).message}`,
      "Le code de cette route n'a pas pu être récupéré, elle n'a donc pas été analysée. Ne la considère pas comme sûre.",
    );
  }

  const scanner = scanForIdor(bundle, locale);

  // Économie de tokens : rien à arbitrer, on ne paie pas d'appel LLM.
  if (shortCircuit && scanner.decisive_score !== null) {
    return verdictFromScanner(bundle, scanner, initialDepth);
  }

  let depthUsed = initialDepth;
  let retried = false;
  let llmCalls = 0;
  let fromCache = false;
  let totals = { input: 0, output: 0, thinking: 0, latency: 0 };

  const system = idorSystemPrompt({ includeFewShot: options.includeFewShot, locale });

  const ask = async (context: ContextBundle): Promise<RawVerdict> => {
    // One fence per CALL. The repository under analysis cannot carry a marker
    // for a value that did not exist when it was committed — which is the
    // whole property, and the reason this is not hoisted out of `ask`: the
    // retry at a deeper context is a second call and gets a second marker.
    const fence = newFence();
    const user = buildIdorPrompt(context, fence);

    // La clé porte le prompt MOT POUR MOT — donc le code montré au modèle.
    // Corriger la route change la clé : le cache est incapable de resservir
    // un verdict périmé sur du code modifié. Voir `shared/verdict-cache.ts`.
    const key = options.verdictCache
      ? verdictCacheKey({
          provider: options.llm.provider,
          model: options.llm.model,
          system,
          user,
          // Without this the per-call marker above would land in the hash and
          // every key would be single-use: the cache would stop answering, and
          // nothing would fail. See `shared/untrusted.ts`.
          nonce: fence.nonce,
          // La forme attendue en sortie fait partie de la question : un
          // schéma retouché ne doit pas resservir un verdict d'hier auquel
          // manquerait un champ. Sans persistance ce n'était pas un risque —
          // un redémarrage vidait le cache.
          schema: IDOR_OUTPUT_SCHEMA,
        })
      : null;

    if (key !== null) {
      const hit = options.verdictCache!.get<RawVerdict>(key);
      if (hit !== undefined) {
        fromCache = true;
        return hit;
      }
    }

    const response = await options.llm.complete<RawVerdict>({
      system,
      user,
      schema: IDOR_OUTPUT_SCHEMA,
      temperature: 0,
    });
    llmCalls += 1;
    totals = {
      input: totals.input + response.usage.input_tokens,
      output: totals.output + response.usage.output_tokens,
      thinking: totals.thinking + (response.usage.thinking_tokens ?? 0),
      latency: totals.latency + response.latency_ms,
    };

    // On ne mémorise QUE ce qui vient d'être réellement rendu. Un verdict
    // resservi n'est pas réécrit : `BoundedLru` l'a déjà remis en queue.
    if (key !== null) options.verdictCache!.set(key, response.parsed);

    return response.parsed;
  };

  let verdict: RawVerdict;
  try {
    verdict = await ask(bundle);
  } catch (error) {
    if (error instanceof LlmError) {
      throw new LlmError(
        error.provider,
        error.kind,
        `Analyse IDOR de ${ref.route} impossible : ${error.message}`,
        error.retryable
      );
    }
    throw error;
  }

  // Retry sur manque de contexte — une seule fois, et seulement s'il peut servir.
  if (
    readReason(verdict.reason).reason === 'missing_context' &&
    depthUsed < maxDepth &&
    couldDeepenHelp(bundle)
  ) {
    const deeper = await options.contextProvider.getContext(ref, depthUsed + 1);
    const deeperScanner = scanForIdor(deeper, locale);
    bundle = deeper;
    depthUsed += 1;
    retried = true;
    verdict = await ask(deeper);
    Object.assign(scanner, deeperScanner);
  }

  const guarded = applyGuardrails(verdict, scanner, bundle);

  return {
    vulnerability: 'IDOR',
    route: bundle.endpoint.route,
    http_method: bundle.endpoint.http_method.toUpperCase(),
    handler: bundle.endpoint.handler,
    file: bundle.endpoint.source.file,
    confidence_score: guarded.score,
    reason: guarded.reason,
    plain_language_summary: verdict.plain_language_summary,
    technical_detail: {
      analysis: verdict.analysis,
      findings: verdict.findings ?? [],
      scanner,
      depth_used: depthUsed,
      retried,
      from_cache: fromCache,
      adjustments: guarded.adjustments,
      // `calls: 0` quand tout est venu du cache : rien n'a été facturé, et
      // un compteur qui dirait le contraire ferait mentir la note de frais.
      llm: {
        provider: options.llm.provider,
        model: options.llm.model,
        calls: llmCalls,
        input_tokens: totals.input,
        output_tokens: totals.output,
        thinking_tokens: totals.thinking,
        latency_ms: totals.latency,
      },
    },
  };
}
