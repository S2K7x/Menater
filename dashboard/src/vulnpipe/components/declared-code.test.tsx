/**
 * @vitest-environment jsdom
 */
/**
 * J0.9 — the code this team declared, offered where a scan is started.
 *
 * ============================================================================
 * THE HOLE, MEASURED BEFORE A LINE WAS WRITTEN
 *
 * A service inventory of three entries — accepted by the server's own
 * `normalizeInventory`, so a table this product would really store — and
 * `GET /api/settings` serving it, which it has done since J0.3. The rendered
 * Code tab named **0 of the 3**, and `api.settings()` was called **0 times**:
 * the launcher asked for a path in a free-text box and the one list of paths
 * this console holds was never read.
 *
 * The only way the inventory reached that box was THROUGH AN ALERT. `analyse`
 * in `App.tsx` is the single writer of `codePrefill`, and it is called from an
 * incident card — so a team that filled the table in, as J0.3 asks, and has no
 * alert yet about the machine in question could not reach their own declared
 * code from the screen that scans code.
 *
 * ============================================================================
 * WHAT THESE CLAIMS ARE ABOUT, AND WHICH OF THEM ARE REFUSALS
 *
 *  1. The list names every entry, and pressing one fills the box with the
 *     repository CHARACTER FOR CHARACTER. That is the claim with teeth:
 *     `classifyTarget` tests the disk first and resolves a relative path
 *     against the service's own working directory, so a target that arrives
 *     re-cased or shortened reaches a different directory that exists, with no
 *     error anywhere — the defect `ScanState.launchedTarget` was added for.
 *  2. It launches NOTHING. J0.3's rule: the jump fills a field in and stops,
 *     because a scan is spent money and a human's press.
 *  3. The form tab moves only where the VALUE decides it — an `http(s)`
 *     address is the github form and nothing else is anything in particular.
 *  4. An empty table renders nothing at all. Passes before and after on
 *     purpose: announcing "you have declared no code" on every install that
 *     never uses the inventory is noise, not information.
 *  5. A read that did not answer is SAID, with the server's own reason, and is
 *     never collapsed into an empty table — `catalogue-unread.test.ts`'s rule,
 *     carried into the half whose corpus that sweep does not cover.
 *  6. `App.tsx` reads the table when the Code tab is opened and not before,
 *     because the Code tab and the Guide are deferred precisely because most
 *     operators never open them.
 *
 * jsdom applies no stylesheet, so the two things that are properties of the
 * SHEET — a value that keeps its spelling, and a value that may break — are
 * asserted over `styles.css` and paired with the class on the rendered
 * element. The pixels are in the pull request.
 * ============================================================================
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { render } from '../test-utils.tsx';
import { I18nProvider } from '../../i18n/context.tsx';
import { DEFAULT_LOCALE, dictionary } from '../../i18n/dictionary.ts';
import { ThemeProvider } from '../../theme/context.tsx';
import { api, ApiError, AuthRequiredError } from '../../lib/api.ts';
import { normalizeInventory } from '../../../server/inventory.ts';
import type { DeclaredCode } from '../../lib/types.ts';
import { App } from '../../App.tsx';
import { VulnPipeSection } from '../VulnPipeSection.tsx';
import { ScanLauncher } from './ScanLauncher.tsx';
import { resetPreferences } from '../lib/preferences.ts';

afterEach(() => {
  cleanup();
  resetPreferences();
  vi.restoreAllMocks();
  window.location.hash = '';
});

const t = dictionary(DEFAULT_LOCALE);

/**
 * A table the SERVER would accept, and one entry of it spelled awkwardly on
 * purpose: mixed case and a capitalised segment, because the whole risk of
 * this feature is a path that arrives looking tidier than it was typed.
 */
const ENTRIES = [
  { service: 'Billing API', identifiers: ['web-01', '10.12.4.31'], repository: '/SRV/src/Billing-API' },
  { service: 'Orders API', identifiers: ['web-02'], repository: '/srv/src/orders-api' },
  {
    service: 'Checkout',
    identifiers: ['edge-01'],
    repository: 'https://github.example.com/acme-internal/checkout-service-backend',
  },
];

const declared = (over: Partial<DeclaredCode> = {}): DeclaredCode =>
  ({ entries: ENTRIES, error: null, ...over });

/** The launcher's one target field, by its id rather than by its question. */
const targetField = (): HTMLInputElement =>
  document.querySelector('#vp-target') as HTMLInputElement;

const picks = (): HTMLButtonElement[] =>
  [...document.querySelectorAll<HTMLButtonElement>('.vp-declared-item')];

/**
 * The list is behind a fold, so a test that reads it opens the fold.
 *
 * The CLOSED state is a claim of its own and it is made below: a `<details>`
 * nobody opened keeps its content out of the accessibility tree, which is
 * right for a disclosure and is why the REFUSAL is never inside one.
 */
const openFold = () => {
  const fold = document.querySelector('.vp-declared details') as HTMLDetailsElement | null;
  if (fold !== null) fold.open = true;
};

const selectedTab = (): string | null => {
  const tab = document.querySelector('.vp-target-tabs [aria-selected="true"]');
  return tab === null ? null : (tab.textContent ?? '').trim();
};

/* ==========================================================================
 * 1. The list, and the string it hands over
 * ========================================================================== */

describe('the code an operator declared', () => {
  it('is a table the server itself accepts', () => {
    // Or the measurement below would be about a fixture, not about this
    // product: `normalizeInventory` is the door every stored entry goes
    // through, duplicate identifiers and all.
    const { problems, entries } = normalizeInventory(ENTRIES);
    expect(problems).toEqual([]);
    expect(entries).toHaveLength(3);
  });

  it('is named on the screen where a scan starts, every entry of it', () => {
    render(<ScanLauncher onLaunch={() => {}} declared={declared()} />);
    openFold();
    for (const entry of ENTRIES) {
      expect(screen.getByText(entry.service), entry.service).toBeTruthy();
      expect(screen.getByText(entry.repository), entry.repository).toBeTruthy();
    }
    expect(picks()).toHaveLength(3);
  });

  it('fills the box with the repository character for character', async () => {
    const user = userEvent.setup();
    render(<ScanLauncher onLaunch={() => {}} declared={declared()} />);
    openFold();
    await user.click(picks()[0]);
    // Not trimmed, not lower-cased, not shortened to its last two segments.
    expect(targetField().value).toBe('/SRV/src/Billing-API');
  });

  it('launches nothing — J0.3: the press fills a field and stops', async () => {
    const launched: unknown[] = [];
    const user = userEvent.setup();
    render(<ScanLauncher onLaunch={(input) => launched.push(input)} declared={declared()} />);
    openFold();
    await user.click(picks()[1]);
    expect(launched).toEqual([]);
    expect(targetField().value).toBe('/srv/src/orders-api');
  });

  it('is offered through the whole section, not only the form in isolation', async () => {
    const user = userEvent.setup();
    render(<VulnPipeSection declared={declared()} />);
    openFold();
    await user.click(picks()[2]);
    expect(targetField().value).toBe(
      'https://github.example.com/acme-internal/checkout-service-backend',
    );
  });

  it('is disabled while a scan is being estimated or run', () => {
    render(<ScanLauncher onLaunch={() => {}} declared={declared()} busy />);
    openFold();
    expect(picks().every((b) => b.disabled)).toBe(true);
    expect(picks()).toHaveLength(3);
  });
});

/* ==========================================================================
 * 1 bis. The fold, and the one thing that must never be inside it
 * ========================================================================== */

describe('the fold the list sits behind', () => {
  /**
   * `normalizeInventory` accepts 200 entries, and measured on the real console
   * that list runs to 4,893 px at 1280 px and 19,483 px at 375 — the launcher
   * from 740 px to 5,492. The submit button is what this page is for, so the
   * list is behind a disclosure and the SUMMARY is what announces it.
   */
  it('is closed on arrival, and says how much is behind it', () => {
    render(<ScanLauncher onLaunch={() => {}} declared={declared()} />);
    const fold = document.querySelector('.vp-declared details') as HTMLDetailsElement;
    expect(fold).toBeTruthy();
    expect(fold.open).toBe(false);
    const summary = fold.querySelector('summary') as HTMLElement;
    expect(summary.textContent).toContain(t.launcher.declaredTitle);
    // A capability nothing announces does not exist for whoever does not know
    // it is there, so the count has to be readable without opening anything.
    expect(summary.textContent).toContain('3 services');
  });

  it('counts one service in the singular', () => {
    render(
      <ScanLauncher onLaunch={() => {}} declared={declared({ entries: [ENTRIES[0]] })} />,
    );
    const summary = document.querySelector('.vp-declared summary') as HTMLElement;
    expect(summary.textContent).toContain('1 service');
    expect(summary.textContent).not.toContain('1 services');
  });

  /**
   * AND THE REFUSAL IS NOT IN IT. `CLARITY.md` § 3: a failure never folds —
   * and a closed `<details>` keeps its content out of the accessibility tree
   * altogether, so a sentence filed in there is a sentence a screen reader
   * cannot reach. Right for a list of controls, wrong for the reason the list
   * is missing.
   */
  it('does not hold the reason the table could not be read', () => {
    // BOTH AT ONCE, which is what makes the claim non-vacuous. `App.tsx` sets
    // one or the other — a refused read carries no entries — so with an empty
    // list the fold does not exist and "the notice is not inside it" is true of
    // a fold that is not there. A caller may hand the form both, and then the
    // position of the notice is the whole claim.
    render(
      <ScanLauncher
        onLaunch={() => {}}
        declared={{ entries: ENTRIES, error: 'Database (rules): connect ECONNREFUSED' }}
      />,
    );
    expect(document.querySelector('.vp-declared details')).toBeTruthy();
    // EVERY notice, not the first one: a `querySelector` here would be
    // satisfied by the one outside the fold while a second sat inside it —
    // which is exactly the mutation that survived the first pass.
    const notes = [...document.querySelectorAll('.vp-notice')];
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.filter((n) => n.closest('details') !== null)).toEqual([]);
  });
});

/* ==========================================================================
 * 2. The form tab, which moves only where the value decides it
 * ========================================================================== */

describe('the target form', () => {
  it('becomes the repository form when the value is an address', async () => {
    const user = userEvent.setup();
    render(<ScanLauncher onLaunch={() => {}} declared={declared()} />);
    openFold();
    expect(selectedTab()).toBe(t.launcher.tabs.directory);
    await user.click(picks()[2]);
    expect(selectedTab()).toBe(t.launcher.tabs.github);
  });

  it('leaves the repository form when the value is a path', async () => {
    const user = userEvent.setup();
    render(<ScanLauncher onLaunch={() => {}} declared={declared()} defaultKind="github" />);
    openFold();
    expect(selectedTab()).toBe(t.launcher.tabs.github);
    await user.click(picks()[1]);
    // The one case where staying would describe the value as something it is
    // not: a path is not an address.
    expect(selectedTab()).toBe(t.launcher.tabs.directory);
  });

  /**
   * THE BOUNDARY, and it is a refusal to guess. A path is a file or a folder
   * and nothing in the string says which; the server recognises the form on
   * its own and the tabs constrain nothing, so somebody who chose "a single
   * file" keeps it. Reaching for `directory` here would be § 8's invented
   * default on the screen that decides which code gets read.
   */
  it('does not guess between a file and a folder', async () => {
    const user = userEvent.setup();
    render(<ScanLauncher onLaunch={() => {}} declared={declared()} defaultKind="file" />);
    openFold();
    await user.click(picks()[1]);
    expect(selectedTab()).toBe(t.launcher.tabs.file);
    expect(targetField().value).toBe('/srv/src/orders-api');
  });
});

/* ==========================================================================
 * 3. An empty table, and a table that could not be read
 * ========================================================================== */

describe('a table with nothing in it', () => {
  /**
   * PASSES BEFORE THIS CHANGE AS WELL AS AFTER. The launcher of an install
   * that never uses the inventory must be the launcher it was.
   */
  it('says nothing at all', () => {
    render(<ScanLauncher onLaunch={() => {}} declared={declared({ entries: [] })} />);
    expect(picks()).toHaveLength(0);
    expect(document.querySelector('.vp-declared')).toBeNull();
    expect(document.body.textContent).not.toContain(t.launcher.declaredTitle);
  });

  it('says nothing when nobody handed the form a table either', () => {
    render(<ScanLauncher onLaunch={() => {}} />);
    expect(document.querySelector('.vp-declared')).toBeNull();
    expect(document.querySelector('.vp-notice')).toBeNull();
  });
});

describe('a table the console could not read', () => {
  const REFUSED = 'Database (rules): connect ECONNREFUSED 127.0.0.1:5432';

  it('says so where the list would have been, and carries the reason', () => {
    render(
      <ScanLauncher onLaunch={() => {}} declared={{ entries: [], error: REFUSED }} />,
    );
    const note = document.querySelector('.vp-notice');
    expect(note).toBeTruthy();
    expect(note!.textContent).toContain(REFUSED);
    // And it is not rendered as a table with nothing in it.
    expect(note!.textContent).toContain('could not be read');
    expect(picks()).toHaveLength(0);
  });

  it('is a different screen from an empty table', () => {
    const { container: unread } = render(
      <ScanLauncher onLaunch={() => {}} declared={{ entries: [], error: REFUSED }} />,
    );
    const said = unread.textContent ?? '';
    cleanup();
    const { container: empty } = render(
      <ScanLauncher onLaunch={() => {}} declared={declared({ entries: [] })} />,
    );
    expect(said).not.toBe(empty.textContent ?? '');
  });

  /**
   * A standing condition, so NOT in a live region: this console re-renders on
   * every poll and a permanent announcement is the permanent alarm the
   * `diagnostic_probe` rule already refuses.
   */
  it('is not announced', () => {
    render(
      <ScanLauncher onLaunch={() => {}} declared={{ entries: [], error: REFUSED }} />,
    );
    const note = document.querySelector('.vp-notice') as HTMLElement;
    expect(note.closest('[aria-live]')).toBeNull();
    expect(note.getAttribute('aria-live')).toBeNull();
  });
});

/* ==========================================================================
 * 4. The two properties that belong to the stylesheet
 * ========================================================================== */

describe('the repository, which is a value and not prose', () => {
  const sheet = readFileSync(join(import.meta.dirname, '..', 'styles.css'), 'utf8');
  const rule = (selector: string): string => {
    const at = sheet.indexOf(`${selector} {`);
    expect(at, `${selector} declares nothing`).toBeGreaterThan(-1);
    return sheet.slice(at, sheet.indexOf('}', at));
  };

  it('is rendered in the element the sheet dresses', () => {
    render(<ScanLauncher onLaunch={() => {}} declared={declared()} />);
    openFold();
    const repo = screen.getByText('/SRV/src/Billing-API');
    expect(repo.className).toBe('vp-declared-repo');
  });

  /**
   * `.vp-embed h1, h2, h3` sets `text-transform: uppercase`, and this sheet
   * gives its block labels capitals too. A repository path is case-sensitive
   * everywhere it is used — and Chromium computes an accessible name from
   * RENDERED text, so a re-cased value is also the value a screen reader
   * dictates. Third element in this product to need this said out loud.
   */
  it('keeps its spelling', () => {
    expect(rule('.vp-declared-repo')).toContain('text-transform: none');
  });

  /**
   * AND IT MAY BREAK, which is the declaration that was measured to matter. A
   * repository URL is not one unbreakable token — UAX #14 breaks after `/` and
   * `-` — but a long SEGMENT is, and the inventory's field takes 400
   * characters: with `/srv/` + 60 characters, measured on the real console at a
   * 320px viewport, the document is **530px** with no `overflow-wrap` and
   * **320px** with it.
   *
   * The SPELLING is not asserted, because `anywhere` and `break-word` measure
   * the same on this element and a test claiming otherwise would be vouching
   * for a measurement it does not have. What is asserted is that a break is
   * declared at all.
   */
  it('may break, which is what keeps the page off its own right-hand edge', () => {
    expect(rule('.vp-declared-repo')).toMatch(/overflow-wrap:\s*(anywhere|break-word|break-all)/);
  });

  /**
   * And the row stays inside its own track. This one is NOT about the document
   * width — with the break present, 320px holds either way — it is about the
   * item's own box: measured, the longest row is 266px wide in a 262px track
   * and overhangs the list by 4px, one button out of line in a column of
   * three. A guard looks redundant when you measure the thing it does not
   * protect.
   */
  it('keeps the longest row inside its track', () => {
    expect(rule('.vp-declared-list > li')).toContain('min-width: 0');
    expect(rule('.vp-declared-item')).toContain('min-width: 0');
  });
});

/* ==========================================================================
 * 5. When the console reads the table
 * ========================================================================== */

describe('App.tsx', () => {
  const mountConsole = () => {
    vi.spyOn(api, 'authStatus').mockResolvedValue({
      enabled: false,
      password_set: false,
      authenticated: true,
    });
    vi.spyOn(api, 'snapshot').mockRejectedValue(new ApiError('No pipeline in this test.'));
    const read = vi.spyOn(api, 'settings').mockResolvedValue({
      settings: { inventory: { entries: ENTRIES } },
      connection_string: '',
    } as never);
    render(
      <ThemeProvider>
        <I18nProvider initialLocale={DEFAULT_LOCALE}>
          <App />
        </I18nProvider>
      </ThemeProvider>,
    );
    return read;
  };

  it('does not read the inventory until the Code tab is opened', async () => {
    const read = mountConsole();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Code$/ })).toBeTruthy());
    // The Code tab and the Guide are deferred because most operators never
    // open them; a read on every console load spends a request on a screen
    // nobody asked for.
    expect(read).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /^Code$/ }));
    await waitFor(() => expect(read).toHaveBeenCalled());
    await waitFor(() => expect(document.querySelector('.vp-declared')).toBeTruthy());
    openFold();
    expect(screen.getByText('Billing API')).toBeTruthy();
    expect(screen.getByText('/SRV/src/Billing-API')).toBeTruthy();
  });

  /**
   * A 401 is not "the table could not be read": it is the session, and on this
   * tab nothing else can notice. `App.tsx` suspends the snapshot's clock while
   * the Code tab is open — refreshing alerts nobody is looking at during a scan
   * is load on the pipeline for nothing — so this read is the only thing left
   * that talks to the console. Printed as a reason it would put
   * "Authentication required." beside the target field of a console that is
   * refusing every other request.
   */
  it('sends an expired session to the login screen instead of to the launcher', async () => {
    vi.spyOn(api, 'authStatus').mockResolvedValue({
      enabled: true,
      password_set: true,
      authenticated: true,
    });
    vi.spyOn(api, 'snapshot').mockRejectedValue(new ApiError('No pipeline in this test.'));
    vi.spyOn(api, 'settings').mockRejectedValue(new AuthRequiredError('Authentication required.'));
    render(
      <ThemeProvider>
        <I18nProvider initialLocale={DEFAULT_LOCALE}>
          <App />
        </I18nProvider>
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: /^Code$/ })).toBeTruthy());
    await userEvent.click(screen.getByRole('button', { name: /^Code$/ }));
    await waitFor(() =>
      expect(document.querySelector('input[type="password"]')).toBeTruthy(),
    );
    expect(document.querySelector('.vp-notice')).toBeNull();
  });

  it('reads it again on the way back, because the table is edited elsewhere', async () => {
    const read = mountConsole();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Code$/ })).toBeTruthy());

    await userEvent.click(screen.getByRole('button', { name: /^Code$/ }));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole('button', { name: /^Metrics$/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Code$/ }));
    // A pick list offering a repository somebody deleted a minute ago, two
    // tabs away in Settings, is a screen lying quietly.
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  });
});
