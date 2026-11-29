/**
 * What the rule store asks the database to do when somebody writes a rule.
 *
 * ============================================================================
 * WHY THIS FILE EXISTS
 *
 * `soc_tuning_rule_history` is this product's record of who silenced what.
 * `sql/30-tuning.sql`'s own header calls it *"not optional"* and says why with
 * more force than it says it about the audit log: *"an audit row records what
 * the pipeline decided, this records what a person decided it should stop
 * deciding"*. `ROADMAP` R2 states the guarantee in one line — *"a rule can be
 * deleted; the record that it existed cannot"* — and `rules-store.ts`'s header
 * states the mechanism: every write appends to that table IN THE SAME
 * TRANSACTION, because *"a history written outside the transaction is a
 * history that disagrees with the table the first time something fails
 * halfway"*.
 *
 * **Nothing tested any of it.** Measured before this file was written: a
 * search for `soc_tuning_rule_history` across the console's 139 test files
 * returned ONE line, and it was a comment in `dead-exports.test.ts`. The three
 * write paths — `create`, `update`, `remove` — were driven by no test at all;
 * the route tests above them stop at `normalizeRuleInput`'s refusals, and
 * `rules-match.test.ts` is about evaluation, not persistence.
 *
 * So the guarantee lived in three headers, a `GRANT`, and nobody's assertion.
 * A regression in it is invisible by construction: the rule write still
 * succeeds, the console still shows the rule, and the only thing missing is
 * the line that says who wrote it — found months later by the one person
 * looking for it, which is the single reader this table has.
 *
 * ============================================================================
 * WHY A POOL DOUBLE IS THE RIGHT INSTRUMENT, AND WHAT IT IS NOT FOR
 *
 * Atomicity is PostgreSQL's property, not ours, and re-testing it against a
 * real server would be testing the wrong thing. What is OURS is the wire: that
 * both writes travel on ONE pooled client, bracketed by `BEGIN` and `COMMIT`,
 * that a failure sends `ROLLBACK` before the second write can stand alone, and
 * that the client goes back to the pool either way. A real database cannot
 * show the first of those — with a pool in front of it, nothing in the SQL
 * says which connection ran what — and a double can, faithfully, because the
 * wire is exactly what it stands in for. Same argument as
 * `pg-projection.test.ts`, which counts what crossed the pool rather than
 * timing it.
 *
 * It is also why these claims are about STATEMENT VERBS and parameters rather
 * than SQL text: a reformatting of a query must not turn this file red, and
 * the facts asserted survive any rewording that keeps the shape.
 * ============================================================================
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { RuleStore } from './rules-store.ts';
import type { Pool } from 'pg';

/** `dashboard/`, two levels up from this file. */
const ROOT = resolve(import.meta.dirname, '..');

/** A rule as the database hands it back: defaults filled in, timestamps set. */
const STORED = {
  id: 'r-1',
  name: 'Nightly backup agent',
  enabled: true,
  priority: 50,
  conditions: [{ field: 'rule_name', op: 'contains' as const, values: ['backup'] }],
  action: 'allow',
  severity: null,
  owner: 'soc-team',
  reason: 'Known maintenance window',
  expires_at: null,
  created_at: '2026-11-29T01:00:00.000Z',
  updated_at: '2026-11-29T01:00:00.000Z',
  // Neither of these can come from the caller: they are what proves a snapshot
  // was taken from the database's answer and not from the patch somebody sent.
  match_count: '7',
  last_matched_at: '2026-11-28T09:00:00.000Z',
};

/**
 * What `create` is given. The store mints the id itself.
 *
 * The two timestamps are deliberately NOT the ones `STORED` carries. The route
 * composes them (`{ ...shaped, created_at: now, updated_at: now }`) and the
 * INSERT does not pass them on — the column defaults to `now()` on the server —
 * so the caller's clock and the row's are two different facts, and that is what
 * makes "the snapshot is the row, not the argument" observable at all.
 */
const INPUT = {
  name: STORED.name,
  enabled: true,
  priority: 50,
  conditions: STORED.conditions,
  action: 'allow' as const,
  severity: null,
  owner: 'soc-team',
  reason: 'Known maintenance window',
  expires_at: null,
  created_at: '2000-01-01T00:00:00.000Z',
  updated_at: '2000-01-01T00:00:00.000Z',
};

interface Issued {
  /** `BEGIN`, `COMMIT`, `INSERT soc_tuning_rule_history`, … */
  verb: string;
  params: unknown[];
  /** True when the statement went to the pool instead of a checked-out client. */
  onPool: boolean;
}

/** The statement, reduced to the fact these claims are about. */
function verbOf(sql: string): string {
  const s = sql.replace(/\s+/g, ' ').trim();
  for (const re of [
    /^(BEGIN|COMMIT|ROLLBACK)/i,
    /^(INSERT INTO) (soc_tuning_rule_history|soc_tuning_rule)\b/i,
    /^(UPDATE|DELETE FROM|SELECT \* FROM) (soc_tuning_rule_history|soc_tuning_rule)\b/i,
  ]) {
    const m = re.exec(s);
    if (m) return m.slice(1).join(' ').toUpperCase().replace('INSERT INTO ', 'INSERT ');
  }
  // `noteMatch`'s statement, and anything a future write adds: named rather
  // than dropped, so an unrecognised statement cannot pass for none.
  return s.slice(0, 40).toUpperCase();
}

/**
 * A pool that records what was asked, on which connection, and can be told to
 * refuse one statement.
 */
function recordingPool(fail?: { on: RegExp; code?: string }) {
  const issued: Issued[] = [];
  const state = { connects: 0, releases: 0, rows: [STORED] as unknown[] };

  const answer = (sql: string, params: unknown[]) => {
    const verb = verbOf(sql);
    if (verb === 'SELECT * FROM SOC_TUNING_RULE') return { rows: state.rows, rowCount: state.rows.length };
    if (verb === 'INSERT SOC_TUNING_RULE' || verb === 'UPDATE SOC_TUNING_RULE') {
      // `RETURNING *` answers the row that was written, so the id it carries is
      // the one the statement was given — `create` mints its own. A double that
      // answered a fixed id instead would make the claim below vacuous.
      return { rows: [{ ...STORED, id: params[0] }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };

  const run = (onPool: boolean) => async (sql: string, params: unknown[] = []) => {
    issued.push({ verb: verbOf(sql), params, onPool });
    if (fail && fail.on.test(sql)) {
      throw Object.assign(new Error('relation refused the write'), { code: fail.code ?? '23514' });
    }
    return answer(sql, params);
  };

  const client = { query: run(false), release: () => { state.releases += 1; } };
  const pool = {
    query: run(true),
    connect: async () => { state.connects += 1; return client; },
  };

  return {
    store: new RuleStore(pool as unknown as Pool),
    issued,
    state,
    verbs: () => issued.map((i) => i.verb),
    /** The parameters of the one history INSERT, or `undefined` if none went. */
    historyParams: () => issued.find((i) => i.verb === 'INSERT SOC_TUNING_RULE_HISTORY')?.params,
    /** Nothing is there: what `update` and `remove` see for an unknown id. */
    empty: () => { state.rows = []; },
  };
}

/* ==========================================================================
 * THE HISTORY TRAVELS WITH THE RULE WRITE
 * ========================================================================== */

describe('a rule write and its history are one transaction', () => {
  it('create: BEGIN, the rule, the history, COMMIT — on one client', async () => {
    const p = recordingPool();
    const created = await p.store.create(INPUT, 'alice');

    expect(p.verbs()).toEqual([
      'BEGIN', 'INSERT SOC_TUNING_RULE', 'INSERT SOC_TUNING_RULE_HISTORY', 'COMMIT',
    ]);
    // One connection, and nothing on the pool: a statement that went to the
    // pool instead of the checked-out client is outside the transaction, which
    // is the exact defect the store's header is about.
    expect(p.state.connects).toBe(1);
    expect(p.issued.filter((i) => i.onPool)).toEqual([]);
    expect(created.id).toBe(p.historyParams()![0]);
  });

  it("create: the snapshot is the DATABASE's row, not what the caller sent", async () => {
    // `match_count` and `last_matched_at` cannot come from the caller — `INPUT`
    // has neither — and its two timestamps are the caller's clock, which the
    // INSERT discards. A store that stringified its own argument instead of the
    // `RETURNING` row would write a history that had none of the three. The
    // whole point of a snapshot is that it is what the table held.
    const p = recordingPool();
    await p.store.create(INPUT, 'alice');
    const [, snapshot, by] = p.historyParams()!;

    expect(JSON.parse(String(snapshot))).toMatchObject({
      match_count: '7',
      last_matched_at: '2026-11-28T09:00:00.000Z',
      created_at: '2026-11-29T01:00:00.000Z',
    });
    expect(by).toBe('alice');
  });

  it('update: the history says `updated` and carries the row AFTER the change', async () => {
    const p = recordingPool();
    await p.store.update('r-1', { enabled: false }, 'bob');

    expect(p.verbs()).toEqual([
      'BEGIN', 'SELECT * FROM SOC_TUNING_RULE', 'UPDATE SOC_TUNING_RULE',
      'INSERT SOC_TUNING_RULE_HISTORY', 'COMMIT',
    ]);
    const [ruleId, snapshot, by] = p.historyParams()!;
    expect([ruleId, by]).toEqual(['r-1', 'bob']);
    expect(JSON.parse(String(snapshot))).toMatchObject({ id: 'r-1', match_count: '7' });
  });

  it('remove: the snapshot goes in BEFORE the delete', async () => {
    // The store's own comment: "removing a rule must not remove the record
    // that it once existed, nor what it said". Order is the claim — the row is
    // gone after the DELETE, so a history written after it would have nothing
    // left to copy.
    const p = recordingPool();
    await expect(p.store.remove('r-1', 'carol')).resolves.toBe(true);

    expect(p.verbs()).toEqual([
      'BEGIN', 'SELECT * FROM SOC_TUNING_RULE', 'INSERT SOC_TUNING_RULE_HISTORY',
      'DELETE FROM SOC_TUNING_RULE', 'COMMIT',
    ]);
    const [, snapshot, by] = p.historyParams()!;
    expect(JSON.parse(String(snapshot))).toMatchObject({ id: 'r-1', name: STORED.name });
    expect(by).toBe('carol');
  });
});

/* ==========================================================================
 * A HISTORY THAT COULD NOT BE WRITTEN TAKES THE RULE WRITE WITH IT
 * ========================================================================== */

describe('a history that cannot be written refuses the whole change', () => {
  const failHistory = { on: /INSERT INTO soc_tuning_rule_history/i };

  it('create: the rule write is rolled back, and the failure is raised', async () => {
    const p = recordingPool(failHistory);
    await expect(p.store.create(INPUT, 'alice')).rejects.toThrow(/refused the write/);

    expect(p.verbs()).toContain('ROLLBACK');
    expect(p.verbs()).not.toContain('COMMIT');
  });

  it('update: rolled back, so the rule keeps the state its history describes', async () => {
    const p = recordingPool(failHistory);
    await expect(p.store.update('r-1', { enabled: false }, 'bob')).rejects.toThrow();

    expect(p.verbs()).toContain('ROLLBACK');
    expect(p.verbs()).not.toContain('COMMIT');
  });

  it('remove: the rule is NOT deleted when its snapshot could not be kept', async () => {
    // The sharpest of the three. A deletion that goes through without its
    // snapshot destroys the only record that the rule existed — and this
    // product's answer to "who silenced this alert class?" with it.
    const p = recordingPool(failHistory);
    await expect(p.store.remove('r-1', 'carol')).rejects.toThrow();

    expect(p.verbs()).not.toContain('DELETE FROM SOC_TUNING_RULE');
    expect(p.verbs()).toContain('ROLLBACK');
    expect(p.verbs()).not.toContain('COMMIT');
  });

  it('gives the client back to the pool on both outcomes', async () => {
    // A leaked client is not a slow failure, it is a console that stops
    // answering: `pg`'s pool defaults to ten connections, so ten refused rule
    // writes would hang every later query — including the ones that have
    // nothing to do with rules.
    const ok = recordingPool();
    await ok.store.create(INPUT, 'alice');
    expect([ok.state.connects, ok.state.releases]).toEqual([1, 1]);

    const bad = recordingPool(failHistory);
    await expect(bad.store.create(INPUT, 'alice')).rejects.toThrow();
    expect([bad.state.connects, bad.state.releases]).toEqual([1, 1]);
  });
});

/* ==========================================================================
 * A RULE THAT IS NOT THERE IS NOT A CHANGE
 * ========================================================================== */

describe('an unknown id writes nothing at all', () => {
  it('update answers null, writes no history, and rolls back', async () => {
    const p = recordingPool();
    p.empty();
    await expect(p.store.update('gone', { enabled: false }, 'bob')).resolves.toBeNull();

    expect(p.verbs()).toEqual(['BEGIN', 'SELECT * FROM SOC_TUNING_RULE', 'ROLLBACK']);
    expect(p.historyParams()).toBeUndefined();
    expect(p.state.releases).toBe(1);
  });

  it('remove answers false, writes no history, and rolls back', async () => {
    // A `deleted` line for a rule nobody deleted is a false entry in the one
    // table that is supposed to be believed.
    const p = recordingPool();
    p.empty();
    await expect(p.store.remove('gone', 'carol')).resolves.toBe(false);

    expect(p.verbs()).toEqual(['BEGIN', 'SELECT * FROM SOC_TUNING_RULE', 'ROLLBACK']);
    expect(p.historyParams()).toBeUndefined();
    expect(p.state.releases).toBe(1);
  });
});

/* ==========================================================================
 * THE COUNTER IS NOT A WRITE PATH
 * ========================================================================== */

describe('the match counter stays off the transaction', () => {
  it('takes no client and opens no transaction', async () => {
    // `noteMatch`'s header: "a counter is measurement, and measurement must
    // never be able to delay — or fail — the handling of an alert". A
    // transaction here would hold a connection and a row lock on the ingestion
    // path, for a statistic.
    const p = recordingPool();
    await p.store.noteMatch('r-1');

    expect(p.state.connects).toBe(0);
    expect(p.issued).toHaveLength(1);
    expect(p.issued[0].onPool).toBe(true);
    expect(p.verbs()).not.toContain('BEGIN');
  });
});

/* ==========================================================================
 * THE SUBTRACTION: THE CONSOLE WRITES THAT HISTORY AND DOES NOT READ IT
 * ========================================================================== */

/**
 * Comments stripped, so neither this repository's prose nor a header can
 * vouch for a statement. `[^:]` before `//` is what keeps `'http://…'` from
 * reading as a comment — the same helper `dead-exports.test.ts` uses, and for
 * the same reason.
 *
 * MEASURED, and the measurement is the opposite of what this note first
 * claimed: removing the strip changes NOTHING today, because every claim below
 * matches a SQL verb in front of the table name and no comment in `server/`
 * carries one — `rules-store.ts`'s header names the table in prose, which no
 * pattern here looks for. The mutation that keeps comments SURVIVES. It stays
 * because a comment is not a statement and a header that says *"we used to
 * SELECT … FROM this table"* is one edit away; the note is here so the next
 * reader does not believe a test stands behind it. Same wording, and the same
 * reason, as the strip in `dead-exports.test.ts`.
 */
function comments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1 ');
}

function serverSources(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...serverSources(p));
    // Tests are excluded on purpose: one may legitimately quote a SELECT in a
    // double, and what this rule is about is what the PRODUCT asks the
    // database for. This file quotes two of the three patterns below.
    else if (/\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

const TABLE = 'soc_tuning_rule_history';

describe('nothing in the console reads the rule history', () => {
  const files = serverSources(join(ROOT, 'server'));
  const text = new Map(files.map((f) => [relative(ROOT, f), comments(readFileSync(f, 'utf8'))]));

  const hits = (re: RegExp) => [...text]
    .flatMap(([f, src]) => [...src.matchAll(re)].map(() => f));

  it('reads it nowhere', () => {
    // THE DECISION THIS PINS, because it is a decision and not an absence.
    // `RuleStore.history` was the server half of a screen nobody built: eight
    // lines, no caller, no route, no test, carried as a standing lead in
    // `NIGHTLY_LOG.md` for six consecutive nights. The table is answerable
    // from the database alone — which is what `sql/30-tuning.sql` asks of it,
    // down to the index that serves exactly that query
    // (`soc_tuning_history_rule (rule_id, changed_at DESC)`) and the `GRANT
    // SELECT` that lets the application role run it from `psql`. So the
    // intention is preserved where this product keeps intentions for features
    // nobody has built — in the schema — and the console no longer carries a
    // reader with nothing behind it.
    //
    // If a screen for it is ever built, this test is what has to be changed,
    // deliberately, in the same diff as the screen.
    expect(hits(new RegExp(String.raw`(?:FROM|JOIN|USING)\s+${TABLE}\b`, 'gi'))).toEqual([]);
  });

  it('never updates, deletes or truncates it', () => {
    // The code side of `sql/30-tuning.sql`'s `REVOKE UPDATE, DELETE, TRUNCATE`.
    // The GRANT is the boundary that holds; this is the one that says the
    // product never asks, so such a statement is caught in review rather than
    // at 3 a.m. by a permission error on a rule change.
    expect(hits(new RegExp(String.raw`(?:UPDATE|DELETE\s+FROM|TRUNCATE)\s+${TABLE}\b`, 'gi')))
      .toEqual([]);
  });

  it('still writes it, three times, from the store alone', () => {
    // The other direction, and the half that matters most: a subtraction is
    // also satisfied by a product that stopped recording rule changes
    // altogether. Three write paths, three INSERTs, one file.
    expect(hits(new RegExp(String.raw`INSERT\s+INTO\s+${TABLE}\b`, 'gi')))
      .toEqual(['server/rules-store.ts', 'server/rules-store.ts', 'server/rules-store.ts']);
  });

  it('walked the server rather than nothing', () => {
    // A floor well under what is there, so an empty walk cannot agree with
    // every claim above. MEASURED: 77 non-test modules under `server/` when
    // this was written — the first draft of this line guessed 108, which is a
    // number reasoned instead of measured, in a repository that has a § 7 row
    // about exactly that.
    expect(files.length).toBeGreaterThan(60);
    expect(text.get('server/rules-store.ts')).toContain(TABLE);
  });
});
