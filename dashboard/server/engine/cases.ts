/**
 * The console's view, built from the engine's own runs.
 *
 * ============================================================================
 * WHAT THIS FILE REPLACES, AND WHY IT HAD TO EXIST
 *
 * The triage queue, the metrics and the Tracking tab used to be built by
 * walking an n8n instance's execution list. That was the last thing tying this
 * product to n8n, and it was the strangest one: the built-in engine wrote every
 * run to `soc_run` and `soc_run_step`, and NOTHING EVER READ THEM BACK. A
 * console running on its own engine showed an empty queue unless an n8n
 * happened to be attached.
 *
 * So removing n8n is not a deletion. It is this file: the console now reads the
 * runs it produced itself.
 *
 * ============================================================================
 * A CASE IS NOT A RUN
 *
 * The engine records one run per workflow started. An analyst thinks in ALERTS:
 * one thing to decide, which crosses six workflows. The two never coincide — a
 * single alert routinely produces five runs, and an error storm produces many
 * more. Runs are therefore stitched by `alert_id` into a CASE, which is the
 * unit of work every SOAR with real case management uses.
 *
 * WHAT THE STITCHING HIDES IS EXACTLY WHAT THE TRACKING TAB SHOWS, and that is
 * why both views are built here, in one pass, from one read: a broken chain and
 * a run attached to no alert disappear in the reduction, and rebuilding them
 * from a second query would let the two views disagree about the same window.
 *
 * ============================================================================
 * IT READS NODE IDS, AND THAT IS A CONTRACT
 *
 * `finalize`, `assemble`, `request`, `expose` — the console reads the output of
 * named nodes. Renaming one in `workflows/` makes this blind, in silence. That
 * coupling existed against n8n too (where renaming a node in the editor broke
 * the console); the difference is that both halves now live in this repository
 * and a test can hold them together. `NODE_CONTRACT` below is that test's list.
 * ============================================================================
 */

import {
  CHAIN_STEPS, UNEXPECTED_ORPHANS,
  type AlertCase, type Approval, type CaseState, type ChainStep, type Decision,
  type Enrichment, type EnrichmentMeta, type ErrorEvent, type Severity,
  type StageEvent, type TerminalReason,
  type TraceChain, type TraceExecution, type TraceReport, type TraceStep,
} from '../../src/lib/types.ts';
import { messages, type Locale } from '../i18n.ts';
import { tagAttack } from './attack.ts';
import { codeLead } from './code-lead.ts';
import { INPUT_NOT_READ, OUTPUT_NOT_READ } from './types.ts';
import type { RunRecord, StepRecord } from './types.ts';
import type { RunInputFilter } from './store.ts';

/**
 * The alert as the webhook received it, kept for `POST /api/replay`.
 *
 * ============================================================================
 * IT IS HELD HERE AND IT DOES NOT TRAVEL
 *
 * This used to be `TraceChain.payload`, serialised into every snapshot and
 * sent to every open tab. The browser read one thing off it —
 * `if (!chain.payload)`, to decide whether to offer the replay button — and
 * the replay route re-reads the alert on THIS side anyway, out of its own
 * snapshot, because the browser posts an `alert_id` and nothing more.
 *
 * `raw_log` dominates the five fields, so the chain was carrying a SECOND copy
 * of attacker-composed text the case already holds. gzip does not absorb it:
 * the two copies sit tens of kilobytes apart in the body, far outside
 * DEFLATE's 32 KiB window.
 *
 * KEYED ON THE TRACE THE PAYLOADS BELONG TO, in a `WeakMap`, for the reason
 * the response memo and the inventory index are keyed the same way: a snapshot
 * that has been rebuilt is a DIFFERENT object, so no rebuilt trace can be
 * answered out of the previous one's alerts and there is no invalidation
 * anybody can forget. The alerts are collected with the trace instead of
 * living for the process's lifetime, which matters when each one carries a raw
 * log.
 * ============================================================================
 */
export interface ReplayPayload {
  /**
   * THE OBSERVABLES ARE NULLABLE, and that is not tidiness: these five fields
   * are re-injected at the entry point, so they are INPUT, and the contract
   * says an absent observable is `null` and never invented. They were stored
   * through the card's display fallback — an em dash — and the entry point's
   * own validator refuses a destination that is present and not an address
   * (`invalid_dest_ip`), which it is right to do. Since most detections carry
   * no destination, the replay button refused most of the cases it was offered
   * on. A string shaped for a screen is not an input.
   */
  source_ip: string | null;
  dest_ip: string | null;
  rule_name: string;
  severity: Severity;
  raw_log: string;
}

const REPLAY_PAYLOADS = new WeakMap<TraceReport, Map<string, ReplayPayload>>();

/**
 * The alert behind one chain, or `null` when the console never saw it.
 *
 * `null` is the answer that makes `POST /api/replay` refuse, and refusing is
 * the point: replaying a guessed alert would produce a case that resembles the
 * original without being one.
 */
export function replayPayload(trace: TraceReport, alertId: string): ReplayPayload | null {
  return REPLAY_PAYLOADS.get(trace)?.get(alertId) ?? null;
}

/** Workflow id → the label the interface shows. */
export const WORKFLOW_LABELS: Record<string, string> = {
  '01-ingestion': '01-Ingestion',
  '02-enrichment': '02-Enrichment',
  '03-ai-decision': '03-AI-Decision',
  '04-action-routing': '04-Action-Routing',
  '05-audit-log': '05-Audit-Log',
  '06-error-handler': '06-Error-Handler',
};

/**
 * The node outputs this file reads, per workflow.
 *
 * Written down rather than scattered through the code because it IS the
 * coupling: `cases.test.ts` asserts every id here exists in the workflow
 * definitions, so renaming a node fails a test instead of silently emptying
 * the queue.
 *
 * ============================================================================
 * IT IS NOW THE QUERY AS WELL, WHICH MAKES IT CHECKED IN BOTH DIRECTIONS
 *
 * `CASE_OUTPUTS` below is derived from this table and handed to
 * `stepsOfMany`, so the window fetches exactly the outputs this file declares
 * it reads. That turned the half of the assertion nobody had written into a
 * requirement: the old test checked every id here EXISTS, and nothing checked
 * that every id read is here. `respond-500` was not — read on line ~258 for
 * the "dedup unavailable" stage note, declared nowhere, so renaming that node
 * would have dropped the sentence in silence, which is the exact defect this
 * table exists to prevent. `cases.test.ts` now reads this file's own
 * `outputOf` call sites and fails on an undeclared one.
 * ============================================================================
 */
export const NODE_CONTRACT: Record<string, string[]> = {
  // `respond-500` is the dedup-unavailable answer, read by `noteFor`.
  '01-ingestion': ['validate', 'read-dedup', 'tuning', 'to-enrichment', 'respond-500'],
  '02-enrichment': ['assemble', 'to-decision'],
  '03-ai-decision': ['finalize', 'to-routing'],
  // `attente` is here for the RENAME guard and not for its output: the file
  // reads it through `ran()`, i.e. it asks whether a wait was ever opened and
  // never what the node produced. Declaring it is what makes a rename fail a
  // test — the id is load-bearing, because a rename would null every approval.
  // `notify?` and `execute-failed` were declared and are named NOWHERE in this
  // file, so they bought no rename protection and their outputs were fetched
  // for nothing on every live install.
  '04-action-routing': [
    'shadow-count', 'request', 'below-threshold', 'attente', 'interpret', 'timeout',
    'rejected', 'execute', 'executed', 'audit-record', 'to-audit',
  ],
  // NOT `shape-row`: that node builds the audit row and no branch here opens
  // its output — the audit facts are read off `expose`/`append`. It was
  // declared, and because the projection filters on `node_id` alone, asking
  // `06-error-handler` for `normalize` fetched this workflow's row as well:
  // 4,297 B per alert, the largest output in the window, read by nothing.
  '05-audit-log': ['append', 'expose', 'unusable', 'write-failed'],
  // Not `outcome`: declared, named nowhere here, output fetched for nothing.
  '06-error-handler': ['normalize', 'assess'],
};

/**
 * The outputs one snapshot rebuild needs, as `stepsOfMany` takes them.
 *
 * DERIVED, never restated: a second list would be a second thing to keep in
 * step with the reader, and the whole point is that there is one.
 *
 * FLATTENING IS EXACT ONLY WHILE NO TWO WORKFLOWS SHARE A DECLARED ID, and
 * that is now an invariant rather than an accepted approximation.
 * `stepsOfMany` filters on `node_id` alone, so a declared id a second
 * workflow also owns is that workflow's output fetched, sent and `JSON.parse`d
 * for every one of its runs. Two pairs did exactly that — `validate`
 * (01-ingestion / 03-ai-decision) and `normalize` (05-audit-log /
 * 06-error-handler) — and the one that cost was `05-audit-log`'s row: 4,297 B
 * per alert, 412,830 B per rebuild on a 500-run window, opened by nothing.
 *
 * The id is the discriminator because nothing cheaper exists: a join on
 * `(workflow_id, node_id)`, per-workflow `OR` groups and a second round trip
 * were each measured against the real journal and each costs about what it
 * saves. `projection-exactness.test.ts` holds the invariant, and the two
 * nodes nobody reads were renamed (`shape-row`, `validate-decision`) rather
 * than the query made cleverer.
 */
export const CASE_OUTPUTS: ReadonlySet<string> = new Set(Object.values(NODE_CONTRACT).flat());

/**
 * The runs one snapshot rebuild opens the `input` of, as `recentRuns` takes it.
 *
 * ============================================================================
 * THE RULE LIVES HERE AND NOWHERE ELSE
 *
 * This file reads `run.input` in exactly two places, and both are below:
 *
 *   - a `01-ingestion` run, for the alert as the webhook received it (the card's
 *     fields, and the payload `POST /api/replay` re-sends);
 *   - a run with NO `alert_id`, for the `diagnostic_probe` marker — the Health
 *     tab's probe is deliberately invalid, so it has none, and counted as an
 *     anomaly it would raise `attention` after every connectivity test.
 *
 * THE SECOND TEST IS FALSY, NOT `=== null`, because that is what the reader
 * below writes (`if (!alertId)`). A predicate that is stricter than the read it
 * authorises is the same defect as one that is looser: an `alertId` of `''`
 * would take the orphan branch, open the input, and find the sentinel. The two
 * have to be the same test, not two tests that agree today.
 *
 * The four sub-workflow runs an alert produces carry the alert again and nobody
 * opens them: 895,641 bytes of input in a seeded window against 99,049 read.
 *
 * It is a FUNCTION rather than a list because it selects rows by a rule over
 * two columns, and a rule restated per store is a rule that drifts. The
 * trade-off is in `RunReadOptions`.
 *
 * NOT A SECOND LIST EITHER: `inputOf` below is the only way this file reads the
 * field, and `cases.test.ts` reads this file's own source to prove it — a raw
 * `run.input` would receive the sentinel and read a probe as an anomaly in
 * silence.
 * ============================================================================
 */
export const CASE_INPUTS: RunInputFilter = (run) =>
  run.workflowId === '01-ingestion' || !run.alertId;

/**
 * The pipeline's wiring order, used to break a timestamp tie.
 *
 * `06-error-handler` is last because it is never IN the sequence: it is called
 * from the error branch of any parent, so within one instant it belongs after
 * whatever raised it.
 */
const WORKFLOW_ORDER = [
  '01-ingestion', '02-enrichment', '03-ai-decision',
  '04-action-routing', '05-audit-log', '06-error-handler',
];

const rec = (v: unknown): Record<string, unknown> => (v ?? {}) as Record<string, unknown>;

/**
 * The payload a run received.
 *
 * Throws on an input the window did not fetch, for the reason `outputOf` throws
 * on an output: the silent version reads `undefined`, which is what a payload
 * that simply does not carry the probe marker also reads as — so a connectivity
 * test would file itself among the anomalies, on the tab whose alarm has to be
 * worth reading. `cases.test.ts` makes this unreachable by reading the call
 * sites; this is the net under the net, and the message names the fix.
 */
function inputOf(run: RunRecord): unknown {
  if (run.input === INPUT_NOT_READ) {
    throw new Error(
      `the input of run ${run.id} (${run.workflowId}) was not fetched: `
      + 'the case builder reads it, so CASE_INPUTS must select it',
    );
  }
  return run.input;
}

/** The output of a node, or `null` if it never produced one. */
function outputOf(steps: StepRecord[], nodeId: string): Record<string, unknown> | null {
  // LAST entry wins: a node the engine re-ran — a `pure` or `read` step whose
  // process died mid-way and was replayed on resume — is described by what it
  // finally produced, not by its first stumble. Not by a retry: there is none.
  const matching: StepRecord[] = [];
  for (const s of steps) {
    if (s.nodeId !== nodeId) continue;
    // A READ THIS FILE DID NOT DECLARE FAILS LOUDLY, HERE AND NOW.
    //
    // The alternative is to treat `OUTPUT_NOT_READ` as "no output", and that
    // is the silent version of the same bug: an undeclared handoff node would
    // read `empty`, i.e. every chain reported BROKEN over healthy runs, on the
    // screen whose red has to be worth believing. `cases.test.ts` makes this
    // unreachable by reading the call sites, so this is the net under the net
    // — and the message names the fix rather than the symptom.
    if (s.output === OUTPUT_NOT_READ) {
      throw new Error(
        `the output of "${nodeId}" was not fetched for run ${s.runId}: `
        + 'the case builder reads it, so NODE_CONTRACT must declare it',
      );
    }
    if (s.output !== null && s.output !== undefined) matching.push(s);
  }
  if (matching.length === 0) return null;
  const last = matching[matching.length - 1];
  return typeof last.output === 'object' ? rec(last.output) : null;
}

const ran = (steps: StepRecord[], nodeId: string): boolean => steps.some((s) => s.nodeId === nodeId);

const str = (v: unknown, fallback = ''): string =>
  typeof v === 'string' && v.trim() !== '' ? v : fallback;

/**
 * An observable as the entry point reads one: the trimmed value, or `null`.
 *
 * Same rule as `observable()` in `transforms/ingestion.ts`, applied on the way
 * back out. Not imported from there because it is private to that module, and
 * exporting it to save four lines would widen the transform's surface for no
 * gain.
 */
const observed = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  const t = String(v).trim();
  return t === '' ? null : t;
};

/**
 * A number that may have arrived as a string.
 *
 * ============================================================================
 * `pg` RETURNS `bigint` AS A STRING, AND THAT COST A FALSE ALARM
 *
 * `soc_audit_log.id` is a `bigserial`, so the audit row's id reaches this file
 * as `"2651"`. Read with `typeof v === 'number'` it became `null`, every case
 * was recorded as having no committed audit row, and the Health tab announced
 * **"38 cases with no committed audit row: those decisions are not traceable"**
 * over a database whose hash chain was intact.
 *
 * That is the worst direction for this defect to point. The console exists to
 * make silent failures visible, and its whole risk grammar rests on red being
 * trustworthy; a red raised over healthy data teaches an operator to discount
 * the one screen that must never be discounted. Found by running it against
 * the real database — no hand-written fixture would have made the id a string.
 *
 * Same family as the documented trap where a `postgres` node answers
 * `{ rows: [...] }`: the shape was right and the TYPE was not.
 * ============================================================================
 */
function num(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const SEVERITIES: Severity[] = ['low', 'medium', 'high', 'critical'];
const asSeverity = (v: unknown): Severity =>
  SEVERITIES.includes(v as Severity) ? (v as Severity) : 'medium';

/**
 * A run's status, in the vocabulary the interface already speaks.
 *
 * `waiting` is NOT an error and not a success: it is a human being asked a
 * question, and the whole product hinges on the difference.
 */
function stageStatus(run: RunRecord): StageEvent['status'] {
  if (run.status === 'done') return 'success';
  if (run.status === 'waiting') return 'waiting';
  if (run.status === 'running') return 'running';
  return 'error';
}

/**
 * A run, with the two numbers every reader of it would otherwise re-parse.
 *
 * ==========================================================================
 * THE KEYS ARE READ ONCE PER RUN, AND THAT IS A COST AND NOT A DESIGN CHANGE
 *
 * `startedAt` decides three things here — the order the window is walked in,
 * the duration printed on the execution row, the stage and the chain step, and
 * the window's own oldest/newest — and each of them used to parse the string
 * again. The comparator was the expensive one: it parsed BOTH operands on
 * every comparison, so the cost was a property of how disordered the window
 * was rather than of how big it is. Measured at the documented 500-run
 * ceiling, on a window seeded through the real engine and re-stamped to the
 * order `recentRuns` answers: **9,400 parses for 500 runs**, 18.8 per run, of
 * which 5,200 were the comparator and 3,000 `durationOf`, which was called
 * three times for every run and recomputed the same number each time.
 *
 * Both keys are a pure function of the run, so reading them once is
 * output-identical by construction — the sort compares exactly the same two
 * numbers in exactly the same order, and V8's sort is stable either way.
 * `pipeline-to-case.test.ts` counts the parses and pins that the count no
 * longer moves with the order the store answered in.
 * ==========================================================================
 */
interface OrderedRun {
  run: RunRecord;
  /** `Date.parse(run.startedAt)`, read once. */
  startedMs: number;
  /** The run's own order in the pipeline, for the tie-break below. */
  order: number;
  /** `durationOf`, computed once for the execution row, the stage and the chain step. */
  durationMs: number | null;
}

const durationOf = (run: RunRecord, startedMs: number): number | null =>
  run.endedAt ? Math.max(0, Date.parse(run.endedAt) - startedMs) : null;

/**
 * One readable sentence about what a run did.
 *
 * Written HERE and not in the browser because it mixes prose with values taken
 * out of the run: recomposing it client-side would mean shipping a structure
 * and a template instead of a sentence, and the two would drift.
 */
function noteFor(run: RunRecord, steps: StepRecord[], sg: ReturnType<typeof messages>['stages']): string {
  const wf = run.workflowId;

  if (wf === '01-ingestion') {
    // `validation_ok`, NOT `valid`. Read under the wrong name it was always
    // `undefined`, so a rejected alert — whose stage note is the ONLY place the
    // reason appears on the case card — was described as "received and
    // validated". The transform names the field in its own header; this read it
    // from memory. Found by injecting an invalid alert and reading the card.
    const validation = outputOf(steps, 'validate');
    if (validation && validation.validation_ok === false) {
      const errors = Array.isArray(validation.errors) ? validation.errors.join(', ') : '';
      return sg.rejected(errors || sg.unknown);
    }
    const dedup = outputOf(steps, 'read-dedup');
    if (dedup && dedup.is_duplicate === true) return sg.outcomes.duplicate ?? 'duplicate';
    const down = outputOf(steps, 'respond-500');
    if (down) return sg.dedupUnavailable(str(rec(down.body).error, sg.unknown));
    return sg.received;
  }

  if (wf === '02-enrichment') {
    const assembled = outputOf(steps, 'assemble');
    const meta = rec(assembled?.enrichment_meta);
    const ok = Array.isArray(meta.sources_ok) ? (meta.sources_ok as string[]) : [];
    return sg.sources(ok.length ? ok.join(', ') : sg.noneLabel, meta.degraded === true);
  }

  if (wf === '03-ai-decision') {
    const final = outputOf(steps, 'finalize');
    const decision = rec(final?.decision);
    const verdict = str(decision.verdict, sg.unknown);
    const confidence = typeof decision.confidence === 'number' ? decision.confidence : null;
    return sg.decision(
      sg.verdicts[verdict] ?? verdict,
      confidence,
      decision.is_fallback === true,
    );
  }

  if (wf === '04-action-routing') {
    if (run.status === 'waiting') return sg.awaitingApproval;
    const audit = outputOf(steps, 'audit-record');
    const outcome = str(rec(audit).routing_outcome);
    if (outcome) return sg.outcomes[outcome] ?? outcome;
    const interpreted = outputOf(steps, 'interpret');
    const who = str(rec(rec(interpreted).approver).slack_username);
    if (who) return sg.approved(who);
    return sg.unknown;
  }

  if (wf === '05-audit-log') {
    const exposed = outputOf(steps, 'expose') ?? outputOf(steps, 'append');
    const row = num(rec(rec(exposed).audit).row_id ?? rec(exposed).row_id);
    if (row !== null) return sg.auditSealed(row);
    const failed = outputOf(steps, 'write-failed') ?? outputOf(steps, 'unusable');
    if (failed) return sg.auditLost(str(failed.error ?? failed.reason, sg.unknown));
    return sg.unknown;
  }

  if (wf === '06-error-handler') {
    const normalized = outputOf(steps, 'normalize');
    return sg.errorHandled(str(rec(normalized).error_code, sg.unknown));
  }

  return sg.unknown;
}

/** A fresh, empty case. Everything absent stays absent — nothing is invented. */
function blankCase(alertId: string, receivedAt: string): AlertCase {
  return {
    alert_id: alertId,
    received_at: receivedAt,
    state: 'ingested',
    severity: 'medium',
    rule_name: '',
    source_ip: '—',
    dest_ip: '—',
    host: null,
    raw_log: '',
    extensions: null,
    shadow_mode: false,
    executed: false,
    routing_outcome: null,
    action_taken: null,
    enrichment: null,
    enrichment_meta: null,
    decision: null,
    approval: null,
    audit: null,
    stages: [],
    errors: [],
    attack: [],
    code_lead: null,
    dwell_ms: null,
    // Not the journal's business: the inventory is console configuration, and
    // it is attached where the snapshot is assembled. `cases.ts` reads runs.
    repository: null,
    // Nor is this one, and for a stronger reason: picking a case up produces no
    // run at all, so there is nothing here to derive it from. `null` is what
    // this file can honestly say — NOT `open`, which would be a claim about a
    // table it never read. `snapshot.ts` is the one funnel that fills it.
    triage: null,
  };
}

/**
 * The identity fields, taken from the payload that entered the pipeline.
 *
 * `—` for the two addresses is a DISPLAY value the console has always used for
 * "not recorded"; `host` stays a value or `null`, because it decides whether an
 * isolation has a target at all and a display dash must never travel as data.
 */
function applyAlertFields(c: AlertCase, alert: Record<string, unknown>): void {
  c.severity = asSeverity(alert.severity);
  c.rule_name = str(alert.rule_name, c.rule_name);
  c.source_ip = str(alert.source_ip, c.source_ip === '' ? '—' : c.source_ip);
  c.dest_ip = str(alert.dest_ip, c.dest_ip === '' ? '—' : c.dest_ip);
  const host = str(alert.host);
  if (host) c.host = host;
  c.raw_log = str(alert.raw_log, c.raw_log);
  // NOTHING IS DISCARDED. Whatever the mapping had no column for rides in
  // `extensions`, and it has to reach the card: it is the raw material of an
  // audited decision, and the last place losing something is acceptable.
  const ext = alert.extensions;
  if (ext && typeof ext === 'object' && Object.keys(ext).length > 0) {
    c.extensions = { ...c.extensions, ...(ext as Record<string, unknown>) };
  }
}

/**
 * How the door answered: a LEGITIMATE stop before the audit, or `null`.
 *
 * ============================================================================
 * THE SAME THREE BRANCHES AS THE STAGE NOTE, DELIBERATELY
 *
 * `01-Ingestion` can end a case in three documented ways — the schema refused
 * it (400), deduplication had already seen it, or the deduplication store did
 * not answer (500) — and in all three the pipeline did what it was built to do:
 * it ANSWERED the sender, and nothing downstream will ever run.
 *
 * `noteFor` has read these same three node outputs, in this same order, since
 * the day `validation_ok` was found being read as `valid`. But a stage note is
 * PROSE on the case card: no screen can filter, rank or count on a sentence, so
 * the queue went on printing « Received » and the Tracking tab went on calling
 * the chain `running`. The fact had to become a value before two screens could
 * act on it.
 *
 * ABSENT IS NOT ACCEPTED. A run whose `validate` output was not fetched answers
 * `null` here, exactly as it does in `noteFor`: not read is not the same as not
 * refused.
 * ============================================================================
 */
function doorStop(steps: StepRecord[]): TerminalReason | null {
  const validation = outputOf(steps, 'validate');
  if (validation && validation.validation_ok === false) return 'schema_rejected';
  const dedup = outputOf(steps, 'read-dedup');
  if (dedup && dedup.is_duplicate === true) return 'duplicate';
  if (outputOf(steps, 'respond-500')) return 'dedup_down';
  return null;
}

/**
 * Where the case stands, from what actually happened.
 *
 * ORDER MATTERS AND IT IS NOT ALPHABETICAL. `awaiting_approval` outranks
 * everything below it because it is the only state that blocks a human, and
 * `failed` outranks the rest because a technical failure must not be dressed up
 * as a completed triage.
 *
 * `refused` sits at the BOTTOM, under every sign of progress, and that rung is
 * reachable: the window holds the last 120 runs, so it can cut between an old
 * 01-Ingestion and the 02 that followed it, leaving a case that visibly reached
 * the audit beside a NEW refusal of the same `alert_id`. Calling that case
 * refused would contradict the five stages printed under it. What `refused`
 * replaces is the fall-through — `ingested` now means « received, and still on
 * its way », which is what the queue prints it as.
 */
function deriveState(
  c: AlertCase, waiting: boolean, failed: boolean, refused: boolean,
): CaseState {
  if (waiting) return 'awaiting_approval';
  if (failed) return 'failed';
  if (c.executed) return 'actioned';
  if (c.routing_outcome) return 'closed';
  if (c.decision) return 'decided';
  if (c.enrichment) return 'enriched';
  if (refused) return 'refused';
  return 'ingested';
}

export interface CaseBuild {
  cases: AlertCase[];
  trace: TraceReport;
}

const STALL_AFTER_MS = 5 * 60 * 1000;
/** An approval legitimately waits. Its 30 minutes are never counted as a stall. */
const APPROVAL_GRACE_MS = 30 * 60 * 1000;

/**
 * Build both views — the stitched cases and the unreduced trace — in one pass.
 */
export function buildCases(
  runs: RunRecord[],
  stepsByRun: Map<string, StepRecord[]>,
  opts: { limit: number; locale: Locale; now?: () => Date },
): CaseBuild {
  const msg = messages(opts.locale);
  const sg = msg.stages;
  const now = (opts.now ?? (() => new Date()))();

  const cases = new Map<string, AlertCase>();
  const chains = new Map<string, TraceStep[]>();
  const executions: TraceExecution[] = [];
  const orphans: TraceExecution[] = [];
  const payloads = new Map<string, ReplayPayload>();
  /**
   * The door's answer, per alert — and AN ACCEPTANCE CLEARS IT.
   *
   * ==========================================================================
   * NOT « THE LAST 01 RUN WINS », BECAUSE THERE MAY BE NO LAST ONE
   *
   * A sender that fixes its mapping and re-sends under the same `alert_id`
   * leaves the case with two 01-Ingestion runs, and the obvious rule is that
   * the second one describes it. That rule needs the two to be ORDERED, and
   * two runs created in the same millisecond are not: `recentRuns` breaks that
   * tie on the run's UUID, and this file's own tie-break is the pipeline's
   * workflow order, which is equal for two runs of the same workflow. Measured
   * — a mutation of the precedence came back green on one pass and red on the
   * next, from nothing but which UUID sorted first.
   *
   * So the rule is written to give the SAME answer whichever way that coin
   * falls, and to fall on the safe side of it: a run the door let through
   * clears the case's stop, and no later refusal re-sets it. Telling an
   * operator an alert was refused when the pipeline in fact accepted it and is
   * triaging it is the one direction that costs something.
   * ==========================================================================
   */
  const doorStops = new Map<string, TerminalReason | null>();

  // Oldest first: a case is a story, and the stages have to read in the order
  // they happened rather than in the order the query returned them.
  //
  // THE TIE-BREAK IS THE PIPELINE'S OWN ORDER, and it is not decoration. A
  // sub-workflow is started by its parent, so under load the two runs land in
  // the SAME MILLISECOND — and sorted on the timestamp alone the case card
  // showed "03-AI-Decision → 01-Ingestion → …", which reads as a chain that ran
  // backwards. Run ids are UUIDs, so they order nothing. Within one instant the
  // canonical order is the one the pipeline is wired in.
  //
  // THE TWO KEYS ARE READ BEFORE THE SORT, NEVER INSIDE IT. Both are a pure
  // function of the run, so this compares the same numbers in the same order —
  // see `OrderedRun`, which carries the measurement.
  const ordered: OrderedRun[] = runs.map((run) => {
    const startedMs = Date.parse(run.startedAt);
    return {
      run,
      startedMs,
      order: WORKFLOW_ORDER.indexOf(run.workflowId),
      durationMs: durationOf(run, startedMs),
    };
  });
  ordered.sort((a, b) => (a.startedMs - b.startedMs) || (a.order - b.order));

  for (const { run, durationMs } of ordered) {
    const steps = stepsByRun.get(run.id) ?? [];
    const label = WORKFLOW_LABELS[run.workflowId] ?? null;
    const alertId = run.alertId;

    const exec: TraceExecution = {
      execution_id: run.id,
      workflow_id: run.workflowId,
      workflow: label,
      status: run.status,
      started_at: run.startedAt,
      duration_ms: durationMs,
      alert_id: alertId,
      orphan_reason: null,
      note: run.error,
      handoff: 'n/a',
      // No editor to link to any more. The run is inspectable in this console,
      // which is the point of having stopped depending on another one.
    };

    // --- The handoff contract: a step that ran and passed NOTHING -----------
    const handoffNode = NODE_CONTRACT[run.workflowId]?.find((n) => n.startsWith('to-'));
    if (handoffNode) {
      // `empty` and `absent` are DIFFERENT failures, and conflating them is the
      // defect the Tracking tab exists to expose: a handoff that ran and passed
      // nothing reports success, a handoff that never ran does not. A run still
      // going has not reached the question yet — `n/a`, not a failure.
      const out = outputOf(steps, handoffNode);
      exec.handoff = !ran(steps, handoffNode)
        ? (run.status === 'running' || run.status === 'waiting' ? 'n/a' : 'absent')
        : (out === null ? 'empty' : 'items');
    }

    if (!alertId) {
      // THE CONNECTIVITY PROBE IS EXPECTED, AND MUST NOT BE COUNTED.
      //
      // The Health tab's probe deliberately posts an invalid payload to prove
      // the entry point and the schema validator work end to end. It has no
      // `alert_id` by design, so it lands here — and counted as an anomaly it
      // makes the Tracking tab raise `attention` after every connectivity
      // test. A permanent alarm stops being read, which costs more than the
      // alarm was ever worth.
      //
      // It is LISTED, never counted: `UNEXPECTED_ORPHANS` is the list the
      // counter uses, and `diagnostic_probe` is deliberately not in it.
      const received = rec(inputOf(run));
      const marker = received.diagnostic_probe === true
        || rec(received.extensions).diagnostic_probe === true;
      exec.orphan_reason = marker
        ? 'diagnostic_probe'
        : steps.length === 0 ? 'empty_input' : 'no_alert_id';
      orphans.push(exec);
      executions.push(exec);
      continue;
    }

    executions.push(exec);

    let c = cases.get(alertId);
    if (!c) {
      c = blankCase(alertId, run.startedAt);
      cases.set(alertId, c);
    }

    // The original payload, read from the run that received it. A case that
    // never went through 01 keeps `null`: `POST /api/replay` refuses rather
    // than replaying an alert reconstructed from memory.
    if (run.workflowId === '01-ingestion') {
      const alert = rec(inputOf(run));
      applyAlertFields(c, alert);
      c.received_at = run.startedAt;
      // AS THE WEBHOOK RECEIVED IT, not as a card would print it: this is
      // replayed through the entry point, so it is input. See `ReplayPayload`.
      payloads.set(alertId, {
        source_ip: observed(alert.source_ip),
        dest_ip: observed(alert.dest_ip),
        rule_name: str(alert.rule_name),
        severity: asSeverity(alert.severity),
        raw_log: str(alert.raw_log),
      });
      const stop = doorStop(steps);
      if (stop === null) doorStops.set(alertId, null);
      else if (!doorStops.has(alertId)) doorStops.set(alertId, stop);
      const tuning = outputOf(steps, 'tuning');
      if (tuning && tuning.closed_by_rule === true) {
        // `applyTuningRules` reports the ACTION it took, not a routing outcome:
        // there is no `routing_outcome` on that output, so reading one gave a
        // silent fallback on every rule-closed alert. The action is the honest
        // name — `allow` and `suppress` are the two that close.
        c.routing_outcome = str(rec(tuning.tuning).action, 'rule_closed');
      }
    }

    if (run.workflowId === '02-enrichment') {
      const assembled = outputOf(steps, 'assemble');
      if (assembled) {
        applyAlertFields(c, assembled);
        if (assembled.enrichment) c.enrichment = assembled.enrichment as Enrichment;
        if (assembled.enrichment_meta) c.enrichment_meta = assembled.enrichment_meta as EnrichmentMeta;
      }
    }

    if (run.workflowId === '03-ai-decision') {
      const final = outputOf(steps, 'finalize');
      if (final) {
        applyAlertFields(c, final);
        if (final.decision) c.decision = final.decision as Decision;
        c.shadow_mode = final.shadow_mode === true;
      }
    }

    if (run.workflowId === '04-action-routing') {
      const request = outputOf(steps, 'request');
      const interpreted = outputOf(steps, 'interpret');
      const timedOut = outputOf(steps, 'timeout');
      const refused = outputOf(steps, 'rejected');
      const audit = outputOf(steps, 'audit-record');
      const executed = outputOf(steps, 'execute');
      const executedRecord = outputOf(steps, 'executed');
      const shadow = outputOf(steps, 'shadow-count');

      if (request) {
        // `buildApprovalRequest` returns a FLAT `ApprovalRequest`: there is no
        // `request.approval` to reach for first, so that branch had never once
        // run — and under it, two fields were read under names nothing writes.
        // The list of reasons is `approval_triggers`, read here as `triggers`,
        // so it was always empty. The deadline was worse: nothing on the
        // request carried it at all — `ttl_minutes` beside it is how long an
        // isolation LASTS — so the card printed a hardcoded 30, which is the
        // default value and therefore right until somebody changes it.
        // `buildApprovalRequest` now writes the deadline it already quotes to
        // Slack.
        const ap = rec(request);
        c.approval = {
          requested_action: (ap.requested_action ?? ap.proposed_action) as Approval['requested_action'],
          intent: str(ap.intent),
          blast_radius: str(ap.blast_radius),
          rollback_plan: str(ap.rollback_plan),
          triggers: Array.isArray(ap.approval_triggers) ? (ap.approval_triggers as string[]) : [],
          outcome: 'pending',
          approver: null,
          human_reasoning: null,
          timeout_minutes: typeof ap.timeout_minutes === 'number' ? ap.timeout_minutes : 30,
          requested_at: str(ap.requested_at) || run.startedAt,
          // WHAT THE TWO BUTTONS POST. `CaseView` reads this field and refuses
          // to submit without it, and nothing wrote it — so both controls
          // rendered disabled on every case the pipeline produced, and only
          // there, since `demo.ts` sets it. It is the RUN holding the wait,
          // never the wait's token: the token resolves the approval once and
          // irreversibly, and this object is answered by `get_alert` to a model
          // reading attacker-composed logs. `POST /api/approvals/:runId/resume`
          // does the resolving on the server, where the token stays.
          execution_id: run.id,
        };
      }
      if (c.approval) {
        if (refused) c.approval.outcome = 'rejected';
        if (timedOut) c.approval.outcome = 'timeout_escalated';
        // READ LAST, BECAUSE `interpret` IS THE NODE THAT DECIDES. `rejected`
        // and `timeout` are the branches taken because of its answer, so
        // neither may overwrite it.
        //
        // And its answer lives under `approval`: `interpretApproval` returns
        // `{ outcome, proposed_action, approval }` and no top-level `approved`.
        // Read for one, `approved === true` was false for every answer a human
        // ever gave — so an approval was filed as a REFUSAL, by nobody, for no
        // reason, on a case whose action had just been executed. And
        // `human_disagreement_rate` — the rate CLAUDE.md § Measurement calls
        // the one that gates leaving shadow mode — counts exactly that field,
        // so it read 100 the moment anybody approved anything.
        if (interpreted) {
          const settled = rec(rec(interpreted).approval);
          const outcome = str(rec(interpreted).outcome);
          // An outcome outside the three the transform can produce leaves the
          // branch above standing: this console shows no pipeline value it
          // cannot name.
          if (outcome === 'approved' || outcome === 'rejected' || outcome === 'timeout_escalated') {
            c.approval.outcome = outcome;
          }
          c.approval.approver = (settled.approver ?? null) as Approval['approver'];
          c.approval.human_reasoning = str(settled.human_reasoning) || null;
        }
      }

      // NEVER ASKED MEANS NO APPROVAL, not a pending one.
      //
      // `request` runs before the branch that decides whether anybody is
      // asked, so its output is there either way — and reading it
      // unconditionally put a `pending` approval on a CLOSED case, which reads
      // as a decision still waiting for somebody. An approval nobody was asked
      // for is invented data on the card; the routing outcome already says
      // what happened.
      //
      // THE CONDITION USED TO NAME ONE BRANCH, AND THERE ARE TWO. Both reach
      // `audit-record` without a wait ever being opened, and the graph says
      // they are the same shape in as many words: "it joins the audit record
      // directly, exactly like a request Slack refused". So a request the chat
      // transport REFUSED — a wrong channel, a revoked scope, an unreachable
      // webhook — kept its `pending` approval, and the card offered a live
      // Approve / Reject form whose buttons resolve through
      // `RunStore.openWaitOfRun`: there is no open wait, so the answer is
      // "that approval is not open any more; the first answer stands", about a
      // first answer that never existed. `assistant/tools.ts` reads this same
      // `outcome === 'pending'` three times — `alertRow`, `search_alerts` and
      // `get_attention`, which is what the shift handover is built on — so the
      // next shift was told to answer a question nobody had put.
      //
      // The fact is NOT "which branch suppressed it" but "was a wait ever
      // opened", and `attente` is the node that opens one. `beginStep` runs
      // before a handler, so a suspended wait already has its step row: a
      // genuinely pending approval is untouched, and a third bypass branch is
      // covered the day it is wired rather than the day somebody remembers a
      // list. That also makes the id load-bearing — renaming it would null
      // EVERY approval — which is why it is in `NODE_CONTRACT` above.
      if (!ran(steps, 'attente')) c.approval = null;

      if (executed) {
        c.executed = true;
        // `execute` is an `http` node: its output is `{ status, ok, body }`,
        // so the two names read here were written by nothing and the card
        // could never say WHICH action ran. `executed` is the transform one
        // hop on that states the outcome — the same node the audit record is
        // composed from, so the card and the append-only row cannot disagree.
        c.action_taken = str(rec(executedRecord).action_taken) || null;
      }
      // `below-threshold` is read DIRECTLY, not only through the audit record it
      // feeds. The reason an alert was never notified is the one thing the card
      // has to say about it, and it must not be lost if the audit write fails —
      // that would leave a closed case with no explanation at all.
      const suppressed = outputOf(steps, 'below-threshold');
      const outcome = str(rec(audit).routing_outcome)
        || str(rec(shadow).routing_outcome)
        || str(rec(suppressed).routing_outcome);
      if (outcome) c.routing_outcome = outcome;
    }

    if (run.workflowId === '05-audit-log') {
      const exposed = outputOf(steps, 'expose') ?? outputOf(steps, 'append');
      const failed = outputOf(steps, 'write-failed') ?? outputOf(steps, 'unusable');
      const body = rec(rec(exposed).audit ?? exposed);
      const rowId = num(body.row_id);
      c.audit = {
        // The pipeline SAYS whether it committed; that is a fact it holds and
        // we do not have to re-derive. The row id corroborates it — deriving
        // `committed` from the id alone is what turned a string into 38
        // untraceable decisions.
        committed: (body.committed === true || rowId !== null) && !failed,
        row_id: rowId,
        integrity_hash: str(body.integrity_hash) || null,
        prev_hash: str(body.prev_hash) || null,
        failure: failed ? str(rec(failed).error ?? rec(failed).reason, sg.unknown) : null,
      };
    }

    if (run.workflowId === '06-error-handler') {
      const normalized = outputOf(steps, 'normalize');
      const assessed = outputOf(steps, 'assess');
      c.errors.push({
        workflow: str(rec(normalized).workflow, run.workflowId),
        error_code: str(rec(normalized).error_code, 'unknown'),
        message: str(rec(normalized).message ?? run.error, sg.unknown),
        severity: (str(rec(assessed).severity, 'medium')) as ErrorEvent['severity'],
        at: run.startedAt,
        requires_replay: rec(assessed).requires_replay === true,
      });
    }

    // --- The stage line, and the trace step beside it ----------------------
    const status = stageStatus(run);
    const note = noteFor(run, steps, sg);
    const previous = c.stages[c.stages.length - 1];
    // FOLDED, NOT DROPPED. The pipeline amplifies — two alerts once produced
    // twenty-five runs of 06 — and printing all of them drowns the card while
    // hiding them hides the defect. The repeat count is the honest middle.
    if (previous && previous.workflow === (label ?? run.workflowId)
      && previous.note === note && previous.status === status) {
      previous.repeat = (previous.repeat ?? 1) + 1;
    } else {
      c.stages.push({
        workflow: label ?? run.workflowId,
        execution_id: run.id,
        status,
        started_at: run.startedAt,
        duration_ms: durationMs,
        note,
      });
    }

    // Only the five pipeline stages belong to a chain. 06 is called from the
    // error branch of any parent and never sits IN the sequence — putting it
    // there would make every handled incident look like a sixth step nobody
    // designed.
    if (CHAIN_STEPS.includes(label as ChainStep)) {
      const chain = chains.get(alertId) ?? [];
      chain.push({
        workflow: label as ChainStep,
        execution_id: run.id,
        status: status === 'success' ? 'success' : status,
        started_at: run.startedAt,
        duration_ms: durationMs,
        handoff: exec.handoff,
      });
      chains.set(alertId, chain);
    }
  }

  // --- Second pass: the states, which depend on the whole case -------------
  for (const c of cases.values()) {
    const waiting = c.stages.some((s) => s.status === 'waiting');
    const failed = c.stages.some((s) => s.status === 'error') || c.errors.length > 0;
    // ONLY THE SCHEMA REFUSAL BECOMES A STATE. A duplicate was not refused, it
    // was already known, and the deduplication store's 500 is the console's own
    // fault rather than the sender's — three different remedies, and the queue
    // has one word to say them in. The other two are named on the Tracking tab
    // by `terminal_reason` below; what the queue should call them is `B-30`.
    c.state = deriveState(c, waiting, failed, doorStops.get(c.alert_id) === 'schema_rejected');
    // INFERRED from the rule name and the log, and labelled as inferred on the
    // card. A technique asserted without saying where it came from is the kind
    // of false rigour this product refuses everywhere else.
    c.attack = tagAttack(c.rule_name, c.raw_log);
    // J0.2 — read off the tags just computed, never off the rule name a second
    // time: the card prints those tags, so the reason for the offer is
    // checkable against something already on the screen.
    c.code_lead = codeLead(c.attack);
    const last = c.stages[c.stages.length - 1];
    c.dwell_ms = last
      ? Math.max(0, Date.parse(last.started_at) + (last.duration_ms ?? 0) - Date.parse(c.received_at))
      : null;
  }

  const list = [...cases.values()];
  const times = ordered.map((o) => o.startedMs).filter(Number.isFinite);

  const traceChains: TraceChain[] = [...chains.entries()].map(([alertId, steps]) => {
    const c = cases.get(alertId)!;
    const lastAt = steps.reduce(
      (acc, s) => Math.max(acc, Date.parse(s.started_at ?? '') + (s.duration_ms ?? 0)), 0,
    );
    const idle = now.getTime() - lastAt;
    const awaiting = steps.some((s) => s.status === 'waiting');
    const broken = steps.find((s) => s.handoff === 'empty');
    const audited = c.audit !== null;
    /**
     * A STOP BY DESIGN IS NOT A HOLE, and this field is how the tab says so.
     *
     * `TerminalReason`'s own comment reads *« a legitimate reason for a stop
     * BEFORE the audit »*, and the catalogue carries one sentence for each of
     * its three values. What this line wrote was `'audited'` — a fourth value
     * the union never declared, reaching the browser through a cast, where
     * `t.terminalReasons[reason]` answers `undefined` and the paragraph under
     * every COMPLETED chain renders empty. So the field carried the one case it
     * was written to exclude, and the three it exists for arrived as `null`.
     */
    const terminal = audited ? null : (doorStops.get(alertId) ?? null);
    /** Reached the audit, or stopped where it was meant to. Neither is stuck. */
    const settled = audited || terminal !== null;
    // The 30 approval minutes are NEVER counted as a stall: a pipeline waiting
    // for a person is working exactly as designed, and flagging it red would
    // teach an operator to ignore the colour that matters. A chain the door
    // answered is the same argument: it is not silent, it is finished — and
    // counted as a stall it raised « something to look at » for half an hour on
    // every alert a sender's mapping bug got refused.
    const stalled = !awaiting && !settled && idle > STALL_AFTER_MS
      && idle < APPROVAL_GRACE_MS + STALL_AFTER_MS;

    // `complete` covers both, which is what its own help sentence has always
    // promised: *« The audit step was reached, or the stop was by design. »*
    const verdict: TraceChain['verdict'] = broken ? 'broken'
      : c.state === 'failed' ? 'failed'
        : awaiting ? 'awaiting'
          : settled ? 'complete'
            : stalled ? 'stalled' : 'running';

    return {
      alert_id: alertId,
      received_at: c.received_at,
      last_activity_at: new Date(lastAt).toISOString(),
      idle_ms: idle,
      verdict,
      steps,
      // The stages that never ran for this case. A short chain is not
      // necessarily broken — a duplicate legitimately stops at 01 — so this is
      // a list to READ beside the verdict, not a verdict of its own.
      missing: CHAIN_STEPS.filter((w) => !steps.some((s) => s.workflow === w)),
      terminal_reason: terminal,
      break_at: broken ? broken.workflow : null,
      replayable: payloads.has(alertId),
      // NO `as TraceChain`. The cast was what let `'audited'` through: the
      // field is typed to a closed union and the assertion silenced it.
    };
  });

  const counts = {
    broken: traceChains.filter((c) => c.verdict === 'broken').length,
    stalled: traceChains.filter((c) => c.verdict === 'stalled').length,
    failed: traceChains.filter((c) => c.verdict === 'failed').length,
    awaiting: traceChains.filter((c) => c.verdict === 'awaiting').length,
    running: traceChains.filter((c) => c.verdict === 'running').length,
    complete: traceChains.filter((c) => c.verdict === 'complete').length,
    // ONLY THE UNEXPECTED ONES. A diagnostic probe is a run we caused on
    // purpose; counting it would light the tab after every health check.
    orphans: orphans.filter(
      (o) => o.orphan_reason && UNEXPECTED_ORPHANS.includes(o.orphan_reason),
    ).length,
    attention: 0,
  };
  counts.attention = counts.broken + counts.stalled + counts.orphans;

  const trace: TraceReport = {
    generated_at: now.toISOString(),
    window: {
      limit: opts.limit,
      inspected: runs.length,
      attached: runs.length - orphans.length,
      oldest_at: times.length ? new Date(Math.min(...times)).toISOString() : null,
      newest_at: times.length ? new Date(Math.max(...times)).toISOString() : null,
      // The window is FULL, so older runs exist that this view knows nothing
      // about. Saying so beats letting someone read "no broken chain" as a
      // statement about their whole history.
      truncated: runs.length >= opts.limit,
    },
    stall_after_ms: STALL_AFTER_MS,
    chains: traceChains,
    orphans,
    executions,
    counts,
  };

  // The alerts stay HERE, against the trace they belong to, instead of riding
  // to the browser inside it. `replayPayload` is the only way back to them.
  REPLAY_PAYLOADS.set(trace, payloads);

  return { cases: list, trace };
}
