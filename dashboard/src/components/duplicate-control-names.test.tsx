/**
 * @vitest-environment jsdom
 */
/**
 * Two controls on one screen, named the same, acting on different things.
 *
 * ============================================================================
 * WHAT THIS FILE CLAIMS
 *
 * `CLARITY.md` § 8 holds the rule: *« and when the control repeats per row,
 * the label names the ROW — twenty identical « Delete » buttons name nothing,
 * and one of them is the one that deletes »*. Its sweep,
 * `repeated-control-names.test.tsx`, groups controls by the ROW they sit in,
 * so two controls in two different blocks of one screen are not a finding
 * there — and `ROADMAP` § 7 measured exactly that gap and left it open,
 * because neither offender repeats per row.
 *
 * Measured in jsdom on the mounted screens through `namedControls`, so with
 * everything hidden from the accessibility tree removed and the name taken
 * from Testing Library's own computation:
 *
 *     screen                                 repeated name      count
 *     Settings → Database                    button :: Copy         2
 *     Settings → MCP, token generated        button :: Copy         2
 *     Ingestion → Sources                    button :: Copy         3
 *     Settings → In-console assistant        button :: Save         2
 *
 * Those four are the WHOLE console: the same sweep over Settings' eight other
 * sub-tabs, the rules list, the Guide and the Lookup tab answers no duplicate
 * at all. So this is one control, in three screens, plus one pair that is a
 * product decision rather than a labelling defect (below).
 *
 * What each copy press puts on the clipboard is not the same thing twice:
 * the connection string or the `psql` command that applies the schema; the
 * bearer token or the client configuration block; the ingestion endpoint, the
 * install script, or the `ossec.conf` block.
 *
 * ============================================================================
 * THE MCP PAIR IS THE ONE WITH A COST THAT CANNOT BE UNDONE
 *
 * `CLAUDE.md` states that panel's rule: the token *« is generated here and
 * shown ONCE »*, and generating another replaces it, so every configured
 * client stops working. Once a token has been generated there are two
 * identically-named copy buttons on that screen, and a reader who presses the
 * wrong one has the client config and no way back to the secret.
 *
 * `ROADMAP` § 7 named Database and Ingestion and did not measure this one. It
 * also filed Ingestion under Settings; `SourcesPanel` moved to the Ingestion
 * TAB (`IngestionPanel.tsx:553`) when the source catalogue did.
 *
 * ============================================================================
 * THE REMEDY IS THE OPPOSITE MOVE FROM THE ROW CONTROLS'
 *
 * There the name had to be EXTENDED, because the row's name sat elsewhere in
 * the row. Here the label already exists one element away and is simply not
 * attached: every one of these blocks prints a `.soc-kicker` naming it, or
 * sits inside a fold whose summary does.
 *
 * The visible word STAYS — WCAG 2.2 § 2.5.3 (Label in Name, level A) asks for
 * the visible label to be contained in the accessible name — so the name is
 * « Copy: <what> », and it follows the button's own text through the two
 * seconds it reads « Copied ». Two claims below take that side and pass BEFORE
 * this change as well as after.
 *
 * ============================================================================
 * AND THE SUBTRACTION IS OVER THE SCREEN, WITH ONE WRITTEN EXEMPTION
 *
 * Not « are these three fixed »: no two controls a reader can reach on one
 * screen may share a name. A fourth block is covered the day somebody writes
 * one, which is the half a list of screens cannot have.
 *
 * `EXPECTED` is the exemption, and it is asserted in BOTH directions: an entry
 * whose pair has gone fails and asks to be deleted, rather than passing over
 * nothing. It holds exactly one row — Settings → In-console assistant's two
 * « Save » buttons, which `ROADMAP` § 7 and `SettingsPage.tsx`'s own comment
 * describe as a product decision: one writes a provider key to the 0600
 * credential store, the other is the page's save bar writing `config.json`,
 * and the three ways out (word them differently, split the key panel out of
 * the sub-tab, or leave it) are all visible changes somebody has to choose.
 * Attaching a label would not fix it: both buttons genuinely say « Save ».
 *
 * ============================================================================
 * MEASURED
 *
 * **5 of these 12 claims are red against unmodified `main`**, naming the
 * screens: *« both are named “Copy” »*, *« shared names among: Copy / Copy /
 * Copy »*, *« “Copy” does not carry the fold title “Run on the source
 * machine” »*, *« Settings — Database: 2 controls named “Copy” »*. The seven
 * green ones are the measurement and not an oversight: four are boundaries
 * claimed on purpose (§ 3 and § 4 below, plus the exemption's other
 * direction) and three are the refusal's own self-test.
 *
 * **16 mutations, 14 killed**, with the control green FIRST and LAST and every
 * mutation seen to change its file. The two survivors are the floors
 * LOOSENED, and they are a pair worth reading together: deleting a mount with
 * the floors measured is killed, deleting it with a comfortable floor
 * survives. That is why the floors are the exact counts and not round numbers.
 * ============================================================================
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { render } from '../vulnpipe/test-utils.tsx';
import { namedControls } from './accessible-names.ts';
import { SettingsPage } from './SettingsPage.tsx';
import { SourcesPanel } from './SettingsSetup.tsx';
import { McpPanel } from './McpPanel.tsx';
import { RulesPage } from './RulesPage.tsx';
import { IntelPanel } from './IntelPanel.tsx';
import { api } from '../lib/api.ts';
import type { McpState } from '../lib/types.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/* ==========================================================================
 * Fixtures — a screen is never reviewed EMPTY
 * ========================================================================== */

/**
 * An install with everything configured, because that is the state that puts
 * the most controls on screen at once. A fresh install shows fewer, so a
 * sweep run on one would pass over half of them.
 */
const SETTINGS = () => ({
  settings: {
    webhook: { mode: 'hybrid', secretSet: true },
    tunnel: { hostname: 'soc.example.com', tokenSet: true },
    console: { refreshSeconds: 20, executionWindow: 120, forceDemo: false },
    auth: { enabled: true, passwordSet: true },
    database: {
      preset: 'local', host: 'postgres', port: 5432,
      database: 'menater', user: 'menater', ssl: false, passwordSet: true,
    },
    variables: { 'shadow.mode': 'true' },
    ingestion: { sources: [], policy: { delivery: 'hybrid', fastLane: ['critical', 'high'] } },
    assistant: {
      enabled: true, provider: 'openrouter', model: '', maxSteps: 6,
      mcpEnabled: true, mcpTokenSet: true,
    },
    inventory: {
      entries: [{ service: 'Billing API', identifiers: ['web-01'], repository: '/srv/src/billing-api' }],
    },
    meta: { config_path: '/tmp/config.json', config_exists: true, from_env: { database: {} } },
  },
  connection_string: 'postgresql://menater:********@postgres:5432/menater',
}) as never;

const SOURCES = {
  sources: [{
    source: 'wazuh',
    label: 'Wazuh',
    endpoint: 'http://localhost:4400/api/ingest/wazuh',
    setup: {
      install: ['scp integrations/wazuh/custom-menater root@HOST:/var/ossec/', 'chmod 750 …'],
      configFile: '/var/ossec/etc/ossec.conf',
      config: '<integration>\n  <name>custom-menater</name>\n</integration>',
      verify: 'tail -f /var/ossec/logs/integrations.log',
    },
    fields: { alert_id: 'id', rule_name: 'rule.description', host: 'agent.name' },
  }],
};

const MCP: McpState = {
  enabled: true,
  token_set: true,
  live: true,
  path: '/api/mcp',
  tools: ['list_alerts', 'get_alert'],
  prompts: [{ name: 'explain-alert', title: 'Explain an alert' }],
  resources: ['menater://queue'],
  protocol_versions: ['2025-06-18'],
};

const RULES = () => ({
  rules: [
    {
      id: 'r1', name: 'Nightly backup agent', enabled: true, priority: 10,
      action: 'auto_close', severity: null, owner: 'alice', reason: 'Known job.',
      expires_at: null, conditions: [{ field: 'rule_name', op: 'contains', values: ['backup'] }],
      match_count: 3, last_matched_at: null,
      created_at: '2026-01-01', updated_at: '2026-01-01',
    },
    {
      id: 'r2', name: 'Scanner noise', enabled: false, priority: 20,
      action: 'auto_close', severity: null, owner: 'bob', reason: 'Internal scanner.',
      expires_at: null, conditions: [{ field: 'rule_name', op: 'contains', values: ['scan'] }],
      match_count: 0, last_matched_at: null,
      created_at: '2026-01-01', updated_at: '2026-01-01',
    },
  ],
}) as never;

const TEMPLATES = () => ({
  templates: [
    { key: 't1', name: 'Backup job', reason: 'x', action: 'auto_close', severity: null,
      conditions: [{ field: 'rule_name', op: 'contains', values: ['backup'] }] },
    { key: 't2', name: 'Vulnerability scanner', reason: 'y', action: 'auto_close', severity: null,
      conditions: [{ field: 'rule_name', op: 'contains', values: ['scan'] }] },
  ],
}) as never;

const INTEL_PROVIDERS = [
  { id: 'abuseipdb', label: 'AbuseIPDB', kinds: ['ipv4'], env: 'ABUSEIPDB_APIKEY',
    configured: false, signup: 'https://www.abuseipdb.com/account/api',
    purpose: 'Community abuse reports.', ttl_hours: 6 },
  { id: 'shodan', label: 'Shodan', kinds: ['ipv4'], env: 'SHODAN_APIKEY',
    configured: false, signup: 'https://account.shodan.io/',
    purpose: 'What this host exposes.', ttl_hours: 12 },
];

function stubSettings(): void {
  vi.spyOn(api, 'settings').mockResolvedValue(SETTINGS());
  vi.spyOn(api, 'saveSettings').mockResolvedValue(SETTINGS());
  vi.spyOn(api, 'credentials').mockResolvedValue({
    credentials: [{
      env: 'OPENROUTER_APIKEY', label: 'Triage model key', set: true, required: true,
      source: 'store', locked: false, purpose: 'The triage decision.',
    }],
  } as never);
  vi.spyOn(api, 'assistantProviders').mockResolvedValue({
    providers: [{
      id: 'openrouter', label: 'OpenRouter', key_env: 'ASSISTANT_APIKEY',
      default_model: 'anthropic/claude-sonnet-4.5', key_url: 'https://openrouter.ai/keys',
      model_hint: 'Leave empty for the default.',
    }],
  } as never);
  vi.spyOn(api, 'mcpState').mockResolvedValue(MCP);
  vi.spyOn(api, 'ingestSources').mockResolvedValue(SOURCES as never);
}

/** Mounts Settings and opens one sub-tab by the label on it. */
async function openSettings(tabText: RegExp) {
  stubSettings();
  const user = userEvent.setup();
  const { container } = render(<SettingsPage onChanged={() => {}} />);
  await waitFor(() => expect(screen.getByRole('tab', { name: tabText })).toBeTruthy());
  await user.click(screen.getByRole('tab', { name: tabText }));
  await act(async () => {});
  return { container, user };
}

/** The copy controls of a screen, in document order. */
const copyControls = (root: HTMLElement) =>
  namedControls(root).filter((c) => /^Cop/.test((c.el.textContent || '').trim()));

/* ==========================================================================
 * 1. The three screens, each named after what it copies
 * ========================================================================== */

describe('Settings → Database', () => {
  it('says which of its two copy buttons copies which', async () => {
    const { container } = await openSettings(/Database/);
    const copies = copyControls(container);

    // Taken off the RENDERED blocks: a third one is covered.
    expect(copies.length).toBe(2);
    const names = copies.map((c) => c.name);
    expect(new Set(names).size, `both are named “${names[0]}”`).toBe(2);

    // And each name carries the kicker printed above its own block, which is
    // the whole remedy: the label existed, it was not attached.
    for (const { el, name } of copies) {
      const kicker = el.closest('.soc-panel-head')!.querySelector('.soc-kicker') as HTMLElement;
      expect(kicker, 'the block prints no label to be named after').toBeTruthy();
      expect(name, `“${name}” does not carry “${kicker.textContent}”`)
        .toContain(kicker.textContent!.trim());
    }
  });
});

describe('Settings → MCP, once a token has been generated', () => {
  it('tells the bearer token apart from the client configuration', async () => {
    vi.spyOn(api, 'mcpState').mockResolvedValue(MCP);
    vi.spyOn(api, 'mcpGenerateToken')
      .mockResolvedValue({ token: 'tok_deadbeefdeadbeef', shown_once: 'x' } as never);

    const user = userEvent.setup();
    const { container } = render(
      <McpPanel settings={{ mcpEnabled: true }} onToggle={() => {}} busy={false} />,
    );
    await act(async () => {});

    // The state this screen is in for the one minute that matters, and the
    // only way to reach it: the token is never served again.
    await user.click(screen.getByRole('button', { name: /new token/i }));
    await act(async () => {});

    const copies = copyControls(container);
    expect(copies.length).toBe(2);
    const names = copies.map((c) => c.name);
    expect(new Set(names).size, `both are named “${names[0]}”`).toBe(2);
    for (const { el, name } of copies) {
      const kicker = el.closest('.soc-mcp-block-head')!
        .querySelector('.soc-kicker') as HTMLElement;
      expect(name).toContain(kicker.textContent!.trim());
    }
  });
});

describe('Ingestion → Sources', () => {
  it('names its three copy buttons after the endpoint and the two folds', async () => {
    vi.spyOn(api, 'ingestSources').mockResolvedValue(SOURCES as never);
    const { container } = render(<SourcesPanel />);
    await screen.findByText(SOURCES.sources[0].endpoint);

    const copies = copyControls(container);
    expect(copies.length).toBe(3);
    const names = copies.map((c) => c.name);
    expect(new Set(names).size, `shared names among: ${names.join(' / ')}`).toBe(3);
  });

  it('names the two inside a fold after that fold’s own summary', async () => {
    // The claim that makes them provably agree rather than merely both
    // written: the fold's title and the button's name are built from one
    // expression, so the screen cannot say « Paste into /var/ossec/… » and
    // the reader hear something else.
    vi.spyOn(api, 'ingestSources').mockResolvedValue(SOURCES as never);
    const { container } = render(<SourcesPanel />);
    await screen.findByText(SOURCES.sources[0].endpoint);

    const inFolds = copyControls(container).filter((c) => c.el.closest('details'));
    expect(inFolds.length, 'the install script and the config block').toBe(2);

    for (const { el, name } of inFolds) {
      const summary = el.closest('details')!.querySelector('summary') as HTMLElement;
      // The hint ("2 lines") is the fold's own size note, not its title.
      const hint = summary.querySelector('.soc-fold-hint')?.textContent ?? '';
      const title = summary.textContent!.replace(hint, '').replace(/\s+/g, ' ').trim();
      expect(title.length, 'the fold names nothing').toBeGreaterThan(3);
      expect(name, `“${name}” does not carry the fold title “${title}”`).toContain(title);
    }
  });
});

/* ==========================================================================
 * 2. The subtraction — over the screen, so a fourth block is covered
 * ========================================================================== */

/**
 * The one duplicate pair this console keeps, with its reason.
 *
 * Asserted in both directions: a row whose pair has gone fails, so this list
 * cannot quietly start covering nothing.
 */
const EXPECTED: Exemption[] = [
  {
    screen: 'Settings — In-console assistant',
    name: 'Save',
    count: 2,
    why: 'ROADMAP § 7: one writes the provider key to the 0600 store, the other is '
      + 'the page save bar writing config.json. Both genuinely say "Save", so no '
      + 'label attaches — the three ways out are visible changes somebody chooses.',
  },
];

interface Harvested { screen: string; names: string[] }

interface Exemption { screen: string; name: string; count: number; why: string }

/**
 * The refusal itself, over a corpus it does not have to mount.
 *
 * A function rather than a loop inside the `it`, for one reason: with the fix
 * in place there is nothing left for the loop to report, so a mutation that
 * makes it refuse NOTHING changes no result — measured, it survived the whole
 * file. Pulled out, it can be driven on a corpus with a duplicate planted in
 * it, which is the only way to claim that the sweep still refuses.
 */
function offendersOf(screens: Harvested[], exempt: Exemption[]): string[] {
  const offenders: string[] = [];
  for (const { screen: name, names } of screens) {
    const seen = new Map<string, number>();
    for (const n of names) seen.set(n, (seen.get(n) ?? 0) + 1);
    for (const [n, count] of seen) {
      if (count < 2) continue;
      const allowed = exempt.find((e) => e.screen === name && e.name === n);
      if (allowed && allowed.count === count) continue;
      offenders.push(`${name}: ${count} controls named "${n}"`);
    }
  }
  return offenders;
}

/**
 * Every screen, mounted with data, and the controls a reader can reach on it.
 *
 * Computed once and shared by the two claims below, because mounting Settings
 * nine times over is most of this file's runtime — and because the second
 * claim is about the first one's corpus, not about a fresh one.
 */
let cached: Harvested[] | null = null;

async function harvest(): Promise<Harvested[]> {
  if (cached) return cached;
  const out: Harvested[] = [];
  const read = (root: HTMLElement) => namedControls(root).map((c) => c.name);

  /*
    Settings, ONE ENTRY PER SUB-TAB. The page keeps all nine mounted and hides
    eight — deliberately, so a half-filled field survives a round trip — so
    each click is a different screen for a reader although the container never
    changes. Which also means the names have to be read while that sub-tab is
    the visible one, not collected at the end.
  */
  stubSettings();
  const user = userEvent.setup();
  const settings = render(<SettingsPage onChanged={() => {}} />);
  await waitFor(() => expect(screen.getAllByRole('tab').length).toBeGreaterThan(3));
  await act(async () => {});
  const labels = screen.getAllByRole('tab').map((t) => (t.textContent || '').trim());
  for (const label of labels) {
    const tab = screen.getAllByRole('tab').find((t) => (t.textContent || '').trim() === label)!;
    await user.click(tab);
    await act(async () => {});
    out.push({
      screen: `Settings — ${label.replace(/(Applied|To copy).*$/, '').trim()}`,
      names: read(settings.container),
    });
  }
  cleanup();

  // Ingestion → Sources: the tab `SourcesPanel` really lives on.
  vi.spyOn(api, 'ingestSources').mockResolvedValue(SOURCES as never);
  const sources = render(<SourcesPanel />);
  await screen.findByText(SOURCES.sources[0].endpoint);
  out.push({ screen: 'Ingestion — Sources', names: read(sources.container) });
  cleanup();

  // Settings → MCP in the one state a token is ever visible in.
  vi.spyOn(api, 'mcpState').mockResolvedValue(MCP);
  vi.spyOn(api, 'mcpGenerateToken')
    .mockResolvedValue({ token: 'tok_deadbeefdeadbeef', shown_once: 'x' } as never);
  const mcp = render(<McpPanel settings={{ mcpEnabled: true }} onToggle={() => {}} busy={false} />);
  await act(async () => {});
  await userEvent.setup().click(screen.getByRole('button', { name: /new token/i }));
  await act(async () => {});
  out.push({ screen: 'Settings — MCP, token generated', names: read(mcp.container) });
  cleanup();

  /*
    Two screens with NO copy control, so this is a claim about the console and
    not about one component: both put several controls on one screen, and both
    were measured clean before this change as well as after.
  */
  vi.spyOn(api, 'rules').mockResolvedValue(RULES());
  vi.spyOn(api, 'ruleTemplates').mockResolvedValue(TEMPLATES());
  const rules = render(<RulesPage />);
  await act(async () => {});
  out.push({ screen: 'Rules', names: read(rules.container) });
  cleanup();

  vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
    if (String(url).includes('/api/intel/providers')) {
      return new Response(
        JSON.stringify({ providers: INTEL_PROVIDERS, kinds: ['ipv4'] }),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 200 });
  }));
  const intel = render(<IntelPanel />);
  await waitFor(() => expect(screen.getByText('AbuseIPDB')).toBeTruthy());
  await act(async () => {});
  out.push({ screen: 'Lookup', names: read(intel.container) });
  cleanup();

  cached = out;
  return out;
}

describe('every screen this console renders', () => {
  it('never gives two of its controls the same name', async () => {
    const screens = await harvest();

    const offenders = offendersOf(screens, EXPECTED);
    const controlsExamined = screens.reduce((n, s) => n + s.names.length, 0);

    // An absence needs a scope, and the floors are MEASURED and not loose:
    // these mounts walk exactly 12 screens and 73 controls, so deleting one
    // mount fails here — which a comfortable floor would have waved through.
    // `>=` still absorbs a screen that GAINS a control; a screen that loses
    // one is when somebody should look.
    expect(screens.length, 'no screen was examined — the sweep found nothing to walk')
      .toBeGreaterThanOrEqual(12);
    expect(controlsExamined).toBeGreaterThanOrEqual(73);
    expect(offenders.join('\n')).toBe('');
  });

  it('keeps no exemption that has stopped covering anything', async () => {
    // The other direction. Without it, the day somebody words those two Save
    // buttons apart this list goes on saying a duplicate is expected there,
    // and the next real one on that screen is waved through.
    const screens = await harvest();
    for (const e of EXPECTED) {
      const found = screens.find((h) => h.screen === e.screen);
      expect(found, `${e.screen} is not a screen this sweep mounts`).toBeTruthy();
      const count = found!.names.filter((n) => n === e.name).length;
      expect(count, `${e.screen}: "${e.name}" no longer repeats — delete this exemption`)
        .toBe(e.count);
    }
  });
});

describe('the refusal', () => {
  // A sweep that cannot refuse is a sweep that agrees with everything, and on
  // code that is already right no mount can show it. Driven on a corpus of
  // two rows instead.
  const PLANTED: Harvested[] = [
    { screen: 'a screen', names: ['Copy', 'Copy', 'Save'] },
    { screen: 'another screen', names: ['Copy', 'Save'] },
  ];

  it('names a duplicate, with the screen and the count', () => {
    expect(offendersOf(PLANTED, [])).toEqual(['a screen: 2 controls named "Copy"']);
  });

  it('does not call one control on each of two screens a duplicate', () => {
    // The grouping is the screen: « Save » appears once on each row above.
    expect(offendersOf(PLANTED, []).join('\n')).not.toContain('Save');
  });

  it('honours an exemption, and only for the screen and count it names', () => {
    const exempt = (over: Partial<Exemption> = {}): Exemption[] =>
      [{ screen: 'a screen', name: 'Copy', count: 2, why: 'under test', ...over }];
    expect(offendersOf(PLANTED, exempt())).toEqual([]);
    expect(offendersOf(PLANTED, exempt({ count: 3 })), 'a third one slipped through')
      .toHaveLength(1);
    expect(offendersOf(PLANTED, exempt({ screen: 'another screen' })), 'the wrong screen')
      .toHaveLength(1);
  });
});

/* ==========================================================================
 * 3. The boundaries — these pass BEFORE this change as well as after
 * ========================================================================== */

describe('the visible word', () => {
  it('survives in the name, in both states of the button — WCAG 2.2 § 2.5.3', async () => {
    const { container, user } = await openSettings(/Database/);
    const [first] = copyControls(container);

    const before = (first.el.textContent || '').trim();
    expect(first.name.toLowerCase()).toContain(before.toLowerCase());

    // And after a press, when the word itself changes for two seconds. A name
    // frozen on « Copy » would be a 2.5.3 failure the moment it reads
    // « Copied », which is why the word and the name come out of one place.
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: vi.fn(async () => {}) },
    });
    await user.click(first.el);
    await act(async () => {});
    const after = namedControls(container).find((c) => c.el === first.el)!;
    const word = (after.el.textContent || '').trim();
    expect(word, 'the button never said it had copied').not.toBe(before);
    expect(after.name.toLowerCase(), `“${word}” is not in “${after.name}”`)
      .toContain(word.toLowerCase());
  });

  it('is not bought by printing the label where it was not printed', async () => {
    // This is a NAMING fix, not a visual one. The label stays printed above a
    // settings block and stays absent inside a fold, where the summary
    // already carries it — printing it there would make the fold look like it
    // held a second thing.
    vi.spyOn(api, 'ingestSources').mockResolvedValue(SOURCES as never);
    const { container } = render(<SourcesPanel />);
    await screen.findByText(SOURCES.sources[0].endpoint);

    for (const { el } of copyControls(container)) {
      const head = el.closest('.soc-panel-head')!;
      const printed = head.querySelector('.soc-kicker');
      const inFold = Boolean(el.closest('details'));
      expect(Boolean(printed), inFold
        ? 'a fold prints a kicker its summary already said'
        : 'the endpoint block stopped printing its label').toBe(!inFold);
    }
  });
});

/* ==========================================================================
 * 4. The instrument
 * ========================================================================== */

describe('the harvest', () => {
  it('leaves out what is hidden from the accessibility tree', () => {
    // `queryAllByRole` applies the `name` matcher BEFORE the `hidden` filter
    // (@testing-library/dom 10.4.1, dist/queries/role.js lines 168 and 184),
    // so harvesting through that matcher sees more than the query returns.
    // Without the explicit removal, Settings' eight hidden sub-sections are
    // one screen: 22 controls on every sub-tab instead of 2 to 10.
    const { container } = render(
      <div>
        <div role="tabpanel" hidden><button type="button">Copy</button></div>
        <div role="tabpanel"><button type="button">Copy</button></div>
      </div>,
    );
    expect(container.querySelectorAll('button').length).toBe(2);
    expect(namedControls(container).map((c) => c.name)).toEqual(['Copy']);
  });
});
