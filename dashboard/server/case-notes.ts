/**
 * Persistence for the investigation notes a human writes on a case (S1.2).
 *
 * ============================================================================
 * APPEND-ONLY, AND THE GRANT IS WHAT SAYS SO
 *
 * `sql/41-case-notes.sql` grants `SELECT, INSERT` and nothing else. There is no
 * `update` and no `remove` on this class, and that is not an omission to be
 * filled in later: a note is what an analyst concluded at a moment, and the
 * product's posture is that a record of a human decision outlives the
 * decision. `soc_case_triage` next door is the opposite shape — one row, an
 * upsert — because it answers a question about the present. `DECISIONS.md` D30
 * says in its last sentence that its argument does not carry across; D31 is
 * what carries it the other way.
 *
 * ============================================================================
 * AN UNREADABLE STORE IS NOT AN EMPTY ONE
 *
 * `notesOf` either answers with a list or THROWS. It never answers `[]` for a
 * read that did not happen. An empty list means "this case has no notes", which
 * on a war-room card is a positive claim — *nobody has worked on this yet* —
 * and a reader who acts on it duplicates work that is sitting in a table
 * nobody managed to query. The caller is `routes/cases.ts`, which turns the
 * throw into a named 503 and never into a 200 with an empty list.
 *
 * That branch is the ORDINARY one on an upgrade, not an exotic failure: files
 * in `sql/` run on a database's FIRST start only, so an install moving to this
 * version has a full journal and no `soc_case_note` at all. The read then fails
 * with pg's own `relation "soc_case_note" does not exist`, which is a sentence
 * an operator can act on — and `describePgError` upstream is what makes sure it
 * is that sentence and not an empty one.
 *
 * ============================================================================
 * BOTH CAPS ARE ABOUT A TABLE NOTHING CAN CLEAN
 *
 * `readBody`'s 256 kB cap is per REQUEST. It bounds one note and says nothing
 * about how many notes a table with no `DELETE` will end up holding, which is
 * the same gap `docs/traps.md` records twice already — a cap on bytes in front
 * of a limit that is about depth, and one in front of a limit that is about
 * count. So there are two caps here, and both refuse by name: the length of
 * one note, and the number of notes on one case.
 * ============================================================================
 */

import type { CaseNote } from '../src/lib/types.ts';
import type { Queryable } from './audit-chain.ts';

/**
 * The longest a note may be, in CHARACTERS.
 *
 * ONE NUMBER, DECLARED TWICE AND ASSERTED TO AGREE. `sql/41-case-notes.sql`
 * carries the same value in `soc_case_note_body_bounded`, and
 * `case-notes.test.ts` reads it out of the file and compares, in both
 * directions. A cap raised here alone is a 500 from Postgres on a body the
 * route accepted; raised there alone it is a refusal of a note the database
 * would have taken.
 *
 * Characters, not bytes, because that is what `char_length` counts: a note of
 * 4,000 accented characters is 4,000 characters and about 8,000 bytes, and
 * refusing it for the second number would refuse French for being French — the
 * same mistake `NIGHTLY.md`'s own Discord guard records against itself.
 */
export const NOTE_MAX_CHARS = 4000;

/**
 * The most notes one case may carry.
 *
 * WHY A CASE NEEDS A CEILING AT ALL. The table grants no `DELETE`, the route
 * is behind the access lock and `B-03` records that nothing constrains an
 * `alert_id` at the door. One case can therefore absorb an unbounded number of
 * 4,000-character notes, and no operator action exists to take them back out.
 * A real war room on one incident is tens of notes, not thousands.
 *
 * WHAT THIS CEILING IS NOT. It is a bound on GROWTH, not an exact maximum.
 * The write counts and inserts in one statement, so a single writer cannot
 * exceed it — but two writes in flight at READ COMMITTED both see the same
 * count, so N concurrent presses at the ceiling can overshoot by up to N. That
 * is stated rather than papered over: the guard exists to stop a table filling
 * without limit, and being one note over is not the failure it defends against.
 */
export const NOTES_PER_CASE_CAP = 200;

/**
 * The one value `created_by` may hold today.
 *
 * `DECISIONS.md` D13: the access lock protects access and identifies nobody.
 * Deliberately a SECOND declaration rather than an import of
 * `case-triage.ts`'s — the two tables record the same fact today and would be
 * filled from different places by `S2.1` (a status is claimed by whoever
 * presses, a note is authored by whoever typed it), so one constant standing
 * for both would be a coupling that has to be undone. `english-only.test.ts`
 * and the note's own tests pin the value.
 */
export const NOTE_SELF_DECLARED = 'console_self_declared';

/**
 * What `add` answers: the note, or the one reason it refused.
 *
 * A DISCRIMINATED UNION RATHER THAN `CaseNote | null`. `null` would be a second
 * spelling of "no answer" in a module whose header is about not confusing those
 * — the caller must be able to tell "the ceiling refused this" from "something
 * went wrong", and a failure here THROWS. So the only `ok: false` this type
 * admits is the ceiling, and it carries the count that justified it.
 */
export type NoteWrite =
  | { ok: true; note: CaseNote }
  | { ok: false; reason: 'per_case_cap'; held: number };

/**
 * A row's columns, mapped.
 *
 * `id` is a `bigserial`, which `pg` hands back as a STRING — `docs/traps.md`
 * records what reading one as a number cost this console once already. It stays
 * a string all the way to the browser. `created_at` is a `timestamptz`, which
 * `pg` hands back as a `Date` unless the query asked otherwise; this store asks
 * nothing, so it converts.
 */
const toNote = (row: Record<string, any>): CaseNote => ({
  id: String(row.id),
  body: row.body,
  created_at: new Date(row.created_at).toISOString(),
  created_by: row.created_by,
});

/** Trimmed, and what is left measured. A note of spaces is not a note. */
export function normalizeNoteBody(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const body = value.trim();
  return body === '' ? null : body;
}

export class CaseNoteStore {
  private db: Queryable;

  constructor(db: Queryable) {
    this.db = db;
  }

  /**
   * Every note of one case, oldest first.
   *
   * THE ORDER CARRIES `id` BECAUSE `created_at` CANNOT CARRY IT ALONE. Two
   * notes written in the same millisecond tie on the timestamp, and a sort with
   * no tie-break renders a different story on different reads — the same defect
   * as the queue's own ordering, one table over.
   *
   * There is no `LIMIT`: `NOTES_PER_CASE_CAP` is the limit, enforced at the
   * write, and a read that silently truncated would be this console telling an
   * analyst it had shown them the case when it had shown them part of it.
   *
   * A FAILED READ THROWS. It never answers `[]`.
   */
  async notesOf(alertId: string): Promise<CaseNote[]> {
    const res = await this.db.query(
      `SELECT id, body, created_at, created_by
         FROM soc_case_note
        WHERE alert_id = $1
        ORDER BY created_at, id`,
      [alertId],
    );
    return res.rows.map(toNote);
  }

  /**
   * Appends one note, unless the case is already at the ceiling.
   *
   * ONE STATEMENT, NOT A COUNT THEN AN INSERT. A read-then-write would let two
   * presses a millisecond apart both read the count below the ceiling and both
   * insert; folding the test into the `INSERT … SELECT` closes the window to
   * whatever READ COMMITTED leaves open (see `NOTES_PER_CASE_CAP`), and it
   * costs one round trip rather than two.
   *
   * A `RETURNING` WITH NO ROW HAS EXACTLY ONE CAUSE HERE, and that is what
   * makes it readable: the `WHERE` was false, i.e. the ceiling refused. The
   * count is then read so the refusal can name it — which is a second round
   * trip taken only on the refusing path, never on the ordinary one.
   */
  async add(alertId: string, body: string): Promise<NoteWrite> {
    const res = await this.db.query(
      `INSERT INTO soc_case_note (alert_id, body, created_by)
            SELECT $1, $2, $3
             WHERE (SELECT count(*) FROM soc_case_note WHERE alert_id = $1) < $4
         RETURNING id, body, created_at, created_by`,
      [alertId, body, NOTE_SELF_DECLARED, NOTES_PER_CASE_CAP],
    );
    const row = res.rows[0];
    if (row) return { ok: true, note: toNote(row) };
    const counted = await this.db.query(
      'SELECT count(*) AS held FROM soc_case_note WHERE alert_id = $1',
      [alertId],
    );
    // `count(*)` comes back as a STRING from `pg`, and `"0"` is not false:
    // `Number` it explicitly rather than letting it reach a template as text.
    return { ok: false, reason: 'per_case_cap', held: Number(counted.rows[0]?.held ?? 0) };
  }
}
