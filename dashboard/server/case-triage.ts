/**
 * Persistence for the triage status a human puts on a case (S1.1).
 *
 * ============================================================================
 * WHY THIS IS NOT IN THE RUN JOURNAL
 *
 * `soc_run` and `soc_run_step` record what the ENGINE did. Picking a case up is
 * something a person does while reading a screen, and it produces no run — so
 * there is nothing in the journal to derive it from, and `CaseState` therefore
 * cannot answer "does somebody already have this". It is a second axis, in a
 * table of its own, keyed on the identifier every other table keys on.
 *
 * ============================================================================
 * AN UNREADABLE STORE IS NOT AN EMPTY ONE
 *
 * `statusesOf` either answers with a map or THROWS. It never answers with an
 * empty map for a read that did not happen — a case the store said nothing
 * about is `open`, and `open` means "nobody has claimed it", so returning an
 * empty map on a failure would tell every analyst that every case is free. The
 * caller is `snapshot.ts`, which turns the throw into `triage: null` on every
 * case plus a line in the health block; see `attachTriage` there.
 *
 * That matters more here than for most stores, because the table arrives late:
 * files in `sql/` run on a database's FIRST start only, so an install upgrading
 * to this version has a full journal and no `soc_case_triage` at all. The read
 * then fails with `relation "soc_case_triage" does not exist`, which is a
 * sentence an operator can act on — and `describePgError` is what makes sure it
 * is that sentence and not an empty one.
 * ============================================================================
 */

import type { CaseTriage, TriageStatus } from '../src/lib/types.ts';
import type { Queryable } from './audit-chain.ts';

/**
 * The three statuses, as the database's own CHECK constraint spells them.
 *
 * ONE LIST, READ BY THE ROUTE AND BY THE SWEEP. The route validates the body
 * against it, `sql/40-case-triage.sql` declares the same three in
 * `soc_case_triage_status_known`, and `case-triage.test.ts` asserts the two
 * agree in both directions — a fourth status added on one side only is a 500
 * from Postgres on a body the route accepted.
 */
export const TRIAGE_STATUSES: readonly TriageStatus[] = ['open', 'in_progress', 'closed'];

export function isTriageStatus(value: unknown): value is TriageStatus {
  return typeof value === 'string' && (TRIAGE_STATUSES as readonly string[]).includes(value);
}

/**
 * The one value `changed_by` may hold today.
 *
 * `DECISIONS.md` D13: the access lock protects access and identifies nobody, so
 * there is no analyst to name. This is the provenance of the claim — the same
 * shape `Approver.identity_source` uses — and it is written HERE rather than
 * taken from the request, because a transport able to author an identity would
 * be writing an authentication that never happened. S2.1 is what replaces it.
 */
export const TRIAGE_SELF_DECLARED = 'console_self_declared';

/**
 * A row's columns, mapped.
 *
 * `changed_at` is `timestamptz`, which `pg` hands back as a `Date` unless the
 * query asked otherwise; this store asks nothing, so it converts. `null` for
 * the two provenance fields is reserved for the NO-ROW case and cannot come
 * from here: both columns are `NOT NULL` in the schema.
 */
const toTriage = (row: Record<string, any>): CaseTriage => ({
  status: row.status,
  changed_at: new Date(row.changed_at).toISOString(),
  changed_by: row.changed_by,
});

/**
 * The answer for a case the store holds no row for: open, and never claimed.
 *
 * FROZEN, because one object is attached to every unclaimed case of a window
 * and a snapshot is shared by every open tab until it is rebuilt. Nothing
 * mutates a case's triage today; a future writer that tried would otherwise
 * change the status of every unclaimed case at once, which is the "a cached
 * object is shared" rule this console already carries for the snapshot itself.
 */
export const NEVER_CLAIMED: Readonly<CaseTriage> =
  Object.freeze({ status: 'open', changed_at: null, changed_by: null });

export class CaseTriageStore {
  private db: Queryable;

  constructor(db: Queryable) {
    this.db = db;
  }

  /**
   * The statuses of the cases named, by `alert_id`.
   *
   * ONE query for the whole window, not one per case — the queue rebuilds a
   * hundred cases per refresh and a round trip each is the "Promise.all over
   * the whole window" trap moved into the database, which `snapshot.ts` already
   * pays once for the steps.
   *
   * A CASE MISSING FROM THE MAP HAS NO ROW. It is not missing because the read
   * failed: a failed read throws.
   */
  async statusesOf(alertIds: readonly string[]): Promise<Map<string, CaseTriage>> {
    const out = new Map<string, CaseTriage>();
    // No alert ids means no question, and `= ANY('{}')` would be a round trip
    // to be told so. It is NOT the empty answer the header refuses: nothing was
    // asked, and the caller has no case to attach anything to.
    if (alertIds.length === 0) return out;
    const res = await this.db.query(
      'SELECT alert_id, status, changed_at, changed_by FROM soc_case_triage WHERE alert_id = ANY($1)',
      [alertIds],
    );
    for (const row of res.rows) out.set(String(row.alert_id), toTriage(row));
    return out;
  }

  /**
   * Writes the status of one case, and answers what the table now holds.
   *
   * `ON CONFLICT` and not a read-then-write: two analysts pressing a button in
   * the same second is the normal race on this product's one shared console,
   * and `sql.md` makes the upsert the rule rather than `WHERE NOT EXISTS`. The
   * last write wins, which is the honest answer when nothing identifies either
   * presser — and `changed_at` is what lets the screen say when.
   *
   * `changed_at` is set EXPLICITLY rather than left to the column default: an
   * UPDATE does not re-run a default, so a case taken, handed back and taken
   * again would carry the moment it was FIRST touched.
   */
  async set(alertId: string, status: TriageStatus): Promise<CaseTriage> {
    const res = await this.db.query(
      `INSERT INTO soc_case_triage (alert_id, status, changed_by)
            VALUES ($1, $2, $3)
       ON CONFLICT (alert_id) DO UPDATE
               SET status = EXCLUDED.status,
                   changed_by = EXCLUDED.changed_by,
                   changed_at = now()
         RETURNING alert_id, status, changed_at, changed_by`,
      [alertId, status, TRIAGE_SELF_DECLARED],
    );
    const row = res.rows[0];
    // A `RETURNING` with no row means the write did not happen, and this
    // statement has no branch that can produce that — so it is a state to
    // REPORT, not one to paper over with the status we were asked to write.
    if (!row) throw new Error('the triage write returned no row');
    return toTriage(row);
  }
}
