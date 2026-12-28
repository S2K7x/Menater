/**
 * The triage queue and one incident card.
 *
 * Moved out of the single request function unchanged; see `routes/context.ts`
 * for why the ORDER these groups are tried in is part of the behaviour.
 */

import { json, readBody } from '../respond.ts';
import { invalidate, snapshot } from '../snapshot.ts';
import { TRIAGE_STATUSES, isTriageStatus } from '../case-triage.ts';
import { NOTES_PER_CASE_CAP, NOTE_MAX_CHARS, normalizeNoteBody } from '../case-notes.ts';
import { getCaseNoteStore, getCaseTriageStore } from '../runtime.ts';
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

    /**
     * S1.2 — the investigation notes a human writes on a case.
     *
     * ======================================================================
     * WHY THIS IS MATCHED BEFORE THE CARD, AND NOT AFTER
     *
     * The card's route is a PREFIX match on `/api/cases/`, so it would read
     * `/api/cases/ALERT-1/notes` as a case whose `alert_id` is
     * `ALERT-1/notes` and answer 404 about an identifier nobody sent. The
     * triage block above is already here for the same reason; `routes/
     * context.ts` records that the order these groups are tried in is part of
     * the behaviour, and inside a group it is part of it too.
     *
     * ======================================================================
     * AN EMPTY LIST IS A POSITIVE CLAIM, SO IT IS NEVER THE ANSWER TO A
     * FAILURE
     *
     * `[]` on a war-room card reads as *nobody has worked on this case yet*,
     * and an analyst who believes it duplicates whatever is sitting in a table
     * the console could not query. So a missing store is a named 503 and a
     * failed read is a named 503 — never a 200 with nothing in it. That branch
     * is the ORDINARY one on an upgrade: `sql/` runs on a database's first
     * start only, so an install moving to this version has no `soc_case_note`
     * and pg answers `relation "soc_case_note" does not exist`.
     *
     * Unlike the triage status, a note does NOT ride the snapshot. The number
     * of notes on a case is unbounded and the snapshot is cached for fifteen
     * seconds, so a note written now has to be readable now; this route reads
     * the table directly and has no cache to invalidate.
     *
     * ======================================================================
     * THE BODY IS MEASURED BEFORE THE CASE IS LOOKED UP, AND BEFORE THE
     * DATABASE
     *
     * Same ladder as the triage write one block up: a blank or oversized note
     * costs no snapshot and no round trip. `readBody` caps the REQUEST at
     * 256 kB; `NOTE_MAX_CHARS` caps the note, and `NOTES_PER_CASE_CAP` caps
     * what one case may accumulate in a table that grants no `DELETE`.
     *
     * NO `by` FIELD IS READ, for the reason the triage block gives: D13, and
     * a transport able to author an identity writes an authentication that
     * never happened.
     * ======================================================================
     */
    const notesMatch = /^\/api\/cases\/(.+)\/notes$/.exec(path);
    if (notesMatch && (req.method === 'GET' || req.method === 'POST')) {
      const id = decodeURIComponent(notesMatch[1]!);

      if (req.method === 'POST') {
        // `readBody` answers `{}` for an empty body, so `body` is simply
        // absent — and absent is one of the things `normalizeNoteBody`
        // refuses, along with a string of spaces and a non-string.
        const body = normalizeNoteBody((await readBody(req)).body);
        if (body === null) return json(res, 400, { error: am.noteEmpty });
        // CHARACTERS, the unit the database's own CHECK counts in. Measured
        // after the trim, because the trim is what will be stored.
        if (body.length > NOTE_MAX_CHARS) {
          return json(res, 400, { error: am.noteTooLong(body.length, NOTE_MAX_CHARS) });
        }

        const snap = await snapshot(locale);
        if (!snap.cases.some((c) => c.alert_id === id)) {
          return json(res, 404, { error: am.triageUnknownCase(id) });
        }

        const store = getCaseNoteStore();
        if (!store) return json(res, 503, { error: am.noteNoDatabase });

        try {
          const wrote = await store.add(id, body);
          // THE CEILING IS A 409, NOT A 400 AND NOT A 503. The request was
          // well formed and the console is healthy — the state of this one
          // case is what refused it, which is exactly what 409 says, and the
          // sentence carries the count that justified it.
          if (!wrote.ok) {
            return json(res, 409, { error: am.noteCapReached(wrote.held, NOTES_PER_CASE_CAP) });
          }
          return json(res, 200, { alert_id: id, note: wrote.note });
        } catch (err) {
          // NAMED, and a 503: an unwritten note is indistinguishable from a
          // note nobody wrote, so the caller has to know it did not land.
          return json(res, 503, { error: am.noteFailed(pgCause(err)) });
        }
      }

      const store = getCaseNoteStore();
      if (!store) return json(res, 503, { error: am.notesNoDatabase });

      const snap = await snapshot(locale);
      if (!snap.cases.some((c) => c.alert_id === id)) {
        return json(res, 404, { error: am.caseNotFound(id) });
      }

      try {
        return json(res, 200, { alert_id: id, notes: await store.notesOf(id) });
      } catch (err) {
        return json(res, 503, { error: am.notesUnreadable(pgCause(err)) });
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
