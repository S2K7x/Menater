/**
 * @vitest-environment jsdom
 */
/**
 * A control that repeats once per row, named after its ACTION.
 *
 * ============================================================================
 * WHAT THIS FILE CLAIMS
 *
 * `CLARITY.md` § 8 already holds the rule, in its own words: *« and when the
 * control repeats per row, the label names the ROW — twenty identical
 * « Delete » buttons name nothing, and one of them is the one that deletes »*.
 * Its one enforcement, `icon-controls.test.tsx`, says in its own header that
 * it covers *« the four screens that render REPEATED ROW CONTROLS — a rules
 * list, the triage queue, an incident card, the trace log »* and that it is
 * *« not a claim about every screen in the console »*. Three other lists
 * render one, and all three were named after the action alone.
 *
 * Measured in Chromium 1243 on this repository's own build, served by
 * `server/static.ts`, with the folds in the state they ship in — accessible
 * names read out of CDP `Accessibility.getFullAXTree` WALKED from the root,
 * never off its flat node list:
 *
 *     screen                     repeated accessible name        count
 *     Settings (all 9 sub-tabs)  button :: "SET IT"                  4
 *     Health                     button :: "Mark as read"            3
 *     Lookup (fold opened)       link   :: "GET A KEY"               6
 *
 * What each of those presses does is NOT the same thing twice:
 *
 *  - the four checklist buttons jump to four different settings sections, and
 *    the checklist is the first thing Settings shows — the screen whose whole
 *    job is to say what is missing before an alert can be triaged;
 *  - the three dismiss buttons acknowledge three different warnings, and a
 *    notice is this console saying something is wrong. Pressing the wrong one
 *    files a warning nobody read;
 *  - the six links open six different third parties.
 *
 * WCAG 2.2 § 4.1.2 is satisfied — every one of them HAS a name, which is what
 * the earlier pass bought. What is not satisfied is the sentence above: a
 * screen reader walking the checklist hears « Set it, button. Set it, button.
 * Set it, button. Set it, button. » and the only way to learn which is which
 * is to press one.
 *
 * ============================================================================
 * THE BOUNDARY, WHICH IS HALF THE FIX
 *
 * The visible word STAYS. WCAG 2.2 § 2.5.3 (Label in Name, level A) requires
 * the visible label's text to be contained in the accessible name, so the
 * remedy is not to replace « Set it » with the row's name — that would trade
 * one level-A failure for another, and it would also put a different word on
 * screen in each row of a list whose rows are meant to be compared. The name
 * is EXTENDED: the visible word, then the row. Two tests claim that side and
 * pass BEFORE and after, on purpose.
 *
 * ============================================================================
 * AND THE SWEEP IS A SUBTRACTION, NOT A LIST
 *
 * The last test is the general guard, and it is written over the RENDERED
 * tree: controls are grouped by the row they sit in, and no accessible name
 * may appear in two different rows of one list. That is the exact shape of the
 * rule, it needs no list of screens, and a fourth list is covered the day
 * somebody writes it — which is the half `icon-controls.test.tsx` could not
 * have: a scope that names the screens that existed when it was written goes
 * stale in silence.
 *
 * It carries what it EXAMINED, because an absence needs a scope: a sweep that
 * walked no list at all would pass over everything.
 *
 * J0.9 wrote the fourth list — the code an operator declared, offered under the
 * Code tab's target field — and this is where it joined, rather than in a new
 * file. That is the whole point of the paragraph above: the sweep had a scope
 * and not a list, so the only thing a new screen owes it is a mount.
 *
 * ============================================================================
 * THE INSTRUMENT
 *
 * Names come from Testing Library's own computation — a `name` matcher is a
 * function, so it is called with the accessible name of every candidate and
 * harvesting them needs no new dependency and no hand-rolled reading of
 * `aria-label`, which would agree with whatever the fix happened to write.
 * It is the same computation `getByRole({ name })` uses, and
 * `icon-controls.test.tsx` already measured it against Chromium's answer on
 * the rules rows.
 * ============================================================================
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { render } from '../vulnpipe/test-utils.tsx';
import { SetupChecklist } from './SettingsSetup.tsx';
import { NoticeList, type Notice } from './Notices.tsx';
import { IntelPanel } from './IntelPanel.tsx';
import { ScanLauncher } from '../vulnpipe/components/ScanLauncher.tsx';
import type { IntelProvider } from '../lib/types.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  try { window.localStorage.clear(); } catch { /* storage disabled */ }
});

/* ==========================================================================
 * The instrument
 * ========================================================================== */

/**
 * Every button and link under `root`, with the accessible name Testing
 * Library computes for it.
 *
 * The matcher always answers `false`, so the query returns nothing: what it is
 * called for is the side effect of being handed each candidate's name.
 */
function namedControls(root: HTMLElement): Array<{ el: HTMLElement; name: string }> {
  const found: Array<{ el: HTMLElement; name: string }> = [];
  const scope = within(root);
  for (const role of ['button', 'link'] as const) {
    scope.queryAllByRole(role, {
      name: (accessibleName, element) => {
        found.push({ el: element as HTMLElement, name: accessibleName });
        return false;
      },
    });
  }
  return found;
}

/* ==========================================================================
 * Fixtures
 * ========================================================================== */

const PROVIDERS: IntelProvider[] = [
  {
    id: 'abuseipdb', label: 'AbuseIPDB', kinds: ['ipv4'], env: 'ABUSEIPDB_APIKEY',
    configured: false, signup: 'https://www.abuseipdb.com/account/api',
    purpose: 'Community abuse reports.', ttl_hours: 6,
  },
  {
    id: 'shodan', label: 'Shodan', kinds: ['ipv4'], env: 'SHODAN_APIKEY',
    configured: false, signup: 'https://account.shodan.io/',
    purpose: 'What this host exposes to the Internet.', ttl_hours: 12,
  },
  {
    id: 'virustotal', label: 'VirusTotal', kinds: ['ipv4'], env: 'VIRUSTOTAL_APIKEY',
    configured: false, signup: 'https://www.virustotal.com/gui/my-apikey',
    purpose: "Seventy-odd engines' verdict.", ttl_hours: 6,
  },
];

/** Stubs the only request the panel makes on mount. */
function stubProviders(providers: IntelProvider[]): void {
  vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
    const u = String(url);
    if (u.includes('/api/intel/providers')) {
      return new Response(JSON.stringify({ providers, kinds: ['ipv4'] }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }));
}

const NOTICES: Notice[] = [
  { scope: 'health.finding', tone: 'error' as const,
    text: 'At least one case was handled with no audit row: a decision made without a trace.' },
  { scope: 'health.finding', tone: 'error' as const,
    text: 'The model was unreachable on at least one case: a fallback verdict was recorded.' },
  { scope: 'health.finding', tone: 'error' as const,
    text: 'Replay required — traces were lost. The Tracking tab lists them.' },
];

const ALL_MISSING = { secret: false, mode: false, model: false, source: false };

/* ==========================================================================
 * 1. The three defects
 * ========================================================================== */

describe('the setup checklist', () => {
  it('says which row each “Set it” acts on', () => {
    const { container } = render(<SetupChecklist state={ALL_MISSING} onGoTo={() => {}} />);
    const list = container.querySelector('.soc-setup-list') as HTMLElement;
    expect(list).toBeTruthy();

    // The four rows an install with nothing configured shows. Taken off the
    // RENDERED rows rather than listed, so a fifth checklist item is covered.
    const rows = [...list.querySelectorAll('li')];
    const withButton = rows.filter((r) => namedControls(r as HTMLElement).length > 0);
    expect(withButton.length).toBe(4);

    for (const row of withButton) {
      const label = (row.querySelector('.soc-setup-text b') as HTMLElement).textContent!.trim();
      const [control] = namedControls(row as HTMLElement);
      expect(
        control.name,
        `the button on the “${label}” row is named “${control.name}”`,
      ).toContain(label);
    }
  });
});

describe('an acknowledgeable notice', () => {
  it('says which notice its dismiss button files', () => {
    const { container } = render(<NoticeList notices={NOTICES} />);
    const banners = [...container.querySelectorAll('.soc-banner')];
    expect(banners.length).toBe(NOTICES.length);

    // Read against the DATA and not against the banner's own text: a notice
    // with a `title` renders it and the text as one run, so comparing against
    // `p.textContent` would ask the name to contain a string the component
    // never had — and the three findings this fixture carries have no title,
    // which is exactly the shape that would hide it.
    banners.forEach((banner, i) => {
      const what = NOTICES[i].title ?? NOTICES[i].text;
      const [control] = namedControls(banner as HTMLElement);
      expect(control, 'every notice carries a dismiss button').toBeTruthy();
      expect(
        control.name,
        `the dismiss button of “${what.slice(0, 40)}…” is named “${control.name}”`,
      ).toContain(what);
    });
  });

  it('says which notice it is putting back, once acknowledged', async () => {
    // The same button, the other way round. `markUnread` is reachable only
    // from the acknowledged view, so a sweep of the arrival state cannot see
    // it — and it is one of the two names this fix added.
    const user = userEvent.setup();
    const { container } = render(<NoticeList notices={NOTICES} />);

    await user.click(within(container.querySelectorAll('.soc-banner')[0] as HTMLElement)
      .getByRole('button'));
    await user.click(screen.getByRole('button', { name: /acknowledged — show/i }));

    const banners = [...container.querySelectorAll('.soc-banner')];
    const names = banners.map((b) => namedControls(b as HTMLElement).map((c) => c.name)).flat();
    expect(new Set(names).size, `two notices share a control name: ${names.join(' / ')}`)
      .toBe(banners.length);
    expect(names.some((n) => n.startsWith('Mark as unread: '))).toBe(true);
  });
});

describe('the threat-intel source catalogue', () => {
  it('says which source each “Get a key” leads to', async () => {
    stubProviders(PROVIDERS);
    render(<IntelPanel />);

    // Nothing is configured, so coverage is zero and the fold opens itself.
    await waitFor(() => expect(screen.getByText('AbuseIPDB')).toBeTruthy());
    await act(async () => {});

    const list = document.querySelector('.soc-intel-providers') as HTMLElement;
    expect(list).toBeTruthy();

    for (const row of [...list.querySelectorAll('li')]) {
      const label = (row.querySelector('b') as HTMLElement).textContent!.trim();
      const [control] = namedControls(row as HTMLElement);
      expect(control, `“${label}” offers no key link`).toBeTruthy();
      expect(
        control.name,
        `the link on the “${label}” row is named “${control.name}”`,
      ).toContain(label);
    }
  });
});

/* ==========================================================================
 * 2. The subtraction — derived, so a fourth list is covered
 * ========================================================================== */

describe('every list this console renders', () => {
  it('never gives two rows of one list the same control name', async () => {
    stubProviders(PROVIDERS);
    const mounts: Array<{ screen: string; root: HTMLElement }> = [];

    mounts.push({
      screen: 'Settings — setup checklist',
      root: render(<SetupChecklist state={ALL_MISSING} onGoTo={() => {}} />).container,
    });
    mounts.push({
      screen: 'Health — acknowledgeable notices',
      root: render(<NoticeList notices={NOTICES} />).container,
    });
    const intel = render(<IntelPanel />);
    await waitFor(() => expect(screen.getByText('AbuseIPDB')).toBeTruthy());
    await act(async () => {});
    mounts.push({ screen: 'Lookup — source catalogue', root: intel.container });
    mounts.push({
      screen: 'Code — the code this team declared (J0.9)',
      root: render(
        <ScanLauncher
          onLaunch={() => {}}
          declared={{
            entries: [
              { service: 'Billing API', identifiers: ['web-01'], repository: '/srv/src/billing-api' },
              { service: 'Orders API', identifiers: ['web-02'], repository: '/srv/src/orders-api' },
              { service: 'Checkout', identifiers: ['edge-01'], repository: '/srv/src/checkout' },
            ],
            error: null,
          }}
        />,
      ).container,
    });

    // A row is what a list repeats: a list item, a table row, or a notice
    // banner. The CONTAINER is the row's parent, so two controls in two
    // different lists that happen to share a word are not a finding.
    const ROWS = 'li, tr, .soc-banner';
    const offenders: string[] = [];
    let listsExamined = 0;
    let rowsExamined = 0;

    for (const { screen: name, root } of mounts) {
      const containers = new Set<HTMLElement>();
      for (const row of root.querySelectorAll(ROWS)) {
        if (row.parentElement) containers.add(row.parentElement as HTMLElement);
      }
      for (const container of containers) {
        const rows = [...container.children].filter((c) => c.matches(ROWS)) as HTMLElement[];
        const perRow = rows.map((r) => namedControls(r).map((c) => c.name));
        if (rows.filter((_, i) => perRow[i].length > 0).length < 2) continue;
        listsExamined += 1;
        rowsExamined += rows.length;
        const seen = new Map<string, number>();
        perRow.forEach((names, i) => {
          for (const n of new Set(names)) {
            if (seen.has(n)) {
              offenders.push(
                `${name}: “${n}” names the control of row ${seen.get(n)! + 1} AND of row ${i + 1}`,
              );
            } else {
              seen.set(n, i);
            }
          }
        });
      }
    }

    // An absence needs a scope: say what was walked, or this passes over
    // nothing at all.
    // The MEASURED counts, not a loose floor: the three mounts this file was
    // written with already walk 4 lists and 14 rows, so a floor of 4 is also
    // satisfied by a fourth mount that was deleted — measured, as the mutation
    // that drops J0.9's list and left this green. `>=` still absorbs a screen
    // that GAINS a row; a screen that loses one is when somebody should look.
    expect(listsExamined, 'no list was examined — the sweep found nothing to walk')
      .toBeGreaterThanOrEqual(5);
    expect(rowsExamined).toBeGreaterThanOrEqual(17);
    expect(offenders.join('\n')).toBe('');
  });
});

/* ==========================================================================
 * 3. The boundary — these two pass BEFORE the fix as well as after
 * ========================================================================== */

describe('the visible word', () => {
  it('survives in every extended name — WCAG 2.2 § 2.5.3', async () => {
    stubProviders(PROVIDERS);

    const checklist = render(<SetupChecklist state={ALL_MISSING} onGoTo={() => {}} />);
    for (const { el, name } of namedControls(checklist.container)) {
      const visible = (el.textContent || '').trim();
      if (visible === '') continue; // icon-only: nothing to contain
      expect(name.toLowerCase(), `“${visible}” is not in “${name}”`)
        .toContain(visible.toLowerCase());
    }

    render(<IntelPanel />);
    await waitFor(() => expect(screen.getByText('AbuseIPDB')).toBeTruthy());
    await act(async () => {});
    const list = document.querySelector('.soc-intel-providers') as HTMLElement;
    for (const { el, name } of namedControls(list)) {
      const visible = (el.textContent || '').trim();
      if (visible === '') continue;
      expect(name.toLowerCase(), `“${visible}” is not in “${name}”`)
        .toContain(visible.toLowerCase());
    }
  });

  it('is not bought by giving the decoration a title', () => {
    // The plausible wrong fix for the neighbouring family, refused once
    // already: a `title` on an `Icon` is announced BESIDE the word it
    // decorates. Nothing here may introduce one.
    const { container } = render(<SetupChecklist state={ALL_MISSING} onGoTo={() => {}} />);
    expect(container.querySelectorAll('svg[title], svg > title').length).toBe(0);
  });
});
