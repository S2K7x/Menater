/**
 * The triage store, the schema it writes into, and the funnel that reads it.
 *
 * ============================================================================
 * THE ONE DEFECT THIS FILE EXISTS TO MAKE IMPOSSIBLE
 *
 * `open` means "the triage table was read and holds no claim on this case", so
 * it is the console telling an analyst that nobody else is working on it. A
 * read that did not happen must therefore never produce `open` — and the state
 * where the read cannot happen is not exotic: files in `sql/` run on a
 * database's FIRST start only, so every install that upgrades to this version
 * has a full run journal and no `soc_case_triage` at all.
 *
 * Three claims carry that, each at a different layer: the store THROWS rather
 * than answering an empty map, `attachTriage` leaves every case at `null` and
 * hands the cause back, and `blockingFindings` is what puts the cause on a
 * screen. A green answer at any one of the three is a failure that looks like
 * a success, on the column added to stop two people doing the same work.
 *
 * ============================================================================
 * AND THE SCHEMA IS CHECKED AGAINST THE STATEMENTS, NOT AGAINST ITS OWN TEXT
 *
 * A column renamed in `sql/40-case-triage.sql` and not in the store is a 500
 * from Postgres on a request the route accepted — and no unit test touching
 * either file alone can see it. So the sweep below runs the store against a
 * recorder, takes the SQL it ACTUALLY SENT, and subtracts it against the
 * columns the schema declares in both directions: a column the statements name
 * and the table does not, and a column the table declares and no statement
 * reads or writes, are both offences. Same shape as `NODE_CONTRACT`'s
 * projection claim, one layer down.
 * ============================================================================
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  CaseTriageStore, NEVER_CLAIMED, TRIAGE_SELF_DECLARED, TRIAGE_STATUSES, isTriageStatus,
} from './case-triage.ts';
import { attachTriage } from './snapshot.ts';
import { messages, DEFAULT_LOCALE } from './i18n.ts';
import type { AlertCase } from '../src/lib/types.ts';
import type { Queryable } from './audit-chain.ts';

/** The repository root: `dashboard/` is the working directory under vitest. */
const REPO = join(process.cwd(), '..');
const SCHEMA_FILE = 'sql/40-case-triage.sql';

/* ==========================================================================
 * A DOUBLE THAT RECORDS, AND ONE THAT REFUSES
 * ========================================================================== */

interface Recorder extends Queryable {
  calls: Array<{ sql: string; params: unknown[] }>;
}

/**
 * A `Queryable` that answers the rows it was handed and keeps every statement.
 *
 * It answers like Postgres about ONE thing: `timestamptz` arrives as a `Date`
 * when the query registers no type parser, which is what the store's
 * `changed_at` conversion exists for. Handing it an ISO string instead would
 * make that conversion untestable and green either way.
 */
function recorder(rows: Array<Record<string, unknown>> = []): Recorder {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  return {
    calls,
    async query(sql: string, params: unknown[]) {
      calls.push({ sql, params });
      return { rows };
    },
  };
}

/** A `Queryable` that fails the way an absent table fails. */
function refusing(message: string): Queryable {
  return {
    async query() {
      throw Object.assign(new Error(message), { code: '42P01' });
    },
  };
}

const CHANGED = new Date('2026-12-28T02:30:00.000Z');

const row = (over: Record<string, unknown> = {}) => ({
  alert_id: 'ALT-1',
  status: 'in_progress',
  changed_at: CHANGED,
  changed_by: TRIAGE_SELF_DECLARED,
  ...over,
});

/** Only what `attachTriage` reads; the rest of a case is another file's. */
const kase = (alertId: string): AlertCase =>
  ({ alert_id: alertId, triage: null } as unknown as AlertCase);

/* ==========================================================================
 * THE STORE
 * ========================================================================== */

describe('the triage store', () => {
  it('maps a row to the status, the moment and the provenance', async () => {
    const db = recorder([row()]);
    const got = await new CaseTriageStore(db).statusesOf(['ALT-1']);

    expect(got.get('ALT-1')).toEqual({
      status: 'in_progress',
      // THE CONVERSION, not the value it was handed: `pg` gives a `Date` back
      // for `timestamptz`, and a snapshot that carried one would serialise to
      // the same string by luck and break the moment anything compared it.
      changed_at: '2026-12-28T02:30:00.000Z',
      changed_by: TRIAGE_SELF_DECLARED,
    });
  });

  it('asks the database nothing when it is handed no case', async () => {
    const db = recorder([row()]);
    const got = await new CaseTriageStore(db).statusesOf([]);

    // NOT the empty answer the header refuses: nothing was asked, because the
    // caller named no case to attach anything to. A round trip to be told
    // `= ANY('{}')` matches nothing is the one this avoids.
    expect(db.calls).toEqual([]);
    expect(got.size).toBe(0);
  });

  it('reads every case in ONE statement, whatever the size of the window', async () => {
    const db = recorder([row()]);
    const ids = Array.from({ length: 120 }, (_, i) => `ALT-${i}`);
    await new CaseTriageStore(db).statusesOf(ids);

    // The queue rebuilds a hundred cases per refresh. One statement per case
    // is the "Promise.all over the whole window" trap moved into the database.
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0]!.params).toEqual([ids]);
  });

  it('THROWS when the read fails, and never answers an empty map', async () => {
    const store = new CaseTriageStore(refusing('relation "soc_case_triage" does not exist'));

    // THE CLAIM THE WHOLE FEATURE RESTS ON. An empty map is indistinguishable
    // from "no case is claimed", which is what the console would then tell
    // every analyst about every case.
    await expect(store.statusesOf(['ALT-1'])).rejects.toThrow(/soc_case_triage/);
  });

  it('writes the provenance itself, and takes no name from its caller', async () => {
    const db = recorder([row({ status: 'closed' })]);
    const got = await new CaseTriageStore(db).set('ALT-1', 'closed');

    expect(got.status).toBe('closed');
    // D13: this console identifies nobody, so the one honest value is minted
    // here. `set` has no parameter an identity could arrive through — which is
    // the point, and this asserts the value that reaches the database.
    expect(db.calls[0]!.params).toEqual(['ALT-1', 'closed', TRIAGE_SELF_DECLARED]);
    expect(TRIAGE_SELF_DECLARED).toBe('console_self_declared');
  });

  it('upserts, and moves `changed_at` on the UPDATE as well as the INSERT', async () => {
    const db = recorder([row()]);
    await new CaseTriageStore(db).set('ALT-1', 'open');
    const sql = db.calls[0]!.sql;

    // `ON CONFLICT`, not read-then-write: two people pressing a button in the
    // same second is the normal race (`.claude/rules/sql.md`).
    expect(sql).toMatch(/ON CONFLICT \(alert_id\) DO UPDATE/);
    // AND THE TIMESTAMP IS SET EXPLICITLY. A column default does not re-run on
    // an UPDATE, so without this line a case taken, handed back and taken
    // again would report the moment it was FIRST touched — a stale answer to
    // the one question the screen asks of this row.
    expect(sql).toMatch(/changed_at = now\(\)/);
  });

  it('refuses a write that returned no row', async () => {
    // `RETURNING` with nothing behind it means the write did not happen, and
    // answering the status we were ASKED to write would be this product's
    // first trap family inside its own store.
    const store = new CaseTriageStore(recorder([]));
    await expect(store.set('ALT-1', 'open')).rejects.toThrow(/no row/);
  });

  it('judges a status by the catalogue, and refuses everything else', () => {
    for (const s of TRIAGE_STATUSES) expect(isTriageStatus(s)).toBe(true);
    for (const s of ['OPEN', 'in progress', 'done', '', 'null', 'open ']) {
      expect(isTriageStatus(s)).toBe(false);
    }
    // A non-string body field must not reach the database either.
    for (const s of [null, undefined, 1, true, ['open'], { status: 'open' }]) {
      expect(isTriageStatus(s)).toBe(false);
    }
  });
});

/* ==========================================================================
 * THE SCHEMA, AGAINST THE STATEMENTS THE STORE SENDS
 * ========================================================================== */

/** `--` comments stripped, which `.claude/rules/sql.md` requires before any split. */
const sqlBody = (text: string) => text.replace(/--[^\n]*/g, ' ');

/** The column names `CREATE TABLE soc_case_triage` declares. */
function declaredColumns(text: string): string[] {
  const body = sqlBody(text);
  const open = body.indexOf('CREATE TABLE IF NOT EXISTS soc_case_triage');
  expect(open).toBeGreaterThanOrEqual(0);
  const start = body.indexOf('(', open);
  // The table body ends at the `);` that closes it — the CHECK constraint
  // inside carries its own parentheses, so a count is what finds the right one.
  let depth = 0;
  let end = -1;
  for (let i = start; i < body.length; i++) {
    if (body[i] === '(') depth++;
    else if (body[i] === ')') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  expect(end).toBeGreaterThan(start);
  return body
    .slice(start + 1, end)
    .split('\n')
    .map((line) => /^\s*([a-z_][a-z0-9_]*)\s+(?:text|timestamptz|boolean|integer|bigint|uuid|jsonb)\b/
      .exec(line)?.[1])
    .filter((name): name is string => Boolean(name));
}

/**
 * Words in a statement that are not SQL's own.
 *
 * The keyword list errs SAFE: a keyword left out of it is reported as an
 * undeclared column and turns the suite RED, never green over a real drift.
 */
const SQL_WORDS = new Set([
  'select', 'from', 'where', 'any', 'insert', 'into', 'values', 'on', 'conflict',
  'do', 'update', 'set', 'excluded', 'now', 'returning', 'and', 'or', 'not',
  'null', 'as', 'soc_case_triage',
]);

function columnsNamedBy(statements: string[]): string[] {
  const out = new Set<string>();
  for (const sql of statements) {
    for (const word of sql.toLowerCase().match(/[a-z_][a-z0-9_]*/g) ?? []) {
      if (!SQL_WORDS.has(word)) out.add(word);
    }
  }
  return [...out].sort();
}

describe('the triage schema and the triage store name the same columns', () => {
  const schema = readFileSync(join(REPO, SCHEMA_FILE), 'utf8');
  const declared = declaredColumns(schema);

  it('declares the four columns, and the parse read a real table', () => {
    // THE FLOOR. A parse that reads nothing agrees with every schema, which is
    // what would make the subtraction below pass over an empty list.
    expect(declared).toEqual(['alert_id', 'status', 'changed_at', 'changed_by']);
  });

  it('names no column the table does not declare, and declares none it never names', async () => {
    const db = recorder([row()]);
    const store = new CaseTriageStore(db);
    await store.statusesOf(['ALT-1']);
    await store.set('ALT-1', 'open');
    expect(db.calls).toHaveLength(2);

    const named = columnsNamedBy(db.calls.map((c) => c.sql));

    // BOTH DIRECTIONS. Forward: a statement naming a column the table has not
    // got is a 500 on a request the route accepted. Backward: a column nothing
    // reads or writes is either dead or a field somebody forgot to wire, and
    // this table is small enough that there is no third answer.
    expect(named.filter((c) => !declared.includes(c))).toEqual([]);
    expect(declared.filter((c) => !named.includes(c))).toEqual([]);
  });

  it('constrains the status to exactly the three the code knows', () => {
    const check = /CHECK \(status IN \(([^)]*)\)\)/.exec(sqlBody(schema));
    expect(check).not.toBeNull();
    const allowed = [...check![1]!.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]!);

    // Both directions again: a fourth status accepted by the route and refused
    // by the database is a 500, and one the database allows and the route
    // refuses is a value no console can ever write.
    expect(allowed.sort()).toEqual([...TRIAGE_STATUSES].sort());
  });

  it('grants the application role what it uses, and revokes what would erase a claim', () => {
    const body = sqlBody(schema);
    expect(body).toMatch(/REVOKE ALL ON soc_case_triage FROM PUBLIC/);
    expect(body).toMatch(/GRANT SELECT, INSERT, UPDATE ON soc_case_triage TO n8n_soc/);
    // NO DELETE, and that is the decision: `open` is a value, so handing a case
    // back is an UPDATE. A deletion would un-claim a case leaving no record it
    // had ever been claimed — and `soc_ingested_alerts` is revoked for the
    // mirror of this reason one file over.
    expect(body).toMatch(/REVOKE DELETE, TRUNCATE ON soc_case_triage FROM n8n_soc/);
    expect(body).not.toMatch(/GRANT[^;]*DELETE[^;]*soc_case_triage/);
  });
});

/* ==========================================================================
 * THE FUNNEL
 * ========================================================================== */

describe('attaching the triage status to a window of cases', () => {
  it('gives a case with a row its row, and a case with none the open answer', async () => {
    const cases = [kase('ALT-1'), kase('ALT-2')];
    const failure = await attachTriage(cases, new CaseTriageStore(recorder([row()])));

    expect(failure).toBeNull();
    expect(cases[0]!.triage).toEqual({
      status: 'in_progress',
      changed_at: '2026-12-28T02:30:00.000Z',
      changed_by: TRIAGE_SELF_DECLARED,
    });
    // THE ABSENCE OF A ROW IS AN ANSWER: the table was read and holds no claim
    // on this case, so it is open because it was never taken — and
    // `changed_at: null` is what tells that apart from one handed back.
    expect(cases[1]!.triage).toEqual(NEVER_CLAIMED);
    expect(cases[1]!.triage!.changed_at).toBeNull();
  });

  it('leaves EVERY case unknown when the read fails, and never open', async () => {
    const cases = [kase('ALT-1'), kase('ALT-2'), kase('ALT-3')];
    const failure = await attachTriage(
      cases, new CaseTriageStore(refusing('relation "soc_case_triage" does not exist')),
    );

    // The cause travels back, so the health block can say it.
    expect(failure).toMatch(/soc_case_triage/);
    // AND NOT ONE CASE SAYS `open`. This is the assertion that would have gone
    // green on a `catch` returning an empty map, which is why it is written as
    // a subtraction over the whole window rather than on one case.
    expect(cases.map((c) => c.triage)).toEqual([null, null, null]);
    expect(cases.some((c) => c.triage?.status === 'open')).toBe(false);
  });

  it('names a cause even when pg hands back an EMPTY message', async () => {
    const empty: Queryable = {
      async query() {
        // What `pg` really throws when a host resolves to several addresses
        // and every one of them refuses: an aggregate whose `.message` is ''.
        throw Object.assign(new Error(''), {
          errors: [{ code: 'ECONNREFUSED' }, { code: 'ECONNREFUSED' }],
        });
      },
    };
    const failure = await attachTriage([kase('ALT-1')], new CaseTriageStore(empty));

    // A finding that reads "… — " is a finding nobody can act on.
    expect(failure).not.toBe('');
    expect(failure).toMatch(/refused the connection/);
  });

  it('touches nothing when there is no store, because nothing was read', async () => {
    const cases = [kase('ALT-1')];
    expect(await attachTriage(cases, null)).toBeNull();
    expect(cases[0]!.triage).toBeNull();
  });

  it('leaves the sample set with no status at all, because nothing was read', async () => {
    const { demoCases } = await import('./demo.ts');
    const cases = demoCases(DEFAULT_LOCALE);

    // THE SAMPLE SET EXISTS BECAUSE NO DATABASE ANSWERED, so no triage table
    // answered either — and `open` is an answer. Writing one here would be the
    // one invention this field cannot survive, since what it reports is whether
    // a PERSON has acted; every other invented field on these cases is
    // something the PIPELINE did.
    expect(cases.length).toBeGreaterThanOrEqual(3);
    expect(cases.map((c) => c.triage)).toEqual(cases.map(() => null));
  });

  it('puts the cause, and where to fix it, in the sentence the Health tab shows', () => {
    const sentence = messages(DEFAULT_LOCALE).health
      .findingTriageUnreadable('relation "soc_case_triage" does not exist');

    expect(sentence).toContain('relation "soc_case_triage" does not exist');
    // The likeliest cause BY FAR is an install that upgraded: `sql/` runs on a
    // database's first start only, so the finding names the file to apply.
    expect(sentence).toContain(SCHEMA_FILE);
    expect(sentence).toMatch(/already working on it/);
  });
});
