/**
 * The investigation-note store, and the schema it writes into.
 *
 * ============================================================================
 * THE ONE DEFECT THIS FILE EXISTS TO MAKE IMPOSSIBLE
 *
 * An empty list of notes is a POSITIVE CLAIM — *nobody has worked on this case
 * yet* — and it is the claim an analyst acts on by starting from scratch. A
 * read that did not happen must therefore never produce `[]`, and the state
 * where the read cannot happen is the ordinary one: files in `sql/` run on a
 * database's FIRST start only, so every install upgrading to this version has
 * a full run journal and no `soc_case_note` at all.
 *
 * Two claims carry that, one per layer: `notesOf` THROWS rather than answering
 * an empty list, and `routes/cases.ts` turns the throw into a named 503 rather
 * than a 200 (`case-notes-route.test.ts` is where that half is driven).
 *
 * ============================================================================
 * AND THE SCHEMA IS CHECKED AGAINST THE STATEMENTS, NOT AGAINST ITS OWN TEXT
 *
 * Same instrument as `case-triage.test.ts` one table over, and for the same
 * reason: a column renamed in `sql/41-case-notes.sql` and not in the store is a
 * 500 from Postgres on a request the route accepted, and no unit test touching
 * either file alone can see it. The store runs against a recorder, the SQL it
 * ACTUALLY SENT is tokenised, and the words that are not SQL's own are
 * subtracted against the columns the schema declares — in both directions,
 * with the one alias this store uses declared as a list so it cannot grow
 * quietly.
 *
 * Two NUMBERS are pinned the same way, because each is spelt in two places and
 * a disagreement is invisible until an operator hits it: the body cap (the
 * route refuses above it, the database's CHECK refuses above it) and the
 * per-case ceiling (the constant, and the `$4` the statement actually sends).
 * ============================================================================
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  CaseNoteStore, NOTES_PER_CASE_CAP, NOTE_MAX_CHARS, NOTE_SELF_DECLARED, normalizeNoteBody,
} from './case-notes.ts';
import type { Queryable } from './audit-chain.ts';

/** The repository root: `dashboard/` is the working directory under vitest. */
const REPO = join(process.cwd(), '..');
const SCHEMA_FILE = 'sql/41-case-notes.sql';

/* ==========================================================================
 * A DOUBLE THAT RECORDS, AND ONE THAT REFUSES
 * ========================================================================== */

interface Recorder extends Queryable {
  calls: Array<{ sql: string; params: unknown[] }>;
}

/**
 * A `Queryable` that answers the rows it was handed and keeps every statement.
 *
 * It answers like Postgres about two things, and both are conversions the store
 * exists to perform: `timestamptz` arrives as a `Date` when the query registers
 * no type parser, and `bigserial` and `count(*)` arrive as STRINGS. Handing
 * this double a number or an ISO string instead would make those conversions
 * untestable and green either way — which is exactly how the `bigint`-as-string
 * row of `docs/traps.md` got written.
 *
 * `answers` is a list because `add` sends two statements on its refusing path.
 */
function recorder(...answers: Array<Array<Record<string, unknown>>>): Recorder {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  let n = 0;
  return {
    calls,
    async query(sql: string, params: unknown[]) {
      calls.push({ sql, params });
      return { rows: answers[n++] ?? [] };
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

const WRITTEN = new Date('2026-12-28T11:20:00.000Z');

const row = (over: Record<string, unknown> = {}) => ({
  id: '41',
  body: 'The 185.220.101.5 hits all come from one exit node; checking the other two hosts.',
  created_at: WRITTEN,
  created_by: NOTE_SELF_DECLARED,
  ...over,
});

/* ==========================================================================
 * THE STORE
 * ========================================================================== */

describe('the investigation-note store', () => {
  it('maps a row to the note, the moment and the provenance', async () => {
    const db = recorder([row()]);
    const got = await new CaseNoteStore(db).notesOf('ALT-1');

    expect(got).toEqual([{
      id: '41',
      body: row().body,
      // THE CONVERSION, not the value it was handed: `pg` gives a `Date` back
      // for `timestamptz`, and a body that carried one would serialise to the
      // same string by luck and break the moment anything compared it.
      created_at: '2026-12-28T11:20:00.000Z',
      created_by: NOTE_SELF_DECLARED,
    }]);
  });

  it('keeps the `bigserial` id a STRING, through a value no double can hold', async () => {
    // 2^53 + 1. `Number()` on it answers 9007199254740992 — the id of a
    // DIFFERENT row — and nothing about the result looks wrong. This is the
    // `bigint`-as-string trap in its other direction: that row was a number
    // test reading a string, this is a string id a `Number` would corrupt.
    const huge = '9007199254740993';
    const got = await new CaseNoteStore(recorder([row({ id: huge })])).notesOf('ALT-1');

    expect(got[0]!.id).toBe(huge);
    expect(typeof got[0]!.id).toBe('string');
    expect(Number(got[0]!.id).toString()).not.toBe(huge);
  });

  it('reads one case in ONE statement, ordered by the timestamp AND the id', async () => {
    const db = recorder([row(), row({ id: '42' })]);
    await new CaseNoteStore(db).notesOf('ALT-1');

    expect(db.calls).toHaveLength(1);
    expect(db.calls[0]!.params).toEqual(['ALT-1']);
    // THE TIE-BREAK. Two notes written in the same millisecond tie on
    // `created_at`, and a sort with no second key renders a different story on
    // different reads — the war room's own version of the queue's ordering
    // defect. `id` is the sequence, so it is the tie-break that exists.
    expect(db.calls[0]!.sql).toMatch(/ORDER BY created_at, id/);
    // AND NO `LIMIT`. The ceiling is enforced at the write; a read that
    // truncated would show part of a case and call it the case.
    expect(db.calls[0]!.sql).not.toMatch(/\bLIMIT\b/i);
  });

  it('THROWS when the read fails, and never answers an empty list', async () => {
    const store = new CaseNoteStore(refusing('relation "soc_case_note" does not exist'));

    // THE CLAIM THE WHOLE FEATURE RESTS ON. `[]` is indistinguishable from
    // "nobody has written anything about this case", which is what the console
    // would then tell an analyst over a table it never managed to query.
    await expect(store.notesOf('ALT-1')).rejects.toThrow(/soc_case_note/);
  });

  it('writes the provenance itself, and takes no name from its caller', async () => {
    const db = recorder([row()]);
    const got = await new CaseNoteStore(db).add('ALT-1', 'first look');

    expect(got.ok).toBe(true);
    // D13: this console identifies nobody, so the one honest value is minted
    // here. `add` has no parameter an identity could arrive through — which is
    // the point — and this asserts the value that reaches the database.
    expect(db.calls[0]!.params).toEqual([
      'ALT-1', 'first look', NOTE_SELF_DECLARED, NOTES_PER_CASE_CAP,
    ]);
    expect(NOTE_SELF_DECLARED).toBe('console_self_declared');
  });

  it('appends and never updates: no statement it sends can change a written note', async () => {
    const db = recorder([row()], [row({ id: '42' })]);
    const store = new CaseNoteStore(db);
    await store.notesOf('ALT-1');
    await store.add('ALT-1', 'second look');

    // APPEND-ONLY IS A PROPERTY OF THE STATEMENTS, not only of the grant. The
    // grant is asserted against the schema below; this is the other direction
    // — the store has no `update` and no `remove` method, and the SQL it does
    // send contains no `UPDATE`, no `DELETE` and no `ON CONFLICT`.
    for (const { sql } of db.calls) {
      expect(sql).not.toMatch(/\bUPDATE\b/i);
      expect(sql).not.toMatch(/\bDELETE\b/i);
      expect(sql).not.toMatch(/ON CONFLICT/i);
    }
    expect(Object.keys(CaseNoteStore.prototype)).not.toContain('update');
  });

  it('counts and inserts in ONE statement, so two presses cannot both pass the ceiling', async () => {
    const db = recorder([row()]);
    await new CaseNoteStore(db).add('ALT-1', 'a note');

    // A count, then an insert, is a read-then-write: both presses read the same
    // number below the ceiling and both insert. Folding the test into the
    // `INSERT … SELECT … WHERE` is what closes it, and it is one round trip
    // rather than two on the ordinary path.
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0]!.sql).toMatch(/INSERT INTO soc_case_note[\s\S]*SELECT[\s\S]*WHERE \(SELECT count/);
  });

  it('refuses at the ceiling, and names the count that refused it', async () => {
    // The conditional INSERT matched nothing, which in this statement has
    // exactly one cause: the `WHERE` was false.
    const db = recorder([], [{ held: '200' }]);
    const got = await new CaseNoteStore(db).add('ALT-1', 'one too many');

    expect(got).toEqual({ ok: false, reason: 'per_case_cap', held: 200 });
    // `count(*)` comes back as a STRING from `pg`, and the refusal interpolates
    // it: a number is what the sentence promises, and `"200"` reaching a
    // template reads the same right up until something compares it.
    expect(typeof (got as { held: number }).held).toBe('number');
    // The second round trip is taken ONLY on the refusing path.
    expect(db.calls).toHaveLength(2);
  });

  it('reports a ceiling refusal rather than throwing, so the route can name it', async () => {
    const got = await new CaseNoteStore(recorder([], [{ held: '200' }])).add('ALT-1', 'x');

    // A DISCRIMINATED UNION, NOT `null`. `null` would be a second spelling of
    // "no answer" in a module whose whole subject is not confusing an answer
    // with the absence of one — the caller has to tell "this case is full"
    // (a 409) from "something went wrong" (a 503), and the second throws.
    expect(got.ok).toBe(false);
    expect(got).toHaveProperty('reason', 'per_case_cap');
  });

  it('judges a body by what is left after the trim, and refuses what is not a string', () => {
    expect(normalizeNoteBody('  the exit node is shared  ')).toBe('the exit node is shared');
    // A note of whitespace is not a note, and storing it would put an empty
    // line on the card that an analyst cannot tell from a rendering fault.
    for (const b of ['', '   ', '\n', '\t\n ', '\u00a0'.trim()]) {
      expect(normalizeNoteBody(b)).toBeNull();
    }
    // Absent is one of these: `readBody` answers `{}` for an empty body.
    for (const b of [null, undefined, 1, true, ['a note'], { body: 'a note' }]) {
      expect(normalizeNoteBody(b)).toBeNull();
    }
  });
});

/* ==========================================================================
 * THE SCHEMA, AGAINST THE STATEMENTS THE STORE SENDS
 * ========================================================================== */

/** `--` comments stripped, which `.claude/rules/sql.md` requires before any split. */
const sqlBody = (text: string) => text.replace(/--[^\n]*/g, ' ');

/** The column names `CREATE TABLE soc_case_note` declares. */
function declaredColumns(text: string): string[] {
  const body = sqlBody(text);
  const open = body.indexOf('CREATE TABLE IF NOT EXISTS soc_case_note');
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
    .map((line) => /^\s*([a-z_][a-z0-9_]*)\s+(?:text|timestamptz|boolean|integer|bigint|bigserial|uuid|jsonb)\b/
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
  'select', 'from', 'where', 'insert', 'into', 'order', 'by', 'and', 'or', 'not',
  'null', 'as', 'count', 'returning', 'soc_case_note',
]);

/**
 * The aliases this store introduces, asserted as a LIST and not as a filter.
 *
 * An alias is not a column and the subtraction cannot know that, so it has to
 * be exempted — and an exemption that is only a `filter` grows silently. This
 * is asserted in the other direction below, so a second alias has to be
 * declared here before the sweep will accept it.
 */
const ALIASES = new Set(['held']);

function columnsNamedBy(statements: string[]): string[] {
  const out = new Set<string>();
  for (const sql of statements) {
    for (const word of sql.toLowerCase().match(/[a-z_][a-z0-9_]*/g) ?? []) {
      if (!SQL_WORDS.has(word) && !ALIASES.has(word)) out.add(word);
    }
  }
  return [...out].sort();
}

describe('the note schema and the note store name the same columns', () => {
  const schema = readFileSync(join(REPO, SCHEMA_FILE), 'utf8');
  const declared = declaredColumns(schema);

  it('declares the five columns, and the parse read a real table', () => {
    // THE FLOOR. A parse that reads nothing agrees with every schema, which is
    // what would make the subtraction below pass over an empty list.
    expect(declared).toEqual(['id', 'alert_id', 'body', 'created_at', 'created_by']);
  });

  it('exempts exactly one alias, so a second cannot slip into the subtraction', () => {
    expect([...ALIASES]).toEqual(['held']);
  });

  it('names no column the table does not declare, and declares none it never names', async () => {
    const db = recorder([row()], [], [{ held: '3' }]);
    const store = new CaseNoteStore(db);
    await store.notesOf('ALT-1');
    // The refusing path, so the count statement is recorded too — the sweep
    // must see EVERY statement the store can send, not the happy one only.
    await store.add('ALT-1', 'a note');
    expect(db.calls).toHaveLength(3);

    const named = columnsNamedBy(db.calls.map((c) => c.sql));

    // BOTH DIRECTIONS. Forward: a statement naming a column the table has not
    // got is a 500 on a request the route accepted. Backward: a column nothing
    // reads or writes is either dead or a field somebody forgot to wire, and
    // this table is small enough that there is no third answer.
    expect(named.filter((c) => !declared.includes(c))).toEqual([]);
    expect(declared.filter((c) => !named.includes(c))).toEqual([]);
  });

  it('bounds the body to the same two numbers the code does, in both directions', () => {
    const check = /CHECK \(char_length\(body\) BETWEEN (\d+) AND (\d+)\)/.exec(sqlBody(schema));
    expect(check).not.toBeNull();

    // THE LOWER BOUND IS `normalizeNoteBody`'s refusal, spelt in SQL: a body of
    // zero characters is refused by the route before it travels and by the
    // database if it ever does.
    expect(Number(check![1])).toBe(1);
    expect(normalizeNoteBody('')).toBeNull();
    // THE UPPER BOUND IS ONE NUMBER IN TWO PLACES. Raised here alone it is a
    // 500 from Postgres on a body the route accepted; raised in the code alone
    // it is a refusal of a note the database would have taken.
    expect(Number(check![2])).toBe(NOTE_MAX_CHARS);
    // CHARACTERS, not bytes — `char_length`, not `octet_length`. A note of
    // accented French at the cap is at the cap, not twice over it.
    expect(sqlBody(schema)).not.toMatch(/octet_length\(body\)/);
  });

  it('sends the ceiling the constant declares, and not a literal of its own', async () => {
    const db = recorder([row()]);
    await new CaseNoteStore(db).add('ALT-1', 'a note');

    // The statement parameterises the ceiling, so the constant is the only
    // place it is written. A literal `200` in the SQL would be a second
    // declaration nothing compares, which is the shape of the body cap above.
    expect(db.calls[0]!.params[3]).toBe(NOTES_PER_CASE_CAP);
    expect(db.calls[0]!.sql).not.toMatch(/< *\d+/);
  });

  it('grants the application role an append and a read, and nothing that could rewrite a note', () => {
    const body = sqlBody(schema);
    expect(body).toMatch(/REVOKE ALL ON soc_case_note FROM PUBLIC/);
    expect(body).toMatch(/GRANT SELECT, INSERT ON soc_case_note TO n8n_soc/);
    // APPEND-ONLY IS THIS LINE. No UPDATE: a note is what somebody concluded at
    // a moment, and editing it rewrites the record of a human decision while
    // the incident is open. No DELETE, for the reason `soc_case_triage` has
    // none. The `not.toMatch` is the other direction — a later GRANT that
    // handed either back would leave this file's REVOKE in place and true.
    expect(body).toMatch(/REVOKE UPDATE, DELETE, TRUNCATE ON soc_case_note FROM n8n_soc/);
    expect(body).not.toMatch(/GRANT[^;]*\bUPDATE\b[^;]*soc_case_note/);
    expect(body).not.toMatch(/GRANT[^;]*\bDELETE\b[^;]*soc_case_note/);
    // A `bigserial` needs its sequence, or every INSERT is a permission error
    // on an install nobody tested the write on.
    expect(body).toMatch(/GRANT USAGE ON SEQUENCE soc_case_note_id_seq TO n8n_soc/);
  });

  it('indexes the read it has, with the tie-break in the index', () => {
    // The one read is "every note of one case, oldest first", and `id` is in
    // the index because it is the ORDER's second key, not decoration.
    expect(sqlBody(schema))
      .toMatch(/CREATE INDEX IF NOT EXISTS soc_case_note_by_case\s*ON soc_case_note \(alert_id, created_at, id\)/);
  });
});
