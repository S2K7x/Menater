/**
 * What a screen reader would be handed: every control, with its name.
 *
 * Test-only. No production module imports it, and none should — it exists so
 * that the two sweeps claiming `CLARITY.md` § 8's naming rule
 * (`repeated-control-names.test.tsx`, over the rows of one list, and
 * `duplicate-control-names.test.tsx`, over a whole screen) read the DOM
 * through one instrument. Two copies of a ruler is how two answers to one
 * question start disagreeing, which is this repository's most expensive
 * recurring shape.
 *
 * ============================================================================
 * THE NAME COMES FROM TESTING LIBRARY, NOT FROM A HAND-ROLLED READ
 *
 * A `name` matcher may be a FUNCTION, so it is called with the accessible name
 * of every candidate — which is the same computation `getByRole({ name })`
 * uses, and the one `icon-controls.test.tsx` already measured against
 * Chromium's answer on the rules rows. Reading `aria-label` by hand would
 * agree with whatever a fix happened to write, and a DOM approximation has
 * already flagged six links Chromium names perfectly.
 *
 * ============================================================================
 * AND THE FILTER ORDER IS WHY THERE IS AN `isInaccessible` CALL IN HERE
 *
 * Harvesting through the matcher gets MORE elements than the same query
 * returns. Read in `@testing-library/dom@10.4.1`
 * (`dist/queries/role.js`): `queryAllByRole` applies the `name` filter at line
 * 168 and the `hidden` filter at line 184 — so by the time anything is
 * excluded for being hidden from the accessibility tree, the matcher has
 * already been handed it. Probed on a fixture of two `role="tabpanel"`
 * siblings, one `hidden`, each holding one button: the query returns **1**,
 * `isInaccessible` answers `[true, false]`, and the matcher is called **2**
 * times.
 *
 * That is not a footnote on this product. `SettingsPage` keeps all nine
 * sub-sections MOUNTED and hides eight of them — deliberately, so a
 * half-filled field survives a round trip — so an unfiltered harvest reads
 * every sub-tab as the same screen: measured, **22 controls on all eight**,
 * against 2 to 10 once what is hidden is removed. A sweep for duplicate names
 * would then report the whole settings page as one screen and call four
 * unrelated controls a finding.
 *
 * One thing jsdom cannot give, stated rather than implied: it renders the body
 * of a CLOSED `<details>` like any other element, where Chromium leaves it out
 * of the accessibility tree. So a control inside a closed fold is harvested
 * here and not by a browser. That is the direction to prefer — a fold is one
 * click from open, and a name that is ambiguous once opened is ambiguous.
 * ============================================================================
 */

import { within } from '@testing-library/react';
import { isInaccessible } from '@testing-library/dom';

export interface NamedControl {
  el: HTMLElement;
  name: string;
}

/**
 * Every button and link under `root` that a screen reader would reach, with
 * the accessible name Testing Library computes for it.
 *
 * The matcher always answers `false`, so the query itself returns nothing:
 * what it is called for is the side effect of being handed each candidate.
 */
export function namedControls(root: HTMLElement): NamedControl[] {
  const found: NamedControl[] = [];
  const scope = within(root);
  for (const role of ['button', 'link'] as const) {
    scope.queryAllByRole(role, {
      name: (accessibleName, element) => {
        const el = element as HTMLElement;
        if (!isInaccessible(el)) found.push({ el, name: accessibleName });
        return false;
      },
    });
  }
  return found;
}
