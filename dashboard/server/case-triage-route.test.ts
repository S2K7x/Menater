/**
 * `POST /api/cases/:id/triage`, driven through the real handler over the real
 * pipeline — and the queue read back out of `GET /api/snapshot` afterwards.
 *
 * ============================================================================
 * WHY A FIXTURE COULD NOT ANSWER THIS
 *
 * The status is written by one route and read by another, through a cache that
 * an approval already had to learn to invalidate (`snapshot.ts`, `rebuild`).
 * Three things can be separately wrong and all three look right from inside
 * their own module: the write can land in the table and never reach the queue,
 * because the cached snapshot is fifteen seconds old; the read can attach the
 * status to the queue and not to the card, which is the disagreement the one
 * funnel exists to stop; and a read that FAILED can come back as `open`, which
 * is the console telling every analyst that every case is free.
 *
 * So these tests start the real `01-ingestion` on an in-memory journal, call
 * the real handler, and assert on what `GET /api/snapshot` and
 * `GET /api/cases/:id` then carry — never on the sentence the write route
 * printed about itself.
 *
 * ============================================================================
 * WHAT IS DOUBLED, AND WHAT IS NOT
 *
 * Only the triage store's `Queryable`, by an in-memory table with the real
 * `ON CONFLICT` semantics hand-written into it (`upsert` below). The store,
 * the funnel, the cache, the route, the lock and the six workflows are the real
 * ones. `case-triage.test.ts` is what pins the SQL that double stands in for,
 * in both directions against `sql/40-case-triage.sql`.
 * ============================================================================
 */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Engine } from './engine/engine.ts';
import { MemoryRunStore } from './engine/store.ts';
import { buildRegistry } from './engine/transforms/registry.ts';
import { pureHandlers } from './engine/nodes/pure.ts';
import { ioHandlers } from './engine/nodes/io.ts';
import { controlHandlers } from './engine/nodes/control.ts';
import { PIPELINE_WORKFLOWS } from './engine/workflows/pipeline.ts';
import { ROUTING_WORKFLOWS } from './engine/workflows/routing.ts';
import { CaseTriageStore, TRIAGE_SELF_DECLARED, TRIAGE_STATUSES } from './case-triage.ts';
import type { Queryable } from './audit-chain.ts';
import type { AlertCase } from '../src/lib/types.ts';

/** Never the developer's own `config.json`: `CONFIG_PATH` is resolved at load. */
const SCRATCH = mkdtempSync(join(tmpdir(), 'menater-triage-route-test-'));
process.env.MENATER_CONFIG = join(SCRATCH, 'config.json');

const NOW = new Date('2026-12-28T03:00:00.000Z');

/* ==========================================================================
 * THE TRIAGE TABLE, IN MEMORY
 * ========================================================================== */

interface Table extends Queryable {
  rows: Map<string, { status: string; changed_at: Date; changed_by: string }>;
  reads: number;
  writes: number;
  failWith: Error | null;
}

/**
 * `soc_case_triage` as one `Map`, answering the two statements the store sends.
 *
 * `changed_at` comes back as a `Date`, like `pg` does for `timestamptz` when
 * the query registers no parser — the store's conversion is what turns it into
 * the ISO string a snapshot may carry.
 */
function table(): Table {
  const t: Table = {
    rows: new Map(),
    reads: 0,
    writes: 0,
    failWith: null,
    async query(sql: string, params: unknown[]) {
      if (t.failWith) throw t.failWith;
      if (sql.startsWith('SELECT')) {
        t.reads++;
        const ids = (params[0] as string[]) ?? [];
        return {
          rows: ids
            .filter((id) => t.rows.has(id))
            .map((id) => ({ alert_id: id, ...t.rows.get(id)! })),
        };
      }
      t.writes++;
      const [alertId, status, changedBy] = params as [string, string, string];
      // The `ON CONFLICT … DO UPDATE` the real statement performs: the status
      // and the provenance are replaced, and `changed_at` moves on the UPDATE
      // too — which is the half a column default would not do.
      t.rows.set(alertId, { status, changed_at: NOW, changed_by: changedBy });
      return { rows: [{ alert_id: alertId, ...t.rows.get(alertId)! }] };
    },
  };
  return t;
}

/* ==========================================================================
 * THE PIPELINE
 * ========================================================================== */

/** The whole pipeline on an in-memory store; only the outside is stubbed. */
function assemble() {
  const store = new MemoryRunStore();
  const vars = new Map<string, unknown>([
    ['pipeline.shadowMode', true],
    ['approval.timeoutMinutes', 30],
    ['isolation.ttlMinutes', 60],
    ['shadow.exitThreshold', 50],
    ['notify.minSeverity', 'off'],
    ['endpoint.isolation', ''],
    ['endpoint.ticket', ''],
    ['errors.windowMinutes', 60],
    ['errors.systemicThreshold', 5],
    ['errors.suppressMinutes', 30],
    ['llm.model', 'test/model'],
  ]);

  const deps = {
    transforms: buildRegistry({
      now: () => NOW,
      resumeUrl: (runId: string) => `https://console.test/?run=${runId}`,
    }),
    vars: () => vars,
    now: () => NOW,
    secret: () => undefined,
    newToken: () => 'approval-token',
    fetch: (async () => new Response('{"ok":true}', {
      status: 200, headers: { 'content-type': 'application/json' },
    })) as unknown as typeof globalThis.fetch,
    query: async (sql: string) => {
      if (sql.includes('soc_ingested_alerts')) return [{ is_duplicate: false }];
      if (sql.includes('soc_tuning_rule')) return [];
      if (sql.includes('INSERT INTO soc_audit_log')) {
        return [{
          id: '4242', alert_id: 'x', prev_hash: 'aaaa',
          integrity_hash: 'bbbb', event_time: NOW.toISOString(),
        }] as never[];
      }
      return [];
    },
    runSubflow: async (workflowId: string, input: unknown, alertId: string | null) => {
      const sub = await engine.start(workflowId, input, alertId);
      return { run_id: sub.id, status: sub.status };
    },
  };

  const engine: Engine = new Engine({
    store,
    handlers: { ...pureHandlers(deps), ...ioHandlers(deps), ...controlHandlers(deps) },
    now: () => NOW,
  });
  for (const wf of [...PIPELINE_WORKFLOWS, ...ROUTING_WORKFLOWS]) engine.register(wf);
  return { engine, store };
}

/** Rebuilt per test, so one test's runs never reach another's queue. */
let live = assemble();
let triage = table();
/** `null` is the state of a console with no database: there is nowhere to write. */
let triageStore: CaseTriageStore | null = new CaseTriageStore(triage);

vi.mock('./runtime.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./runtime.ts')>();
  return {
    ...actual,
    getEngine: () => live.engine,
    getEngineStore: () => live.store,
    getRuleStore: () => null,
    getCaseTriageStore: () => triageStore,
  };
});

const { handleRequest } = await import('./app.ts');
const { invalidate } = await import('./snapshot.ts');

afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

const ALERT = {
  alert_id: 'TRI-1',
  rule_name: 'Multiple failed SSH logins followed by successful auth',
  severity: 'high',
  timestamp: NOW.toISOString(),
  raw_log: 'sshd[1234]: Accepted password for root from 185.220.101.5',
  source_ip: '185.220.101.5',
  host: 'web-01',
  source: 'generic',
};

async function call(method: string, path: string, body?: unknown) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  const captured = { status: 0, body: '' };
  const req: any = {
    method,
    url: path,
    headers: { 'accept-encoding': 'identity', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (payload !== '') yield Buffer.from(payload, 'utf8');
    },
  };
  const res: any = {
    req,
    headersSent: false,
    writeHead(status: number) { captured.status = status; res.headersSent = true; },
    end(chunk: any) { if (chunk) captured.body = chunk.toString(); },
    setHeader() {},
  };
  await handleRequest(req, res);
  return { status: captured.status, json: captured.body ? JSON.parse(captured.body) : null };
}

/** The queue as a browser polling the console would receive it. */
async function queue(): Promise<AlertCase[]> {
  const r = await call('GET', '/api/snapshot?force=1');
  expect(r.status).toBe(200);
  return r.json.cases as AlertCase[];
}

beforeEach(async () => {
  live = assemble();
  triage = table();
  triageStore = new CaseTriageStore(triage);
  invalidate();
  await live.engine.start('01-ingestion', ALERT, ALERT.alert_id);
});

describe('the triage status, written and read back through the real console', () => {
  it('starts every case open, with nothing claiming it', async () => {
    const cases = await queue();
    const one = cases.find((c) => c.alert_id === 'TRI-1');

    expect(one).toBeDefined();
    // READ, and holding no claim — which is an answer, not an absence. The
    // table was asked, which is what separates this from `triage: null`.
    expect(triage.reads).toBeGreaterThan(0);
    expect(one!.triage).toEqual({ status: 'open', changed_at: null, changed_by: null });
  });

  it('carries the claim onto the queue AND onto the card, from one read', async () => {
    const wrote = await call('POST', '/api/cases/TRI-1/triage', { status: 'in_progress' });
    expect(wrote.status).toBe(200);
    expect(wrote.json.triage.status).toBe('in_progress');

    // NOT the route's own sentence: the queue, rebuilt.
    const one = (await queue()).find((c) => c.alert_id === 'TRI-1');
    expect(one!.triage).toEqual({
      status: 'in_progress',
      changed_at: NOW.toISOString(),
      changed_by: TRIAGE_SELF_DECLARED,
    });

    // AND THE CARD AGREES. Two readers of one funnel; a second resolution here
    // is how the two screens start saying different things about one case.
    const card = await call('GET', '/api/cases/TRI-1');
    expect(card.status).toBe(200);
    expect((card.json as AlertCase).triage).toEqual(one!.triage);
  });

  it('shows the claim on the NEXT poll, with no force and no waiting', async () => {
    // The cache is fifteen seconds and this test takes none of them, so without
    // `invalidate()` in the write route the queue would answer the pre-write
    // state to every open tab — the failure an approval already paid for.
    await call('GET', '/api/snapshot');
    await call('POST', '/api/cases/TRI-1/triage', { status: 'closed' });

    const r = await call('GET', '/api/snapshot');
    const one = (r.json.cases as AlertCase[]).find((c) => c.alert_id === 'TRI-1');
    expect(one!.triage!.status).toBe('closed');
  });

  it('hands a case back as `open` WITH the moment it happened', async () => {
    await call('POST', '/api/cases/TRI-1/triage', { status: 'in_progress' });
    const back = await call('POST', '/api/cases/TRI-1/triage', { status: 'open' });

    expect(back.status).toBe(200);
    // `open` with a `changed_at` is a case somebody took and gave back; `open`
    // with none was never taken. Deleting the row would lose that difference,
    // which is why the schema grants no DELETE.
    expect(back.json.triage).toEqual({
      status: 'open',
      changed_at: NOW.toISOString(),
      changed_by: TRIAGE_SELF_DECLARED,
    });
    expect(triage.writes).toBe(2);
  });

  it('mints the provenance itself, and ignores one the caller sent', async () => {
    const r = await call('POST', '/api/cases/TRI-1/triage', {
      status: 'in_progress',
      // A caller naming themselves. D13: nothing authenticated this, so it is
      // not an identity — and a transport able to author one writes an
      // authentication that never happened into a governance record.
      changed_by: 'alice',
      by: 'alice',
      approver: { slack_username: 'alice', signature_verified: true },
    });

    expect(r.status).toBe(200);
    expect(r.json.triage.changed_by).toBe(TRIAGE_SELF_DECLARED);
    expect(triage.rows.get('TRI-1')!.changed_by).toBe(TRIAGE_SELF_DECLARED);
    expect(JSON.stringify(r.json)).not.toContain('alice');
  });
});

describe('the triage route refuses before it writes', () => {
  it('names the three statuses, and touches the database for none of them', async () => {
    for (const bad of [{ status: 'done' }, { status: 'OPEN' }, { status: 1 }, {}]) {
      const r = await call('POST', '/api/cases/TRI-1/triage', bad);
      expect(r.status).toBe(400);
      for (const s of TRIAGE_STATUSES) expect(r.json.error).toContain(s);
      // A refusal that does not say nothing was written leaves the caller
      // unable to tell a rejected status from a stored one.
      expect(r.json.error).toMatch(/Nothing was written/);
    }
    expect(triage.writes).toBe(0);
  });

  it('refuses a case the console cannot see, and writes no row for it', async () => {
    const r = await call('POST', '/api/cases/NOT-A-CASE/triage', { status: 'closed' });

    expect(r.status).toBe(404);
    // It names the WINDOW, because a case can be real and still invisible here
    // — and it says the status was not written, which "not found" does not.
    expect(r.json.error).toMatch(/current window/);
    expect(r.json.error).toMatch(/no triage status was written/);
    // `B-03`: the `alert_id` is the caller's and nothing constrains it at the
    // door, so a route that wrote a row for any string would let anyone past
    // the lock fill a table that grants no DELETE.
    expect(triage.writes).toBe(0);
    expect(triage.rows.size).toBe(0);
  });

  it('says where to configure a database when there is none to write to', async () => {
    triageStore = null;
    const r = await call('POST', '/api/cases/TRI-1/triage', { status: 'in_progress' });

    expect(r.status).toBe(503);
    expect(r.json.error).toMatch(/Settings → Database/);
  });

  it('reports a refused write as a refused write, with the cause', async () => {
    triage.failWith = Object.assign(
      new Error('relation "soc_case_triage" does not exist'), { code: '42P01' },
    );
    const r = await call('POST', '/api/cases/TRI-1/triage', { status: 'closed' });

    // 503 and not 200: a status that did not land is indistinguishable from an
    // unclaimed case, so the caller has to be told.
    expect(r.status).toBe(503);
    expect(r.json.error).toContain('soc_case_triage');
    expect(r.json.error).toMatch(/was not written/);
  });
});

describe('a triage table the console cannot read', () => {
  it('leaves every case unknown and says so on the Health tab', async () => {
    triage.failWith = Object.assign(
      new Error('relation "soc_case_triage" does not exist'), { code: '42P01' },
    );

    const r = await call('GET', '/api/snapshot?force=1');
    expect(r.status).toBe(200);

    // THE QUEUE IS STILL THERE. An unreadable triage table must not empty the
    // console: the cases are what an analyst is looking at.
    const cases = r.json.cases as AlertCase[];
    expect(cases.length).toBeGreaterThan(0);
    // AND NOT ONE OF THEM CLAIMS TO BE UNCLAIMED.
    expect(cases.every((c) => c.triage === null)).toBe(true);

    // The mode is still live — the runs were read — so this is not the "no
    // database" sentence standing in for it.
    expect(r.json.health.mode).toBe('live');
    const findings = r.json.health.blocking_findings as string[];
    expect(findings.some((f) => f.includes('sql/40-case-triage.sql'))).toBe(true);
    expect(findings.some((f) => f.includes('relation "soc_case_triage" does not exist'))).toBe(true);
  });

  it('raises nothing on a console that reads the table fine', async () => {
    const r = await call('GET', '/api/snapshot?force=1');
    const findings = r.json.health.blocking_findings as string[];

    // The other half of the claim above: a finding that is always there is a
    // permanent alarm, which is the one thing worse than no alarm.
    expect(findings.some((f) => f.includes('triage'))).toBe(false);
  });
});

describe('the triage route is behind the lock like every other write', () => {
  /**
   * `auth.ts`'s three rules, RE-DERIVED FROM ITS OWN SOURCE.
   *
   * Calling `requiresAuth` would be the obvious instrument and it is the wrong
   * one: its first line is `if (!getConfig().auth.enabled) return false`, and
   * this suite's configuration sets no console password — so in here that
   * function answers *exempt* for every path in the product, and the claim
   * below would pass over any route whatsoever (2026-12-27, learning 1).
   */
  const authSource = readFileSync(join(import.meta.dirname, 'auth.ts'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1 ');

  const literalRegex = (name: string): RegExp => {
    const m = new RegExp(`const ${name} = (/.*/)[a-z]*;`).exec(authSource);
    expect(m, `${name} is no longer a literal regular expression`).not.toBeNull();
    return new RegExp(m![1]!.slice(1, -1));
  };

  it('is gated by every one of the three rules that decide the lock', () => {
    const block = /const PUBLIC_ROUTES = new Set\(\[([\s\S]*?)\]\)/.exec(authSource);
    expect(block).not.toBeNull();
    const publicRoutes = [...block![1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
    // THE FLOOR: a parse that read an empty set agrees with every `auth.ts`.
    expect(publicRoutes.length).toBeGreaterThanOrEqual(5);

    const path = '/api/cases/TRI-1/triage';
    expect(literalRegex('API_NAMESPACE').test(path)).toBe(true);
    expect(literalRegex('INGEST_PATH').test(path)).toBe(false);
    // An exact-match set, so the only way this route becomes public is somebody
    // writing it in — and `threat-model.test.ts` subtracts that set against
    // § 3 of the threat model in both directions, so a sixth entry reddens the
    // suite until the document says what guards it.
    expect(publicRoutes).not.toContain(path);
    expect(publicRoutes.some((r) => r.includes('triage'))).toBe(false);
  });
});
