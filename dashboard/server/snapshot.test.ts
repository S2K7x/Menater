/**
 * The snapshot cache, and the one thing it must never do.
 *
 * ============================================================================
 * WHY THIS FILE EXISTS
 *
 * `snapshot.ts` is the console's central read path — the triage queue, the
 * metrics and the Tracking tab are all one cached object — and it had no test
 * at all. Its cache is four constants and twenty lines, and the traps table
 * already records what those twenty lines get wrong when they are written
 * carelessly: *"Invalidating `cache` without `inFlight`: a traversal that
 * started before a write finishes after it, and reinstalls the pre-approval
 * state in the cache."*
 *
 * That fix was made — `invalidate()` throws away both references. It was not
 * enough, and this file is the proof: throwing away the REFERENCE does not stop
 * the disowned rebuild, which is still running, from writing its result into
 * the cache when it lands, with a brand-new timestamp on top of it.
 * ============================================================================
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { INPUT_NOT_READ, OUTPUT_NOT_READ } from './engine/types.ts';
import type { RunRecord, StepRecord } from './engine/types.ts';
import { CASE_INPUTS, CASE_OUTPUTS } from './engine/cases.ts';

/** The run journal the console reads, under test control. */
let runs: RunRecord[] = [];
/** Held open to keep a rebuild in flight for as long as a test needs. */
let gate: { promise: Promise<void>; open: () => void } | null = null;
let reads = 0;

const deferred = () => {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => { open = () => resolve(); });
  return { promise, open };
};

const store = {
  async recentRuns(
    opts: { inputOf?: (r: Pick<RunRecord, 'workflowId' | 'alertId'>) => boolean } = {},
  ): Promise<RunRecord[]> {
    reads += 1;
    // RECORDED AND HONOURED, for the reason `stepsOfMany` below is: the saving
    // is the option being passed, so a fake that ignored it would stay green
    // over a `snapshot.ts` that went back to asking for every input.
    inputsAskedFor = opts.inputOf ?? null;
    // What the journal held WHEN IT WAS ASKED, not when it got round to
    // answering. That is the whole shape of the defect: a slow answer to an
    // early question, arriving after a write it knows nothing about.
    const answer = opts.inputOf === undefined
      ? runs
      : runs.map((r) => (opts.inputOf!(r) ? r : { ...r, input: INPUT_NOT_READ }));
    if (gate) await gate.promise;
    return answer;
  },
  async stepsOfMany(
    ids: string[],
    opts: { outputsOf?: ReadonlySet<string> } = {},
  ): Promise<Map<string, StepRecord[]>> {
    // RECORDED AND HONOURED, both. Recorded because the saving is the option
    // being passed — a fake that ignored it would go green over a
    // `snapshot.ts` that asks for every output again. Honoured because every
    // other test in this file then reads the window production reads.
    askedFor = opts.outputsOf ?? null;
    return new Map(ids.map((id) => [id, (steps.get(id) ?? []).map((st) => (
      opts.outputsOf === undefined || opts.outputsOf.has(st.nodeId)
        ? st
        : { ...st, output: OUTPUT_NOT_READ }
    ))]));
  },
};

/** The outputs the last rebuild asked the journal for. */
let askedFor: ReadonlySet<string> | null = null;
/** The input predicate the last rebuild handed the journal. */
let inputsAskedFor:
  ((r: Pick<RunRecord, 'workflowId' | 'alertId'>) => boolean) | null = null;

const steps = new Map<string, StepRecord[]>();

/**
 * The journal, and the pipeline variables beside it.
 *
 * `pipelineVariables` is doubled rather than left to the real module for the
 * same reason `getEngineStore` is: the real one reads `getConfig()`, which the
 * next block replaces. An empty map is a real state — no variable configured —
 * and `readShadowMode` reads it as watch-only, the fail-safe. What the
 * snapshot does with that reading is claimed in
 * `pipeline-authority.test.ts`; this file's subject is the cache.
 */
vi.mock('./runtime.ts', () => ({
  getEngineStore: () => store,
  pipelineVariables: () => new Map<string, unknown>(),
  // S1.1 — no triage store, which leaves every case's `triage` at `null`: this
  // file's subject is WHICH SET of runs a snapshot was built from, and a status
  // on each case would be a second thing for `ids()` to be wrong about. What a
  // triage store does to a live rebuild is claimed in `case-triage.test.ts`.
  getCaseTriageStore: () => null,
}));

vi.mock('./config.ts', () => ({
  connectionString: () => 'postgres://test/menater',
  getConfig: () => ({
    database: { host: 'db.test', port: 5432, database: 'menater' },
    console: { refreshSeconds: 20, executionWindow: 120, forceDemo: false },
    inventory: { entries: [] },
  }),
}));

const { invalidate, snapshot } = await import('./snapshot.ts');
const { DEFAULT_LOCALE } = await import('./i18n.ts');

/**
 * One ingestion run for an alert. Enough for `buildCases` to produce a case —
 * the point here is which SET of runs a snapshot was built from, never what a
 * case contains.
 */
function run(alertId: string): RunRecord {
  return {
    id: `run-${alertId}`,
    workflowId: '01-ingestion',
    workflowVersion: 1,
    status: 'done',
    alertId,
    input: { alert_id: alertId, rule_name: 'r', severity: 'high', raw_log: 'l' },
    startedAt: '2026-09-11T10:00:00.000Z',
    endedAt: '2026-09-11T10:00:01.000Z',
    error: null,
  };
}

const ids = (snap: { cases: { alert_id: string }[] }) => snap.cases.map((c) => c.alert_id).sort();

beforeEach(() => {
  invalidate();
  gate = null;
  reads = 0;
  runs = [];
  askedFor = null;
  inputsAskedFor = null;
  steps.clear();
});

describe('what a rebuild asks the run journal for', () => {
  /**
   * THE SAVING IS THIS ONE ARGUMENT, so it is what the test claims.
   *
   * Every node writes its output to the journal and that is the point — six
   * months later it is the only thing that explains why a branch was taken.
   * But a rebuild reads the outputs of the node ids `NODE_CONTRACT` declares,
   * 29 of the 81 nodes in the six workflows, and measured against a real
   * Postgres the rest was 70% of the jsonb the query pulled: fetched, parsed
   * into JavaScript objects and dropped, on the single thread that also
   * answers the ingestion webhook.
   */
  it('asks for exactly the outputs the case builder declares it reads', async () => {
    runs = [run('A')];
    await snapshot(DEFAULT_LOCALE);
    expect(askedFor, 'the rebuild asked for every output').not.toBeNull();
    // Equality with the reader's own derived set, not a list retyped here: a
    // second list is a second thing to keep in step, and this project has paid
    // for that more than once.
    expect([...askedFor!].sort()).toEqual([...CASE_OUTPUTS].sort());
  });

  it('asks for exactly the inputs the case builder declares it reads', async () => {
    // The same claim one level up, and the one the whole night is about: the
    // other four runs an alert produces each carry the alert AGAIN as their
    // sub-workflow payload, and nobody opens it. Measured on a real Postgres
    // over a seeded window: 895,641 bytes of input in the table, 99,049 read.
    runs = [run('A')];
    await snapshot(DEFAULT_LOCALE);
    expect(inputsAskedFor, 'the rebuild asked for every input').not.toBeNull();
    // Identity with the reader's own predicate, not a predicate retyped here:
    // the rule has to exist once, which is why it is a function and not data.
    expect(inputsAskedFor).toBe(CASE_INPUTS);
  });

  it('still reads the input of a run with no alert id, which is a SUB-workflow too', async () => {
    // THE HALF A LIST OF WORKFLOW IDS WOULD HAVE LOST, and it is behavioural
    // rather than a property of the predicate: `cases.ts` opens the input of
    // EVERY run without an `alert_id`, to tell the Health tab's connectivity
    // probe from a real anomaly. A sub-workflow trigger that ran without
    // receiving anything has no `alert_id` either — that is the `empty_input`
    // signature the Tracking tab exists to show — so a predicate narrowed to
    // `01-ingestion` sends the rebuild into `inputOf`'s throw, and the console
    // falls back to the sample set with a message about the database.
    runs = [{
      id: 'run-orphan',
      workflowId: '02-enrichment',
      workflowVersion: 1,
      status: 'done',
      alertId: null,
      input: null,
      startedAt: '2026-09-11T10:00:00.000Z',
      endedAt: '2026-09-11T10:00:01.000Z',
      error: null,
    }];
    const snap = await snapshot(DEFAULT_LOCALE);
    expect(snap.health.mode, 'the rebuild threw and fell back to the sample set').toBe('live');
    expect(snap.trace.orphans.map((o) => o.orphan_reason)).toEqual(['empty_input']);
  });

  it('does not ask for the outputs of the nodes it never reads', async () => {
    // Named one by one because they are the expensive ones: `prompt` carries
    // the whole triage prompt with the raw log inside it, `model` the answer,
    // and the three enrichment nodes a provider payload each.
    for (const id of ['prompt', 'model', 'shodan', 'abuseipdb', 'virustotal', 'in']) {
      expect(CASE_OUTPUTS.has(id), `${id} is being fetched`).toBe(false);
    }
  });
});

describe('a rebuild that invalidate() disowned', () => {
  /**
   * THE DEFECT. The queue is rebuilt in the background while an operator
   * answers an approval. The write lands, `invalidate()` runs — and then the
   * rebuild that had already read the database finishes and puts what it read
   * BEFORE the write back into the cache, stamped `Date.now()`. The cache is
   * fifteen seconds long, so the console goes on showing the pre-approval queue
   * for up to fifteen seconds after the operator was told the approval was
   * sent, and nothing anywhere says so.
   */
  it('does not put what it read before the write back into the cache', async () => {
    runs = [run('BEFORE')];
    gate = deferred();

    // A background rebuild, started before the write: it has asked the database
    // and is waiting for the answer.
    const inFlight = snapshot(DEFAULT_LOCALE);

    // The write lands. This is `POST /api/approvals/:runId/resume`.
    runs = [run('BEFORE'), run('AFTER')];
    invalidate();

    // Only now does the pre-write read come back.
    gate.open();
    expect(ids(await inFlight)).toEqual(['BEFORE']);

    // The next poll must see the alert the write added. Before the fix it saw
    // the disowned rebuild's answer, served from a cache it had no right to
    // install itself in.
    gate = null;
    expect(ids(await snapshot(DEFAULT_LOCALE))).toEqual(['AFTER', 'BEFORE']);
  });

  /**
   * The same defect, stated as the operator meets it: `force` is the "Refresh"
   * button and the injection follow-up, and its whole contract is that it does
   * not answer from the cache. A disowned rebuild installing a fresh timestamp
   * is invisible to that promise — `force` rebuilds, so it was never the path
   * that broke — but the periodic poll behind it is the one the operator is
   * actually watching.
   */
  it('leaves the cache empty, so the next read goes back to the journal', async () => {
    runs = [run('BEFORE')];
    gate = deferred();
    const inFlight = snapshot(DEFAULT_LOCALE);
    invalidate();
    gate.open();
    await inFlight;

    const before = reads;
    gate = null;
    await snapshot(DEFAULT_LOCALE);
    expect(reads, 'the journal was not re-read').toBe(before + 1);
  });
});

describe('what the cache is for, and must go on doing', () => {
  /**
   * The reason `inFlight` exists at all. Ten tabs on a triage desk is the
   * normal state, and ten full walks of the run journal in parallel is what
   * this shares away. A fix for the defect above that also broke this would
   * have traded a fifteen-second lie for a tenfold read.
   */
  it('shares one walk of the journal between concurrent callers', async () => {
    runs = [run('A')];
    gate = deferred();

    const all = Promise.all([
      snapshot(DEFAULT_LOCALE), snapshot(DEFAULT_LOCALE), snapshot(DEFAULT_LOCALE),
    ]);
    gate.open();
    const [a, b, c] = await all;

    expect(reads).toBe(1);
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('serves a fresh snapshot from memory rather than re-reading', async () => {
    runs = [run('A')];
    await snapshot(DEFAULT_LOCALE);
    await snapshot(DEFAULT_LOCALE);
    expect(reads).toBe(1);
  });

  /**
   * The same OBJECT, not merely the same data — and that is now load-bearing
   * rather than incidental. `json()` encodes a body once per object identity,
   * so handing back a copy would pay for the serialisation and the gzip of a
   * 563 kB payload again on every poll of every open tab. See
   * `respond-encoding.test.ts`.
   */
  it('hands back the same object, which is what lets the answer be encoded once', async () => {
    runs = [run('A')];
    expect(await snapshot(DEFAULT_LOCALE)).toBe(await snapshot(DEFAULT_LOCALE));
  });

  /**
   * Carried ON the snapshot rather than bolted onto it by the route, for the
   * reason above: `{ ...snap, refresh_seconds }` was a new object per request.
   */
  it('carries the refresh cadence the screen reads', async () => {
    runs = [run('A')];
    expect((await snapshot(DEFAULT_LOCALE)).refresh_seconds).toBe(20);
  });

  /**
   * A rebuild nothing disowned is the ordinary case, and it MUST publish: a
   * cache that never fills is the tenfold read above, arrived at from the other
   * side.
   */
  it('publishes the result of a rebuild that was never invalidated', async () => {
    runs = [run('A')];
    await snapshot(DEFAULT_LOCALE);
    runs = [run('A'), run('B')];
    // No `invalidate()`: the cache is still fresh and is allowed to answer.
    expect(ids(await snapshot(DEFAULT_LOCALE))).toEqual(['A']);
    expect(reads).toBe(1);
  });

  /**
   * WHAT BOUNDS THE COST OF REFUSING TO PUBLISH.
   *
   * Never publishing a disowned rebuild means that writes arriving faster than
   * a rebuild completes would leave the cache permanently empty, and every poll
   * would walk the journal again. That is acceptable only because the OTHER
   * half of this cache still holds in that regime: concurrent callers share one
   * walk. Ten tabs on a triage desk is the load this protects against, and it
   * is unchanged by an invalidation — so the worst case is one rebuild per poll
   * cycle, never one per tab.
   */
  it('still shares one walk between concurrent callers after an invalidation', async () => {
    runs = [run('A')];
    await snapshot(DEFAULT_LOCALE);
    invalidate();

    gate = deferred();
    const before = reads;
    const all = Promise.all([
      snapshot(DEFAULT_LOCALE), snapshot(DEFAULT_LOCALE), snapshot(DEFAULT_LOCALE),
    ]);
    gate.open();
    await all;

    expect(reads).toBe(before + 1);
  });

  it('force asks the journal again even with a fresh cache', async () => {
    runs = [run('A')];
    await snapshot(DEFAULT_LOCALE);
    runs = [run('A'), run('B')];
    expect(ids(await snapshot(DEFAULT_LOCALE, true))).toEqual(['A', 'B']);
    expect(reads).toBe(2);
  });
});

/**
 * The one funnel every case passes through, and the case it used to skip.
 *
 * `withRepositories` returned early when the service inventory was empty —
 * correct while the inventory was the only thing that could name a repository,
 * and a silent hole the moment a promoted finding could carry its own. The
 * install it hurt is the common one: nobody has filled the table in, and the
 * back-reference that needs no table disappeared with it.
 *
 * The config mock above has `inventory: { entries: [] }`, which is exactly
 * that install. The alert is built by the REAL mapping rather than written out
 * here, for the reason the whole of `findings.test.ts` exists.
 */
describe('which code a case is about', () => {
  it('reaches a case from its own scan even with an empty inventory', async () => {
    const { findingToAlert } = await import('./findings.ts');
    const mapped = findingToAlert({
      scan_run_id: 'scan-77',
      target: '/srv/src/orders-api',
      finding: {
        severity: 'high', vulnerability: 'IDOR', route: '/orders/:id',
        http_method: 'GET', file: 'src/routes/orders.ts',
      },
    }, new Date('2026-09-14T10:00:00.000Z'));
    if (!mapped.ok) throw new Error(mapped.errors.join('; '));

    runs = [{ ...run(mapped.alert_id), input: mapped.alert }];
    const snap = await snapshot(DEFAULT_LOCALE);
    const kase = snap.cases.find((c) => c.alert_id === mapped.alert_id);

    expect(kase?.repository).toEqual({
      service: null,
      repository: '/srv/src/orders-api',
      matched_on: 'scan_target',
      matched_value: 'scan-77',
    });
  });

  it('says nothing about an ordinary alert when no table names its machine', async () => {
    runs = [run('A')];
    const snap = await snapshot(DEFAULT_LOCALE);
    // `null` is the honest answer and the common one: the inventory says
    // nothing about this machine, which is not "this machine runs no code".
    expect(snap.cases[0].repository).toBeNull();
  });
});
