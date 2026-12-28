/**
 * The triage queue and one incident card.
 *
 * Moved out of the single request function unchanged; see `routes/context.ts`
 * for why the ORDER these groups are tried in is part of the behaviour.
 */

import { json, readBody } from '../respond.ts';
import { invalidate, snapshot } from '../snapshot.ts';
import { TRIAGE_STATUSES, isTriageStatus } from '../case-triage.ts';
import { getCaseTriageStore } from '../runtime.ts';
import { pgCause } from '../engine/pg-store.ts';
import type { Ctx } from './context.ts';

export async function casesRoutes(c: Ctx): Promise<boolean> {
  const { req, res, url, path, locale, am } = c;

    if (req.method === 'GET' && path === '/api/snapshot') {
      // THE CACHED OBJECT ITSELF, not a copy of it. `json()` encodes a body
      // once per object identity, and the snapshot is the same object for
      // every caller until it is rebuilt — spreading it here to bolt on
      // `refresh_seconds` produced a new object per request and paid for the
      // serialisation and the gzip again every time. The cadence is on the
      // snapshot now; see `withRefreshRate`.
      const snap = await snapshot(locale, url.searchParams.get('force') === '1');
      return json(res, 200, snap);
    }

    /**
     * S1.1 — the triage status a human puts on a case.
     *
     * ======================================================================
     * WHY IT REFUSES A CASE IT CANNOT SEE
     *
     * The `alert_id` is the caller's, and `B-03` records that nothing
     * constrains it at the door — so a route that wrote a row for any string
     * would let anyone past the lock fill `soc_case_triage` with identifiers
     * no case has ever had, in a table with no DELETE. Requiring the id to be
     * one the console is showing bounds the table to the cases that exist, and
     * it is also the only honest answer: a status nobody can see is a status
     * nobody can act on.
     *
     * The window is the limit it buys — a real case that has aged out of the
     * queue cannot be marked closed, and the refusal says so in as many words
     * rather than reporting a missing case.
     *
     * ======================================================================
     * THE PATH IS READ BEFORE THE BODY, AND THE BODY BEFORE THE DATABASE
     *
     * A malformed status must not cost a database round trip, and a case that
     * does not exist must not cost one either. `readBody` is what caps and
     * shapes the body; `app.ts` turns its two refusals into 413 and 400.
     *
     * NO `by` FIELD IS READ. `changed_by` is minted by the store
     * (`TRIAGE_SELF_DECLARED`), for the reason `routes/approvals.ts` gives one
     * block over: a transport able to author an identity writes an
     * authentication that never happened. D13 — until S2.1, this console
     * identifies nobody.
     * ======================================================================
     */
    const triageMatch = /^\/api\/cases\/(.+)\/triage$/.exec(path);
    if (req.method === 'POST' && triageMatch) {
      const id = decodeURIComponent(triageMatch[1]!);
      // `readBody` answers `{}` for an empty body and throws for one that is
      // not an object, so `status` is simply absent — and absent is one of the
      // things `isTriageStatus` refuses.
      const status: unknown = (await readBody(req)).status;
      if (!isTriageStatus(status)) {
        return json(res, 400, { error: am.triageStatusInvalid([...TRIAGE_STATUSES]) });
      }

      const snap = await snapshot(locale);
      if (!snap.cases.some((c) => c.alert_id === id)) {
        return json(res, 404, { error: am.triageUnknownCase(id) });
      }

      const store = getCaseTriageStore();
      if (!store) return json(res, 503, { error: am.triageNoDatabase });

      try {
        const triage = await store.set(id, status);
        // The queue carries the status, so the cached snapshot is now wrong
        // about the one thing this request changed — and `invalidate()` drops
        // the rebuild in flight as well, which is the half an approval already
        // had to learn (`snapshot.ts`, `rebuild`).
        invalidate();
        return json(res, 200, { alert_id: id, triage });
      } catch (err) {
        // NAMED, and a 503: an unwritten status is indistinguishable from an
        // unclaimed case, so the caller has to know the write did not land.
        // `pgCause` because `triageFailed` already supplies the sentence.
        return json(res, 503, { error: am.triageFailed(pgCause(err)) });
      }
    }

    if (req.method === 'GET' && path.startsWith('/api/cases/')) {
      const id = decodeURIComponent(path.slice('/api/cases/'.length));
      const snap = await snapshot(locale);
      const found = snap.cases.find((c) => c.alert_id === id);
      if (!found) return json(res, 404, { error: am.caseNotFound(id) });
      return json(res, 200, found);
    }

      return false;
}
