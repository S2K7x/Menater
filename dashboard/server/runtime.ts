/**
 * The built-in engine, and everything mounted around it.
 *
 * ============================================================================
 * WHAT LIVES HERE
 *
 * The engine, its Postgres pool, the tuning-rule store and the resolver that
 * turns a credential NAME into its value. They belong together because they
 * share one lifecycle: all four are rebuilt when the database coordinates
 * change, and `engineKey()` is what notices that they must be.
 *
 * The routes never build any of this. They ask for it, and get `null` when no
 * database is configured — which is a state to REPORT, not to paper over.
 * ============================================================================
 */

import { Engine } from './engine/engine.ts';
import { PgRunStore, createPool, describePgError, describeQueryError } from './engine/pg-store.ts';
import type { RunStore } from './engine/store.ts';
import { pureHandlers, TransformRegistry } from './engine/nodes/pure.ts';
import { ioHandlers } from './engine/nodes/io.ts';
import { controlHandlers } from './engine/nodes/control.ts';
import { buildRegistry } from './engine/transforms/registry.ts';
import { PIPELINE_WORKFLOWS } from './engine/workflows/pipeline.ts';
import { ROUTING_WORKFLOWS } from './engine/workflows/routing.ts';
import { RuleStore } from './rules-store.ts';
import { CaseTriageStore } from './case-triage.ts';
import { CaseNoteStore } from './case-notes.ts';
import type { Queryable } from './audit-chain.ts';
import { getConfig } from './config.ts';

/**
 * The built-in engine, mounted on demand.
 *
 * ============================================================================
 * IT MAY NOT EXIST, AND THAT IS A NORMAL STATE
 *
 * With no database configured there is no engine: `null`. The console stays
 * entirely usable — triage queue, tracking, metrics, code analysis — and the
 * alert entry point says plainly why it refuses.
 *
 * Forcing it onto an in-memory store would be worse: executions would vanish
 * on every restart, pending approvals included. A thirty-minute wait lost to a
 * redeployment is a human decision asked for twice — or worse, never got.
 * ============================================================================
 */
let engineCache: {
  key: string; engine: Engine; store: PgRunStore; pool: ReturnType<typeof createPool>;
} | null = null;

/**
 * The pipeline variables, in the shape the engine reads them.
 *
 * ONE SPELLING, AND THAT IS THE POINT. `config.variables` is the only store
 * that decides what the pipeline does, and it is re-read on every call so a
 * change made in the interface applies to the next alert with no restart.
 * Anything that wants to REPORT what the pipeline will do — `get_setup_state`
 * answers it to a model — has to read the same map the engine will, or it
 * becomes a second answer able to disagree with the first.
 *
 * `config.pipeline` used to be that second answer: eleven fields on a Settings
 * sub-tab, identical to eleven of these variables down to their defaults, and
 * read by nothing. See the traps table in `CLAUDE.md`.
 */
export function pipelineVariables(): Map<string, unknown> {
  return new Map<string, unknown>(Object.entries(getConfig().variables));
}

export function engineKey(): string {
  const db = getConfig().database;
  return `${db.host}:${db.port}/${db.database}/${db.user}/${db.ssl}`;
}

export function getEngine(): Engine | null {
  const db = getConfig().database;
  // No host or no database: nothing to mount. We do not guess an address.
  if (!db.host || !db.database) return null;

  const key = engineKey();
  if (engineCache && engineCache.key === key) return engineCache.engine;
  if (engineCache) void engineCache.pool.end().catch(() => {});

  const pool = createPool(db);
  const store = new PgRunStore(pool);

  // The variables are re-read ON EVERY CALL: changing them in the interface
  // takes effect at the next execution, with no restart. That is the whole
  // point of the Workflow tab.
  const vars = pipelineVariables;
  const now = () => new Date();

  const transforms: TransformRegistry = buildRegistry({
    now,
    /**
     * Where the approver clicking the Slack button lands.
     *
     * NOT `/api/approvals/<id>`: that route only accepts POST, and
     * a browser gets a JSON 404 from it. That route carries the approval
     * action, not the page from which it is triggered.
     *
     * The console has no URL routing at all — no deep link to a case —
     * so the link opens the application, where the alert is waiting in the
     * queue. The `?run=` does nothing TODAY: it identifies the execution for
     * the day the interface can open it directly, rather than losing that
     * information in the link.
     */
    resumeUrl: (runId: string) =>
      `${getConfig().tunnel.hostname || ''}/?run=${encodeURIComponent(runId)}`,
  });

  const deps = {
    transforms,
    vars,
    now,
    secret: (name: string) => secretFor(name),
    query: queryDep(pool),
    runSubflow: async (workflowId: string, input: unknown, alertId: string | null) => {
      const run = await engine.start(workflowId, input, alertId);
      return { run_id: run.id, status: run.status };
    },
  };

  const engine = new Engine({
    store,
    handlers: { ...pureHandlers(deps), ...ioHandlers(deps), ...controlHandlers(deps) },
    now,
  });
  for (const wf of [...PIPELINE_WORKFLOWS, ...ROUTING_WORKFLOWS]) engine.register(wf);

  engineCache = { key, engine, store, pool };
  return engine;
}

/**
 * Rule store, on the engine's own pool.
 *
 * `null` when no database is configured — the console then says the rules
 * cannot be read, rather than showing an empty list that would look like
 * "no rules" instead of "no answer".
 */
/**
 * The run journal, for READING.
 *
 * The console's queue, metrics and Tracking tab are built from it — see
 * `engine/cases.ts`. Exposed separately from `getEngine()` because reading the
 * journal must not require the engine to be startable: a store that answers is
 * enough to show what already happened.
 */
export function getEngineStore(): RunStore | null {
  // Mounting the engine is what builds the store, and it is idempotent per
  // database key. Reading the journal therefore costs nothing extra, and it
  // cannot end up reading a store the engine is not using.
  getEngine();
  return engineCache?.store ?? null;
}

/**
 * The pool, narrowed to the one thing the audit-chain check needs (S1.3).
 *
 * `Queryable` and not `Pool`: this returns a connection pool to a module whose
 * whole job is to run ONE read-only `SELECT`, and handing it `connect()` and
 * `end()` would hand it the lifecycle this file owns. It mirrors
 * `getEngineStore()` rather than `getRuleStore()` for the same reason that one
 * gives: verifying what was already written must not require the engine to be
 * startable.
 */
export function getAuditPool(): Queryable | null {
  // Mounting the engine is what builds the pool, and it is idempotent per
  // database key — so this cannot end up reading a database the engine is not
  // using.
  getEngine();
  return engineCache?.pool ?? null;
}

export function getRuleStore(): RuleStore | null {
  const engine = getEngine();
  if (!engine || !engineCache) return null;
  return new RuleStore(engineCache.pool);
}

/**
 * The store of the triage status a human puts on a case (S1.1).
 *
 * `null` when no database is configured, like every other store here — and
 * `snapshot.ts` turns that into `triage: null` on every case rather than into
 * `open`, because the console then knows nothing about who has what. Mounted
 * on the engine's own pool: a triage status is read on every rebuild of the
 * queue, beside the runs, so a second pool would be a second connection budget
 * for the same screen.
 */
export function getCaseTriageStore(): CaseTriageStore | null {
  const engine = getEngine();
  if (!engine || !engineCache) return null;
  return new CaseTriageStore(engineCache.pool);
}

/**
 * The store of the investigation notes a human writes on a case (S1.2).
 *
 * `null` when no database is configured, like every other store here. What
 * `routes/cases.ts` does with that is NOT what `snapshot.ts` does with a null
 * triage store: there is no sample set of notes to fall back to, so the notes
 * route answers a named 503 rather than an empty list — an empty list is the
 * positive claim *nobody has worked on this case*, and a console with no
 * database has not earned it.
 *
 * Mounted on the engine's own pool, for the reason `getCaseTriageStore` gives:
 * the notes are read while an analyst has a card open, on the same screen the
 * runs came from, so a second pool would be a second connection budget for one
 * screen.
 */
export function getCaseNoteStore(): CaseNoteStore | null {
  const engine = getEngine();
  if (!engine || !engineCache) return null;
  return new CaseNoteStore(engineCache.pool);
}

/**
 * The engine's SQL dependency: `pool.query`, with the cause of a failure named.
 *
 * ============================================================================
 * THE ENGINE RECORDS THIS STRING AS THE STEP ERROR
 *
 * `nodes/io.ts`'s own header says where it then goes: « the console prints that
 * string in the two places somebody reads while an incident is open: the
 * technical incident on the card, and the run's note in the Tracking tab ». It
 * is also `soc_run.error`, which `injection.ts` hands back as the `detail` of
 * a test alert and of a replay.
 *
 * This was a bare `pool.query`, so a refused connection travelled as `pg`
 * raises it — an `AggregateError` whose `.message` is the EMPTY STRING when
 * the host resolves to more than one address. `ruleDb`, directly below, has
 * wrapped the rule store's queries in `describePgError` since the day the
 * Rules tab answered in French; the pool's OTHER direct consumer wrapped
 * nothing. The mirror of a rule is not the rule, in the same file.
 *
 * It is the two `postgres` nodes that pay: `dedup` in `01-Ingestion`, and the
 * audit write in `05-Audit-Log` — whose incident reads « the audit write
 * failed: the trace of this alert is lost », with the cause interpolated.
 *
 * EXPORTED FOR ITS TEST, and for nothing else. The one thing it adds over
 * `pool.query` is a sentence on the failure path, and that path cannot be
 * reached through `getEngine()` without a database that answers the run header
 * and then stops answering. `pg-empty-message.test.ts` drives it directly.
 * ============================================================================
 */
export function queryDep(pool: Queryable) {
  return async (sql: string, params: unknown[]): Promise<unknown[]> => {
    try {
      return (await pool.query(sql, params)).rows;
    } catch (err) {
      throw new Error(describeQueryError(err, sql));
    }
  };
}

/**
 * A rule-store failure that must be reported as a database problem.
 *
 * `getRuleStore()` answers whether a database is CONFIGURED, not whether it
 * answers. Every call below that guard could therefore still fail at connect
 * time, and fell to the catch-all — which replies 500 with pg's own message.
 * On `ECONNREFUSED` that message is the EMPTY STRING, so the Rules tab showed
 * a failure with no cause: the very defect already fixed on the webhook, in a
 * place the fix was never applied.
 *
 * It matters more here than elsewhere: an unreadable rule set is
 * indistinguishable from an empty one, and an empty one means no rule ever
 * fires — green everywhere, and nothing being filtered.
 */
export class RuleDbError extends Error {}

/**
 * Runs a rule-store call, naming the database as the cause if it fails.
 *
 * NOT called `db`: `getEngine()` holds a local `const db = getConfig().database`,
 * and a module function shadowed by a local of the same name is exactly the
 * alias trap this project already paid for once.
 */
export async function ruleDb<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err) {
    // ENGLISH, like `PgRunStore.q()`'s `Database (SELECT)` — the sibling that
    // describes every other query failure, imported on the line above. This
    // one said `Base de données (règles)`, and it is the WHOLE content of the
    // Rules tab on an install whose database refuses: read off the rendered
    // page in Chromium, not out of the source. No catalogue sweep could see
    // it, because a template literal in a server module was never asked
    // anything.
    throw new RuleDbError(describePgError(err, 'Database (rules)'));
  }
}

/**
 * Resolves a credential by its NAME.
 *
 * Every key the pipeline uses is resolved through here, from `process.env` AT
 * CALL TIME — which is what lets a key set in Settings take effect on the next
 * alert with no restart. A missing credential fails its node by NAMING it,
 * which is what saves you from chasing a 401 at the provider's end.
 */
export function secretFor(name: string): string | undefined {
  const env = process.env[name.toUpperCase().replace(/[.-]/g, '_')];
  return env === '' ? undefined : env;
}
