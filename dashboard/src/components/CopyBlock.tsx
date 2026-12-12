/**
 * The copy affordance — and the label the screen already printed beside it.
 *
 * ============================================================================
 * WHY THIS MODULE EXISTS
 *
 * Three copies of one component, in three files, each named « Copy » and each
 * copying something different. Measured in jsdom on the mounted screens, with
 * every element hidden from the accessibility tree removed first and the
 * accessible name taken from Testing Library's own computation:
 *
 *     screen                              repeated name   count
 *     Settings → Database                 button :: Copy      2
 *     Settings → MCP, once a token is     button :: Copy      2
 *       generated
 *     Ingestion → Sources                 button :: Copy      3
 *
 * What each press puts on the clipboard is not the same thing twice: the
 * connection string or the `psql` command that applies the schema; the bearer
 * token or the client configuration block; the ingestion endpoint, the install
 * script, or the `ossec.conf` block.
 *
 * The MCP pair is the one with a cost that cannot be undone. That panel's own
 * rule is that the token is shown ONCE and never again, and generating another
 * replaces it — so a reader who hears « Copy, button. Copy, button. » and
 * presses the wrong one has the client config and no way back to the secret.
 *
 * ============================================================================
 * THE REMEDY IS THE OPPOSITE MOVE FROM THE ROW CONTROLS'
 *
 * `CLARITY.md` § 8 asks the control that repeats to name what it acts on, and
 * `repeated-control-names.test.tsx` closed that for controls repeating per
 * ROW, where the name had to be EXTENDED because the row's name sat elsewhere
 * in the row. Here the label already exists, one element away, and is simply
 * not attached: every one of these blocks prints a `.soc-kicker` naming it, or
 * sits inside a fold whose summary does.
 *
 * The visible word STAYS, because WCAG 2.2 § 2.5.3 (Label in Name, level A)
 * asks for the visible label to be contained in the accessible name — so the
 * name is « Copy: <what> », and it follows the button's own text through the
 * two seconds it reads « Copied ». That is what `useCopyControl` returns the
 * WORD as well as the name for: the two come out of one place, so they cannot
 * drift into a 2.5.3 failure.
 *
 * ============================================================================
 * WHAT IT DOES NOT MERGE, AND WHY
 *
 * `McpPanel` draws its own block — `.soc-mcp-block` is a bordered card with a
 * header bar and a `white-space: pre` body, deliberately different from the
 * `.soc-panel-head` + `.soc-log` pair the two settings screens use. Merging it
 * would be a visual change on the install page, which this is not. It takes
 * the HOOK instead, so the clipboard handling, the two-second window and the
 * name are written once even though the markup is not.
 * ============================================================================
 */

import { useState } from 'react';

import { useI18n } from '../i18n/context.tsx';

/**
 * The state and the two strings a copy control needs.
 *
 * `label` is what the clipboard will hold, in the operator's words — the
 * kicker above the block, or the summary of the fold around it.
 */
export function useCopyControl(text: string, label: string): {
  copied: boolean;
  copy: () => Promise<void>;
  /** The word on the button. */
  word: string;
  /** The accessible name: that same word, then what it copies. */
  name: string;
} {
  const { c } = useI18n();
  const [copied, setCopied] = useState(false);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be refused (insecure origin, denied permission).
      // The text is on screen and selectable either way, so this fails quietly
      // rather than throwing an error over a convenience.
      setCopied(false);
    }
  }

  return {
    copied,
    copy,
    word: copied ? c.common.copied : c.common.copy,
    name: copied ? c.common.copiedOf(label) : c.common.copyOf(label),
  };
}

export function CopyBlock({
  text,
  label,
  labelHidden = false,
}: {
  text: string;
  /**
   * Required, and that is the point: an anonymous copy button is the defect
   * this module exists for, so a new call site cannot leave one behind.
   */
  label: string;
  /**
   * The label is announced and not printed.
   *
   * Inside a fold the summary already carries it, and printing it twice would
   * make the fold look like it contains a second thing. The empty span keeps
   * the head's `justify-content: space-between` honest — without it the button
   * slides to the left edge.
   */
  labelHidden?: boolean;
}) {
  const { copy, word, name } = useCopyControl(text, label);
  return (
    <div>
      <div className="soc-panel-head" style={{ marginBottom: 8 }}>
        {labelHidden ? <span /> : <span className="soc-kicker" style={{ margin: 0 }}>{label}</span>}
        <button
          type="button"
          className="soc-secondary"
          style={{ padding: '5px 10px', fontSize: '0.72rem' }}
          aria-label={name}
          onClick={copy}
        >
          {word}
        </button>
      </div>
      <pre className="soc-log">{text}</pre>
    </div>
  );
}
