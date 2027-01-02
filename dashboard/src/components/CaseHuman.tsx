/**
 * The half of a case a HUMAN owns — S1.1's status and S1.2's notes, on screen.
 *
 * ============================================================================
 * WHY THIS IS ONE BLOCK AND NOT TWO
 *
 * The server grew these two on two different nights and for two different
 * reasons: a triage status answers a question about the PRESENT and is an
 * upsert (`D30`), a note IS the history and is append-only (`D31`). On the
 * screen they answer one question between them — *has anybody worked this
 * case, and what did they find* — and an analyst asks it once, in one place.
 * Two panels would put the same question in two regions of a column that is
 * already four panels long.
 *
 * ============================================================================
 * THE WHOLE FILE TURNS ON TELLING TWO ABSENCES APART
 *
 * Both halves can be missing, and both have a reassuring sentence one render
 * away:
 *
 *  - `triage === null` means NOTHING ANSWERED — no database, the sample set,
 *    or a `soc_case_triage` the read could not reach. `open` is the other
 *    thing, and it is an ANSWER: the table was read and holds no claim. The
 *    console says "Not known" for the first and "Nobody has it" for the
 *    second, and the two are never the same string.
 *
 *  - the notes route answers 200 with `notes: []` ONLY when the table
 *    answered. Every other state is a named 503, and an empty panel for one of
 *    those reads as *nobody has worked on this case* — the positive claim
 *    `D31` reserves for a read that happened. So the refusal is PRINTED,
 *    where a list would have been.
 *
 * ============================================================================
 * AND THE CONTROLS ARE REFUSED RATHER THAN OFFERED WHEN NOTHING ANSWERED
 *
 * With no triage store the write route answers 503 and with an unreadable
 * table the write throws, so a press cannot land either way. `CredentialStatus
 * .locked` already holds the rule this follows — *offering an input the server
 * will refuse is worse than offering none* — and `McpPanel` is where this
 * console paid for the other direction.
 */

import { useEffect, useState } from 'react';

import type { AlertCase, CaseNote, TriageStatus } from '../lib/types.ts';
import { api, ApiError, stamp, timeAgo } from '../lib/api.ts';
import { useI18n } from '../i18n/context.tsx';
import { Announce, Explain } from './Guidance.tsx';
import { Icon } from './Icon.tsx';

/**
 * The three statuses, in the order a case moves through them.
 *
 * NOT `Object.keys` of the catalogue: a catalogue is a map and its iteration
 * order is an accident of how it was typed, while these buttons are read left
 * to right by somebody choosing between them. The type is what keeps the list
 * complete — a fourth status fails `tsc` here until it is placed.
 */
const STATUS_ORDER: readonly TriageStatus[] = ['open', 'in_progress', 'closed'];

/**
 * When a human last moved the status, or that none ever did.
 *
 * `changed_at === null` is the store saying it holds no row (`D30`): the case
 * was never claimed. A row — `open` included — carries the moment it was
 * written, which is what tells *handed back* apart from *never taken*, and the
 * whole reason `open` is a stored value rather than a missing one.
 */
function TriageWhen({ at }: { at: string | null }) {
  const { c } = useI18n();
  const h = c.caseHuman;
  return <p className="soc-claim-when">{at === null ? h.neverClaimed : h.claimedAt(timeAgo(at))}</p>;
}

export function CaseHuman({ alertCase }: { alertCase: AlertCase }) {
  const { c: dict } = useI18n();
  const h = dict.caseHuman;
  const id = alertCase.alert_id;

  /** The status as the SERVER last answered it — the snapshot's, then a write's. */
  const [triage, setTriage] = useState(alertCase.triage);

  /**
   * ONLY AN OBJECT LICENSES A CLAIM, and the guard is written that way rather
   * than as `triage === null`.
   *
   * The type says `CaseTriage | null`, so `=== null` looks exact. It is not:
   * a field that is ABSENT is `undefined`, and `undefined` fell straight
   * through to the branch that prints a status — which is how this component
   * first crashed on `triage.status` across twenty of the card's existing
   * tests, whose fixtures predate the column. The browser bundle and the
   * server it polls are versioned together here, so that is not a shipping
   * state today; it is one `json` away from being one, and the rule underneath
   * is the same either way. An absent answer and a null answer are the same
   * fact — NOTHING ANSWERED — and the only thing that may produce "nobody has
   * it" is a `CaseTriage` that came back from the store.
   */
  const held = triage ?? null;
  const [savingTo, setSavingTo] = useState<TriageStatus | null>(null);
  const [saveSaid, setSaveSaid] = useState<{ ok: boolean; message: string } | null>(null);

  /**
   * `null` until the read answers, and it NEVER becomes `[]` on a failure.
   *
   * Three states, not two: unread (the request is out), a list (the table
   * answered, possibly with nothing in it), and a refusal carrying the
   * server's own sentence. `catalogue-unread.test.ts` sweeps this file for the
   * line that collapses the third into the second —
   * `.catch(() => setNotes([]))` — which is the line five screens of this
   * console shipped with.
   */
  const [notes, setNotes] = useState<CaseNote[] | null>(null);
  const [notesUnread, setNotesUnread] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [adding, setAdding] = useState(false);
  const [addSaid, setAddSaid] = useState<{ ok: boolean; message: string } | null>(null);

  // The card is remounted per case by its key in `App.tsx`, but the props can
  // also change under it: re-read when the identifier does, and drop the
  // previous case's answers rather than showing them under a new title.
  useEffect(() => {
    let live = true;
    setNotes(null);
    setNotesUnread(null);
    setAddSaid(null);
    setSaveSaid(null);
    setBody('');
    api.caseNotes(id)
      .then((r) => {
        if (!live) return;
        // A 200 WHOSE BODY CARRIES NO LIST IS NOT AN EMPTY LIST. `call()`
        // CASTS the parsed body to the declared type and checks nothing, so a
        // 200 from anything but this route — a proxy's own envelope, a future
        // route answering a different shape — lands here as
        // `notes: undefined`. Rendering that as "nobody has written a note"
        // is the same claim `D31` refuses one status code over, and reading
        // `.length` off it crashed the whole card: measured, twenty of
        // `case-view.test.tsx`'s claims went red with the card replaced by an
        // empty `<div>`, which is the worst shape of all — the screen a human
        // approves a containment on, gone, because a sub-panel could not read
        // a list.
        if (!Array.isArray(r.notes)) { setNotesUnread(h.notesUnread); return; }
        setNotes(r.notes);
        setNotesUnread(null);
      })
      .catch((e) => {
        if (live) setNotesUnread(e instanceof ApiError ? e.message : h.notesUnread);
      });
    return () => { live = false; };
    // `h.notesUnread` is a catalogue string and the catalogue is a module
    // constant; re-reading on the identifier alone is the dependency that
    // matches what this effect is about.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // The snapshot is polled, so a rebuild can carry a status somebody else set.
  // The prop wins whenever it changes: this component's copy exists to show a
  // write that has not reached the fifteen-second cache yet, not to outrank it.
  useEffect(() => { setTriage(alertCase.triage); }, [alertCase.triage]);

  async function claim(status: TriageStatus) {
    setSavingTo(status);
    setSaveSaid(null);
    try {
      const r = await api.setTriage(id, status);
      setTriage(r.triage);
      setSaveSaid({ ok: true, message: h.saved(h.statuses[r.triage.status] ?? r.triage.status) });
    } catch (e) {
      setSaveSaid({ ok: false, message: e instanceof ApiError ? e.message : h.saveFailed });
    } finally {
      setSavingTo(null);
    }
  }

  async function add() {
    const text = body.trim();
    if (!text) return;
    setAdding(true);
    setAddSaid(null);
    try {
      const r = await api.addCaseNote(id, text);
      // Appended to what is already on screen rather than re-read: the route
      // answers with the row it wrote, and a second GET would be a second
      // chance for the table to stop answering between the write and the list.
      setNotes((prev) => (prev === null ? [r.note] : [...prev, r.note]));
      setNotesUnread(null);
      setBody('');
      setAddSaid({ ok: true, message: h.noteAdded });
    } catch (e) {
      setAddSaid({ ok: false, message: e instanceof ApiError ? e.message : h.noteFailed });
    } finally {
      setAdding(false);
    }
  }

  return (
    <section className="soc-panel">
      <span className="soc-kicker">{h.kicker}</span>

      <div className="soc-block">
        <div className="soc-titled">
          <h3>
            <Icon name="queue" size={15} /> {h.triageTitle}
          </h3>
          <Explain label={h.triageTitle}>{h.triageNote}</Explain>
        </div>

        {held === null ? (
          <>
            {/*
              REPORTS, so it does not fold and it is not a live region: it is a
              standing condition of this install, re-rendered on every poll,
              and `CLARITY.md` § 8 keeps those out of an announcement. The
              sentence names what is unknown and says where the reason is,
              because the reason is not this card's to give — `snapshot.ts`
              sends it to the Health block.
            */}
            <p className="soc-claim-unknown">
              <span className="soc-pill soc-pill-warn">{h.unknown}</span>
            </p>
            <p className="soc-claim-why">{h.unknownWhy}</p>
          </>
        ) : (
          <>
            <p className="soc-claim-now">
              <span className={held.status === 'open' ? 'soc-pill soc-pill-neutral' : 'soc-pill soc-pill-info'}>
                {/* A status outside the catalogue is rendered AS IT CAME, never
                    as `undefined`: `CLARITY.md` § 5, and the reason
                    `queue.states` is typed from the union rather than spelt
                    out. The `??` is what a value from a newer server lands on. */}
                {h.statuses[held.status] ?? held.status}
              </span>
            </p>
            <TriageWhen at={held.changed_at} />
            {/* `soc-claim-set` carries no style of its own: it is what names
                this group as the STATUS PICKER, so a claim about it cannot
                accidentally be read over the notes form's own `soc-actions`
                one block down. */}
            <div className="soc-actions soc-claim-set">
              {STATUS_ORDER.map((s) => (
                <button
                  key={s}
                  type="button"
                  // All three are `soc-secondary`; the chosen one is marked by
                  // `aria-pressed`, which the stylesheet reads. `soc-primary`
                  // would fill it with `--accent`, and the accent means
                  // something waits on a human.
                  className="soc-secondary"
                  // The name says what the press DOES, and keeps the visible
                  // word inside it (WCAG 2.2 § 2.5.3). Three buttons on one
                  // screen whose visible words already differ — the extension
                  // is what stops "Closed by hand" reading as a state rather
                  // than as an action.
                  aria-label={h.setTo(h.statuses[s])}
                  aria-pressed={s === held.status}
                  disabled={savingTo !== null}
                  onClick={() => void claim(s)}
                >
                  {savingTo === s ? h.saving : h.statuses[s]}
                </button>
              ))}
            </div>
            {/* One region per answer slot, always in the DOM so it pre-exists
                its first sentence (`CLARITY.md` § 8). */}
            <Announce>
              {saveSaid ? (
                <div className={`soc-banner ${saveSaid.ok ? 'soc-banner-ok' : 'soc-banner-error'}`}>
                  <Icon name={saveSaid.ok ? 'check' : 'alert'} size={16} />
                  <p>{saveSaid.message}</p>
                </div>
              ) : null}
            </Announce>
          </>
        )}
      </div>

      <div className="soc-block">
        <div className="soc-titled">
          <h3>
            <Icon name="book" size={15} /> {h.notesTitle}
          </h3>
          <Explain label={h.notesTitle}>{h.notesNote}</Explain>
        </div>

        {notesUnread !== null ? (
          /*
            THE REFUSAL, WHERE THE LIST WOULD HAVE BEEN. Printing nothing here
            — or an empty list — is the console claiming that nobody has
            worked this case, over a table it could not query. `D31`, and the
            ordinary path on an upgrade: `sql/` runs on a database's first
            start only.
          */
          <div className="soc-banner soc-banner-error">
            <Icon name="alert" size={16} />
            <p>{notesUnread}</p>
          </div>
        ) : notes === null ? (
          <p className="soc-claim-why">{h.notesLoading}</p>
        ) : notes.length === 0 ? (
          <p className="soc-empty">{h.noNotes}</p>
        ) : (
          <>
            <p className="soc-notes-count">{h.notesCount(notes.length)}</p>
            <ul className="soc-notes">
              {notes.map((n) => (
                <li key={n.id}>
                  <p className="soc-note-body">{n.body}</p>
                  {/*
                    THE EXACT MOMENT AND THE RELATIVE ONE, in that order. A
                    note is append-only because it outlives the investigation,
                    and « 131d ago » — measured on the rendered card — is not a
                    record of when anything happened. The relative form stays
                    beside it because it is what tells two notes apart at a
                    glance.

                    The provenance gets a WORD. `created_by` is
                    `console_self_declared` on every row until `S2.1`, and the
                    rule around this line uppercases what it is given, so the
                    identifier read « BY CONSOLE_SELF_DECLARED » — a pipeline
                    identifier shown raw, dressed as a username. A value the
                    catalogue has no word for is rendered as it came.
                  */}
                  <p className="soc-note-meta">
                    <span className="soc-note-at">{stamp(n.created_at)}</span>
                    {' · '}{timeAgo(n.created_at)}
                    {' · '}{h.noteBy(h.provenance[n.created_by] ?? n.created_by)}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}

        {/*
          The form is offered whatever the read did: a table that could not be
          READ may still take a write (the read and the write are two
          statements), and the refusal that comes back names itself. What is
          NOT offered is a control whose refusal is already known — the triage
          buttons above, where `triage === null` is the store saying it is not
          there.
        */}
        <label className="soc-field">
          <span>{h.noteLabel}</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={h.notePlaceholder}
          />
        </label>
        <div className="soc-actions">
          <button
            type="button"
            className="soc-primary"
            disabled={adding || body.trim().length === 0}
            onClick={() => void add()}
          >
            <Icon name="check" size={15} />
            {adding ? h.noteAdding : h.noteAdd}
          </button>
        </div>
        <Announce>
          {addSaid ? (
            <div className={`soc-banner ${addSaid.ok ? 'soc-banner-ok' : 'soc-banner-error'}`}>
              <Icon name={addSaid.ok ? 'check' : 'alert'} size={16} />
              <p>{addSaid.message}</p>
            </div>
          ) : null}
        </Announce>
      </div>
    </section>
  );
}
