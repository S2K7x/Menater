/**
 * What the pipeline is allowed to DO, and the one way back.
 *
 * ============================================================================
 * A5 — THE KILL SWITCH, AND WHY IT IS ALSO A SENTENCE
 *
 * `ROADMAP` § 5 asks for *"one button that puts the whole pipeline back into
 * shadow mode"*, and specifies the mechanism rather than the place: **it writes
 * `variables['pipeline.shadowMode']` and nothing else**. That emphasis is
 * C0.49's: a Settings checkbox looked exactly like this control, wrote a config
 * block the engine never read, and answered 200 to an operator trying to stop a
 * console that was acting. *A kill switch with its own store is not a kill
 * switch.*
 *
 * The control that works has always been the variables editor on Ingestion ->
 * Pipeline, which is the right store and four presses plus a scroll away from
 * the queue. What was missing is not a second store — it is REACH: this screen
 * could not say the pipeline was acting, so the moment you notice a containment
 * that should not have happened, nothing on the screen you are looking at says
 * so and nothing on it stops it.
 *
 * ============================================================================
 * FOUR DECISIONS, AND THREE OF THEM ARE REFUSALS
 *
 *  1. IT IS ONE-WAY. The button exists only while the pipeline is live and it
 *     only ever writes `true`. A toggle here would let one press on the triage
 *     queue put a console into production — the opposite of a kill switch.
 *     Leaving watch-only mode stays where C0.49 left it: in the variables
 *     editor, behind its warning banner, next to the per-variable help saying
 *     to measure human disagreement over fifty alerts first.
 *
 *  2. NO CONFIRMATION. Restoring watch-only is the SAFE direction — it stops
 *     irreversible actions and executes nothing — and a confirmation dialog on
 *     a safety control adds a step at the worst possible moment. The dangerous
 *     direction is the one that keeps its friction.
 *
 *  3. IT RE-READS BEFORE IT ANSWERS. `PUT /api/workflows/variables` invalidates
 *     the snapshot, but the browser is still holding the one it polled: saying
 *     « watch-only restored » above a banner that still says the pipeline acts
 *     is a screen contradicting itself. So the forced read is awaited and the
 *     answer comes after it.
 *
 *  4. THE STATEMENT IS NOT ANNOUNCED, THE ANSWER IS. `CLARITY.md` § 4: the
 *     console re-renders on every poll, so a live region around a standing
 *     condition reads it out at every refresh for as long as the install is
 *     live. The answer to a press is the opposite case — the banner it was in
 *     disappears, so without a region that press is answered by silence.
 * ============================================================================
 */

import { useState } from 'react';

import { useI18n } from '../i18n/context.tsx';
import { api } from '../lib/api.ts';
import { Icon } from './Icon.tsx';
import { Announce } from './Guidance.tsx';

/** How long the confirmation stays before the screen goes quiet again. */
const ANSWER_MS = 6000;

export function PipelineAuthority({
  shadowMode,
  onChanged,
}: {
  /** As the snapshot reports it: `false` means approved actions are executed. */
  shadowMode: boolean;
  /**
   * Re-read the console's state. Resolves when the new snapshot is in.
   *
   * It may not REJECT, and nothing here catches it: `App.load` is the one
   * caller and it absorbs its own failure, putting the named reason on screen
   * itself. A catch here would be a guard for a state that cannot occur, and
   * the alternative — swallowing it — is the silence this console refuses.
   */
  onChanged: () => Promise<void>;
}) {
  const { c } = useI18n();
  const t = c.pipelineMode;
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);

  async function restore() {
    setBusy(true);
    setAnswer(null);
    try {
      // THE WHOLE PATCH, AND THE ROADMAP'S OWN WORDING. Not the variables
      // editor's draft: a button pressed to stop a console must not save
      // whatever else somebody had typed on another screen.
      await api.saveVariables({ 'pipeline.shadowMode': true });
    } catch (err) {
      // A refused write names what STILL HOLDS before it names the cause: the
      // pipeline is still executing approved actions, which is the fact
      // somebody has to act on. `RulesPage.toggle()` discarded this failure
      // entirely for its whole life.
      setAnswer({
        ok: false,
        text: t.restoreFailed(err instanceof Error ? err.message : String(err)),
      });
      setBusy(false);
      return;
    }
    await onChanged();
    setAnswer({ ok: true, text: t.restored });
    setBusy(false);
    // The answer is transient: it belongs to the press, and a sentence that
    // outlives its moment becomes one more standing line on a screen whose
    // standing lines all mean something.
    window.setTimeout(() => setAnswer(null), ANSWER_MS);
  }

  return (
    <>
      {shadowMode ? null : (
        <div className="soc-banner soc-banner-warn soc-live-banner">
          <Icon name="alert" size={16} />
          <div className="soc-live-said">
            <strong>{t.liveTitle}</strong>
            <p>{t.liveText}</p>
          </div>
          {/*
            `soc-secondary` AND NOT `soc-primary`: the accent designates one
            thing per screen and on this one it is already taken — « n alerts
            are waiting for you », in the stat bar immediately below. Rule 4 of
            `styles.css`.
          */}
          <button
            type="button"
            className="soc-secondary soc-live-action"
            disabled={busy}
            onClick={() => void restore()}
          >
            <Icon name="shield" size={14} />
            {busy ? t.restoring : t.restore}
          </button>
        </div>
      )}
      <Announce>
        {answer === null ? null : answer.ok ? (
          /* Green is REQUESTED here, never automatic: this is good news about
             something that was just done, which is the one case `.soc-quiet-ok`
             exists for. */
          <p className="soc-quiet soc-quiet-ok">
            <Icon name="check" size={15} />
            {answer.text}
          </p>
        ) : (
          <div className="soc-banner soc-banner-error">
            <Icon name="alert" size={16} />
            <p>{answer.text}</p>
          </div>
        )}
      </Announce>
    </>
  );
}
