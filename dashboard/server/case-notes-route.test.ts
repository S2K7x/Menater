/**
 * `GET` and `POST /api/cases/:id/notes`, driven through the real handler over
 * the real pipeline.
 *
 * ============================================================================
 * WHY A FIXTURE COULD NOT ANSWER THIS
 *
 * Three things can be separately wrong and every one of them looks right from
 * inside its own module.
 *
 * The PATH can be read by the wrong block: the card's route is a prefix match
 * on `/api/cases/`, so `/api/cases/X/notes` reaching it is a 404 about a case
 * whose identifier nobody sent. Only the real `app.ts`, with the real order of
 * the real route groups, can say which block answers.
 *
 * A FAILED READ can come back as `[]`, which on a war-room card is the positive
 * claim *nobody has worked on this case* — and the analyst who believes it
 * starts the investigation again from scratch. The store throws; this file is
 * where the route's half of that is measured, on the sentence a browser gets.
 *
 * And a REFUSAL can look like a write: a note dropped for being blank, too
 * long, or one over the ceiling must leave the table untouched and say so.
 *
 * ============================================================================
 * WHAT IS DOUBLED, AND WHAT IS NOT
 *
 * Only the note store's `Queryable`, by an in-memory table with the real
 * conditional-insert semantics hand-written into it. The store, the route, the
 * lock, the snapshot and the six workflows are the real ones.
 * `case-notes.test.ts` is what pins the SQL that double stands in for, in both
 * directions against `sql/41-case-notes.sql`.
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
import {
  CaseNoteStore, NOTES_PER_CASE_CAP, NOTE_MAX_CHARS, NOTE_SELF_DECLARED,
} from './case-notes.ts';
import type { Queryable } from './audit-chain.ts';
import type { CaseNote } from '../src/lib/types.ts';

/** Never the developer's own `config.json`: `CONFIG_PATH` is resolved at load. */
const SCRATCH = mkdtempSync(join(tmpdir(), 'menater-notes-route-test-'));
process.env.MENATER_CONFIG = join(SCRATCH, 'config.json');

const NOW = new Date('2026-12-28T11:00:00.000Z');

/* ==========================================================================
 * THE NOTE TABLE, IN MEMORY
 * ========================================================================== */

interface Stored { id: number; alert_id: string; body: string; created_at: Date; created_by: string }

interface Table extends Queryable {
  rows: Stored[];
  reads: number;
  writes: number;
  failWith: Error | null;
  /** Every note of a case shares this when it is set, to force the tie-break. */
  sameInstant: boolean;
}

/**
 * `soc_case_note` as one array, answering the three statements the store sends.
 *
 * It behaves like Postgres about the two things the store converts: `id` is
 * handed back as a STRING, as `pg` does for a `bigserial`, and `count(*)` is
 * handed back as a string too. A double that returned numbers would make both
 * conversions green whether they existed or not.
 *
 * The INSERT's `WHERE` is applied here exactly as the statement applies it, so
 * the ceiling is tested against the semantics and not against the constant.
 */
function table(): Table {
  let seq = 0;
  const t: Table = {
    rows: [],
    reads: 0,
    writes: 0,
    failWith: null,
    sameInstant: false,
    async query(sql: string, params: unknown[]) {
      if (t.failWith) throw t.failWith;
      if (sql.startsWith('INSERT')) {
        const [alertId, body, createdBy, cap] = params as [string, string, string, number];
        if (t.rows.filter((r) => r.alert_id === alertId).length >= cap) return { rows: [] };
        t.writes++;
        seq += 1;
        const stored: Stored = {
          id: seq,
          alert_id: alertId,
          body,
          // The same instant for every note when asked, so `created_at` ties
          // and only `id` can order them.
          created_at: t.sameInstant ? NOW : new Date(NOW.getTime() + seq * 1000),
          created_by: createdBy,
        };
        t.rows.push(stored);
        return { rows: [{ ...stored, id: String(stored.id) }] };
      }
      if (sql.includes('count(*)')) {
        const held = t.rows.filter((r) => r.alert_id === params[0]).length;
        // A STRING, like `pg`. `"0"` is not false and `"200"` is not 200.
        return { rows: [{ held: String(held) }] };
      }
      t.reads++;
      const found = t.rows
        .filter((r) => r.alert_id === params[0])
        .sort((a, b) => a.created_at.getTime() - b.created_at.getTime() || a.id - b.id)
        .map((r) => ({ id: String(r.id), body: r.body, created_at: r.created_at, created_by: r.created_by }));
      return { rows: found };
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
let notes = table();
/** `null` is the state of a console with no database: there is nowhere to write. */
let noteStore: CaseNoteStore | null = new CaseNoteStore(notes);

vi.mock('./runtime.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./runtime.ts')>();
  return {
    ...actual,
    getEngine: () => live.engine,
    getEngineStore: () => live.store,
    getRuleStore: () => null,
    getCaseTriageStore: () => null,
    getCaseNoteStore: () => noteStore,
  };
});

const { handleRequest } = await import('./app.ts');
const { invalidate } = await import('./snapshot.ts');

afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

const ALERT = {
  alert_id: 'NOTE-1',
  rule_name: 'Multiple failed SSH logins followed by successful auth',
  severity: 'high',
  timestamp: NOW.toISOString(),
  raw_log: 'sshd[1234]: Accepted password for root from 185.220.101.5',
  source_ip: '185.220.101.5',
  host: 'web-01',
  source: 'generic',
};

async function call(method: string, path: string, body?: unknown) {
  const payload = body === undefined
    ? ''
    : (typeof body === 'string' ? body : JSON.stringify(body));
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

beforeEach(async () => {
  live = assemble();
  notes = table();
  noteStore = new CaseNoteStore(notes);
  invalidate();
  await live.engine.start('01-ingestion', ALERT, ALERT.alert_id);
});

/* ==========================================================================
 * THE ROUTE READS AND WRITES
 * ========================================================================== */

describe('investigation notes, written and read back through the real console', () => {
  it('answers the NOTES route and not the card, for a path the card would also match', async () => {
    const r = await call('GET', '/api/cases/NOTE-1/notes');

    expect(r.status).toBe(200);
    // The card's route is `path.startsWith('/api/cases/')`, so if it were tried
    // first this would be a 404 about a case called `NOTE-1/notes`. The shape
    // of the answer is what says which block ran.
    expect(r.json).toHaveProperty('notes');
    expect(r.json).not.toHaveProperty('rule_name');
    expect(r.json.alert_id).toBe('NOTE-1');
  });

  it('reads an empty list only after the table ANSWERED', async () => {
    const r = await call('GET', '/api/cases/NOTE-1/notes');

    expect(r.json.notes).toEqual([]);
    // `[]` is the claim *nobody has written anything about this case*, and it is
    // only honest once something was asked. This is the counterpart of the
    // failed-read claim below: the same body, from a state that earns it.
    expect(notes.reads).toBe(1);
  });

  it('carries a written note straight back out, with no cache to wait for', async () => {
    const wrote = await call('POST', '/api/cases/NOTE-1/notes', {
      body: 'The source IP is a known Tor exit node; the successful auth is what matters.',
    });
    expect(wrote.status).toBe(200);
    expect(wrote.json.note.body).toMatch(/Tor exit node/);

    // NOT the route's own sentence: the read route, immediately. The snapshot
    // is cached for fifteen seconds and this test takes none of them — which is
    // exactly why notes do not ride it.
    const read = await call('GET', '/api/cases/NOTE-1/notes');
    const got = read.json.notes as CaseNote[];
    expect(got).toHaveLength(1);
    expect(got[0]!.body).toBe(wrote.json.note.body);
    expect(got[0]!.created_at).toBe(wrote.json.note.created_at);
  });

  it('keeps the story in order when two notes share a millisecond', async () => {
    notes.sameInstant = true;
    for (const body of ['first', 'second', 'third']) {
      expect((await call('POST', '/api/cases/NOTE-1/notes', { body })).status).toBe(200);
    }

    const got = (await call('GET', '/api/cases/NOTE-1/notes')).json.notes as CaseNote[];
    // All three tie on `created_at`, so only `id` can order them — and a war
    // room read out of order is a sequence of conclusions that no longer
    // follows from itself.
    expect(got.map((n) => n.created_at)).toEqual([NOW.toISOString(), NOW.toISOString(), NOW.toISOString()]);
    expect(got.map((n) => n.body)).toEqual(['first', 'second', 'third']);
  });

  it('trims what it stores, and stores what it answered', async () => {
    const wrote = await call('POST', '/api/cases/NOTE-1/notes', { body: '  checked the hash  \n' });

    expect(wrote.json.note.body).toBe('checked the hash');
    // The same value in the table, not a display form of it: a trim applied on
    // the way out and not on the way in is two different notes.
    expect(notes.rows[0]!.body).toBe('checked the hash');
  });

  it('mints the provenance itself, and ignores one the caller sent', async () => {
    const r = await call('POST', '/api/cases/NOTE-1/notes', {
      body: 'escalating to the on-call',
      // A caller naming themselves. D13: nothing authenticated this, so it is
      // not an identity — and a transport able to author one writes an
      // authentication that never happened into a record nothing can edit.
      created_by: 'alice',
      by: 'alice',
      author: { name: 'alice', verified: true },
    });

    expect(r.status).toBe(200);
    expect(r.json.note.created_by).toBe(NOTE_SELF_DECLARED);
    expect(notes.rows[0]!.created_by).toBe(NOTE_SELF_DECLARED);
    expect(JSON.stringify(r.json)).not.toContain('alice');
  });

  it('never rewrites a note: a second write is a second row', async () => {
    await call('POST', '/api/cases/NOTE-1/notes', { body: 'first conclusion' });
    await call('POST', '/api/cases/NOTE-1/notes', { body: 'second conclusion' });

    // APPEND-ONLY, seen from the outside. There is no route that edits a note
    // and no store method that could, and the table grants neither.
    expect(notes.rows).toHaveLength(2);
    expect(notes.rows.map((r) => r.body)).toEqual(['first conclusion', 'second conclusion']);
    const got = (await call('GET', '/api/cases/NOTE-1/notes')).json.notes as CaseNote[];
    expect(got.map((n) => n.id)).toEqual(['1', '2']);
  });

  it('keeps one case’s notes out of another case’s card', async () => {
    await call('POST', '/api/cases/NOTE-1/notes', { body: 'about NOTE-1' });
    notes.rows.push({
      id: 99, alert_id: 'OTHER-1', body: 'about OTHER-1', created_at: NOW, created_by: NOTE_SELF_DECLARED,
    });

    const got = (await call('GET', '/api/cases/NOTE-1/notes')).json.notes as CaseNote[];
    expect(got.map((n) => n.body)).toEqual(['about NOTE-1']);
  });
});

/* ==========================================================================
 * THE ROUTE REFUSES BEFORE IT WRITES
 * ========================================================================== */

describe('the notes route refuses before it writes', () => {
  it('refuses a blank note, and writes nothing for any spelling of blank', async () => {
    for (const bad of [{ body: '' }, { body: '   ' }, { body: '\n\t' }, { body: 7 }, { body: null }, {}]) {
      const r = await call('POST', '/api/cases/NOTE-1/notes', bad);
      expect(r.status).toBe(400);
      expect(r.json.error).toMatch(/cannot be empty/);
      // A refusal that does not say nothing was written leaves the writer
      // unable to tell a dropped note from a stored one — and a note they
      // believe is on the card is worse than no note at all.
      expect(r.json.error).toMatch(/Nothing was written/);
    }
    expect(notes.writes).toBe(0);
    expect(notes.rows).toHaveLength(0);
  });

  it('accepts a note AT the cap and refuses one over it, counting CHARACTERS', async () => {
    // Accented, so the byte count is about twice the character count. A cap
    // measured in bytes would refuse this at half the length it promises —
    // which is the trap `NIGHTLY.md`'s own Discord guard records against.
    const atCap = 'é'.repeat(NOTE_MAX_CHARS);
    const over = 'é'.repeat(NOTE_MAX_CHARS + 1);
    expect(Buffer.byteLength(atCap, 'utf8')).toBeGreaterThan(NOTE_MAX_CHARS);

    expect((await call('POST', '/api/cases/NOTE-1/notes', { body: atCap })).status).toBe(200);

    const r = await call('POST', '/api/cases/NOTE-1/notes', { body: over });
    expect(r.status).toBe(400);
    // BOTH NUMBERS. A refusal giving only the limit makes the writer guess how
    // far over they are, on a body they cannot see the length of.
    expect(r.json.error).toContain(String(NOTE_MAX_CHARS + 1));
    expect(r.json.error).toContain(String(NOTE_MAX_CHARS));
    expect(notes.writes).toBe(1);
  });

  it('measures the cap after the trim, not before it', async () => {
    // Otherwise a note at the cap with a trailing newline is refused for a
    // character that was never going to be stored.
    const r = await call('POST', '/api/cases/NOTE-1/notes', {
      body: `  ${'a'.repeat(NOTE_MAX_CHARS)}  `,
    });

    expect(r.status).toBe(200);
    expect(notes.rows[0]!.body).toHaveLength(NOTE_MAX_CHARS);
  });

  it('refuses a request body over the transport cap before it reads a note at all', async () => {
    // `readBody`'s 256 kB cap is in front of the note's own, and the two are
    // about different things: one bounds the REQUEST, the other bounds what a
    // table with no DELETE accumulates. 413, not 400 and not 200.
    const r = await call('POST', '/api/cases/NOTE-1/notes', `{"body":"${'a'.repeat(300_000)}"}`);

    expect(r.status).toBe(413);
    expect(notes.writes).toBe(0);
  });

  it('refuses a case the console cannot see, and writes no row for it', async () => {
    const r = await call('POST', '/api/cases/NOT-A-CASE/notes', { body: 'a note' });

    expect(r.status).toBe(404);
    // `B-03`: the `alert_id` is the caller's and nothing constrains it at the
    // door, so a route that wrote a row for any string would let anyone past
    // the lock fill a table that grants no DELETE. Same bound as the triage
    // write one block over, same stated limit — a case aged out of the window.
    expect(r.json.error).toMatch(/current window/);
    expect(notes.writes).toBe(0);
    expect(notes.rows).toHaveLength(0);
  });

  it('refuses to READ the notes of a case the console cannot see', async () => {
    const r = await call('GET', '/api/cases/NOT-A-CASE/notes');

    // 404, and not `{ notes: [] }` — an empty list for a case that does not
    // exist is the console answering a question it was never able to ask.
    expect(r.status).toBe(404);
    expect(r.json).not.toHaveProperty('notes');
  });

  it('refuses the note over the per-case ceiling, and names the count', async () => {
    for (let i = 0; i < NOTES_PER_CASE_CAP; i++) {
      notes.rows.push({
        id: i + 1, alert_id: 'NOTE-1', body: `note ${i}`,
        created_at: new Date(NOW.getTime() + i), created_by: NOTE_SELF_DECLARED,
      });
    }

    const r = await call('POST', '/api/cases/NOTE-1/notes', { body: 'one too many' });

    // 409: the request was well formed and the console is healthy — the state
    // of this ONE case is what refused it, which is what 409 says and what
    // neither a 400 nor a 503 would.
    expect(r.status).toBe(409);
    expect(r.json.error).toContain(String(NOTES_PER_CASE_CAP));
    expect(r.json.error).toMatch(/Nothing was written/);
    expect(notes.writes).toBe(0);
    expect(notes.rows).toHaveLength(NOTES_PER_CASE_CAP);
  });

  it('still takes a note on a case one under the ceiling', async () => {
    for (let i = 0; i < NOTES_PER_CASE_CAP - 1; i++) {
      notes.rows.push({
        id: i + 1, alert_id: 'NOTE-1', body: `note ${i}`,
        created_at: new Date(NOW.getTime() + i), created_by: NOTE_SELF_DECLARED,
      });
    }

    // THE OTHER DIRECTION. A ceiling that refuses one note early is a ceiling
    // that silently costs the analyst a note, and nothing about it looks wrong.
    expect((await call('POST', '/api/cases/NOTE-1/notes', { body: 'the last one' })).status).toBe(200);
    expect(notes.rows).toHaveLength(NOTES_PER_CASE_CAP);
  });
});

/* ==========================================================================
 * A TABLE THE CONSOLE CANNOT REACH
 * ========================================================================== */

describe('a note table the console cannot read', () => {
  const absent = () => Object.assign(
    new Error('relation "soc_case_note" does not exist'), { code: '42P01' },
  );

  it('reports a failed READ as a failure, and NEVER as a case with no notes', async () => {
    notes.failWith = absent();
    const r = await call('GET', '/api/cases/NOTE-1/notes');

    // THE CLAIM THE WHOLE FEATURE RESTS ON, at the layer a browser sees. `[]`
    // here would tell an analyst that nobody has worked this case, over a table
    // the console never managed to query — and it is the ORDINARY state on an
    // upgrade, because `sql/` runs on a database's first start only.
    expect(r.status).toBe(503);
    expect(r.json).not.toHaveProperty('notes');
    expect(r.json.error).toContain('soc_case_note');
    // It says what the consequence is, not only that something failed: this
    // case MAY have notes that are not shown.
    expect(r.json.error).toMatch(/may have notes that are not shown/);
  });

  it('reports a refused WRITE as a refused write, with the cause', async () => {
    notes.failWith = absent();
    const r = await call('POST', '/api/cases/NOTE-1/notes', { body: 'a note' });

    // 503 and not 200: a note that did not land is indistinguishable from a
    // note nobody wrote, so the writer has to be told.
    expect(r.status).toBe(503);
    expect(r.json.error).toContain('soc_case_note');
    expect(r.json.error).toMatch(/was not written/);
  });

  it('says where to configure a database, and says the two different things', async () => {
    noteStore = null;

    const read = await call('GET', '/api/cases/NOTE-1/notes');
    expect(read.status).toBe(503);
    expect(read.json).not.toHaveProperty('notes');
    // THE READ'S SENTENCE NAMES THE CONFUSION IT IS REFUSING TO CAUSE — the
    // same one `rulesNoDatabase` names one screen over.
    expect(read.json.error).toMatch(/would read as "no notes"/);
    expect(read.json.error).toMatch(/Settings → Database/);

    const wrote = await call('POST', '/api/cases/NOTE-1/notes', { body: 'a note' });
    expect(wrote.status).toBe(503);
    expect(wrote.json.error).toMatch(/nowhere to record an investigation note/);
    expect(wrote.json.error).toMatch(/Settings → Database/);
  });
});

/* ==========================================================================
 * THE LOCK
 * ========================================================================== */

describe('the notes routes are behind the lock like every other case route', () => {
  /**
   * `auth.ts`'s three rules, RE-DERIVED FROM ITS OWN SOURCE.
   *
   * Calling `requiresAuth` would be the obvious instrument and it is the wrong
   * one: its first line is `if (!getConfig().auth.enabled) return false`, and
   * this suite's configuration sets no console password — so in here that
   * function answers *exempt* for every path in the product, and the claim
   * below would pass over any route whatsoever (`docs/traps.md`: a guard that
   * calls the function it is guarding, in the state that disables it).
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

    const path = '/api/cases/NOTE-1/notes';
    expect(literalRegex('API_NAMESPACE').test(path)).toBe(true);
    expect(literalRegex('INGEST_PATH').test(path)).toBe(false);
    // An exact-match set, so the only way this route becomes public is somebody
    // writing it in — and `threat-model.test.ts` subtracts that set against § 3
    // of the threat model in both directions.
    expect(publicRoutes).not.toContain(path);
    expect(publicRoutes.some((r) => r.includes('notes'))).toBe(false);
  });
});
