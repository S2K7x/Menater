/**
 * @vitest-environment jsdom
 */
/**
 * A5 — the one button that puts the pipeline back into watch-only mode.
 *
 * ============================================================================
 * WHAT WAS MISSING, MEASURED BEFORE A LINE WAS WRITTEN
 *
 * `ROADMAP` § 5 asks for a kill switch and specifies its mechanism rather than
 * its place: *"one button that puts the whole pipeline back into shadow mode.
 * It writes `variables['pipeline.shadowMode']` and nothing else"* — because
 * C0.49 found a checkbox that looked exactly like one, wrote a config block
 * the engine never read, and answered 200 to an operator trying to stop a
 * console that was acting.
 *
 * What existed is the variables editor on Ingestion -> Pipeline, which is the
 * right store and four presses plus a scroll away from the queue: tab,
 * sub-tab, find `pipeline.shadowMode` among fourteen variables, toggle, save.
 * And the Alerts tab could not say the pipeline was acting at all. Measured
 * through the real handler, `GET /api/snapshot` carried `shadow_mode` seven
 * times and every one belonged to a CASE — what the pipeline did to that
 * alert, which is history — while `metrics.alerts_live` answers 5 on an
 * install with no database, so it says the opposite of the mode.
 *
 * ============================================================================
 * WHAT THIS FILE CLAIMS
 *
 *  1. The Alerts tab says the pipeline is executing, in all three states you
 *     can be in on it: the queue, the by-system view, and an open incident
 *     card — which is the state somebody is in when they see the containment
 *     that should not have happened.
 *  2. The press writes `pipeline.shadowMode: true` AND NOTHING ELSE, and asks
 *     the console to re-read before it announces anything: a confirmation over
 *     a banner still saying the pipeline acts is a screen contradicting
 *     itself.
 *  3. A refused write is SAID, it names what still holds, and the banner stays
 *     — `RulesPage.toggle()` discarded exactly this failure for its whole life.
 *  4. THE CONTROL IS ONE-WAY. In watch-only mode the Alerts tab offers nothing
 *     that leaves it: a toggle here would let one press on the queue put a
 *     console into production, which is the opposite of a kill switch. Leaving
 *     watch-only stays where C0.49 left it, behind the variables editor and
 *     its warning.
 *  5. The ANSWER is in a live region and the standing statement is not —
 *     `CLARITY.md` § 4's boundary, because the console re-renders on every
 *     poll and a permanent announcement is the permanent alarm this project
 *     refuses on the Tracking tab.
 * ============================================================================
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { render } from '../vulnpipe/test-utils.tsx';
import { App } from '../App.tsx';
import { api, ApiError } from '../lib/api.ts';
import { consoleDictionary } from '../i18n/console.ts';
import type { AlertCase, ConsoleSnapshot, Severity } from '../lib/types.ts';

const c = consoleDictionary('en');
const t = c.pipelineMode;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const kase = (over: Partial<AlertCase> = {}): AlertCase =>
  ({
    alert_id: 'ALT-1',
    received_at: new Date().toISOString(),
    state: 'actioned',
    severity: 'high' as Severity,
    rule_name: 'Suspicious process on a server',
    source_ip: '185.220.101.47',
    dest_ip: '—',
    host: 'web-01',
    raw_log: 'log',
    extensions: null,
    shadow_mode: false,
    executed: true,
    routing_outcome: 'approved',
    action_taken: 'isolate_host_temporary',
    enrichment: null,
    enrichment_meta: null,
    decision: null,
    approval: null,
    audit: null,
    stages: [],
    errors: [],
    attack: [],
    dwell_ms: null,
    repository: null,
    code_lead: null,
    ...over,
  }) as AlertCase;

/**
 * A window with one case in it, and the pipeline's authority on it.
 *
 * The case is NOT optional furniture: the by-system view and the incident card
 * are two of the three states this file claims, and neither exists on an empty
 * queue.
 */
function snapshotWith(shadowMode: boolean): ConsoleSnapshot {
  return {
    cases: [kase()],
    metrics: {
      window_label: 'test', alerts_total: 1, alerts_shadow: 0, alerts_live: 1,
      actions_executed: 1, awaiting_approval: 0, failed: 0, by_verdict: {}, by_severity: {},
      avg_confidence: null, avg_dwell_ms: null, p95_dwell_ms: null, tokens_total: 0,
      fallback_rate_pct: null, degraded_rate_pct: null, human_disagreement_rate_pct: null,
      shadow_baseline: { decisions: 0, threshold: 50, reached: false },
    },
    health: {
      mode: 'live',
      engine: { reachable: true, url: 'postgres://test/menater', detail: '1 case' },
      workflows: [],
      audit_db: { healthy: true, detail: 'ok' },
      blocking_findings: [],
      checked_at: '2026-12-14T00:00:00Z',
    },
    pipeline: { shadow_mode: shadowMode },
    trace: {
      generated_at: '2026-12-14T00:00:00Z',
      window: { limit: 120, inspected: 1, attached: 1, oldest_at: null, newest_at: null, truncated: false },
      stall_after_ms: 300_000,
      chains: [],
      orphans: [],
      executions: [],
      counts: {
        broken: 0, stalled: 0, failed: 0, awaiting: 0, running: 0, complete: 1,
        orphans: 0, attention: 0,
      },
    },
  };
}

/**
 * The console, on the Alerts tab, with the pipeline in the mode asked for.
 *
 * `reads` is consulted once per snapshot read, padded with its last entry, so
 * a test that changes the mode mid-flight describes what the SECOND read
 * answers — which is how the press's own re-read is observed.
 */
function mountConsole(reads: boolean[], hold?: number) {
  const forced: boolean[] = [];
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = () => resolve(); });
  vi.spyOn(api, 'authStatus').mockResolvedValue({
    enabled: false, password_set: false, authenticated: true,
  });
  vi.spyOn(api, 'snapshot').mockImplementation(async (force = false) => {
    const n = forced.length;
    forced.push(force);
    // `hold` names the read that does not answer until the test lets it. It is
    // what makes the ORDER observable: without it a re-read that is merely
    // slower than the announcement looks exactly like one that preceded it.
    if (hold !== undefined && n === hold) await held;
    return snapshotWith(reads[Math.min(n, reads.length - 1)]!);
  });
  render(<App />);
  return { forced, release };
}

/** The standing statement: the element, so its container can be inspected. */
function banner(): HTMLElement | null {
  return screen.queryByText(t.liveTitle);
}

/**
 * The one alert, in the QUEUE's table.
 *
 * Both views stay mounted — `SectionPanel` hides, it never unmounts — so the
 * rule name is in the document twice and a bare `getByText` finds two. The
 * by-system view renders no table, which is what makes the role the scope.
 */
async function queueRow(): Promise<HTMLElement> {
  const table = await screen.findByRole('table');
  return within(table).getByText('Suspicious process on a server');
}

describe('the Alerts tab says the pipeline is executing', () => {
  it('says it on the queue, with the way back beside it', async () => {
    mountConsole([false]);
    await screen.findByText(t.liveTitle);
    expect(screen.getByText(t.liveText)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.restore })).toBeTruthy();
  });

  it('says it with an incident card open', async () => {
    mountConsole([false]);
    const user = userEvent.setup();
    await user.click(await queueRow());
    // The card is open: the page header is gone, which is why the statement
    // cannot live in it.
    await waitFor(() => expect(screen.queryByText(c.queue.lede)).toBeNull());
    expect(banner()).toBeTruthy();
    expect(screen.getByRole('button', { name: t.restore })).toBeTruthy();
  });

  it('says it in the by-system view', async () => {
    mountConsole([false]);
    const user = userEvent.setup();
    await screen.findByText(t.liveTitle);
    await user.click(screen.getByRole('tab', { name: c.systems.viewSystems }));
    expect(banner()).toBeTruthy();
    expect(screen.getByRole('button', { name: t.restore })).toBeTruthy();
  });
});

describe('the press writes one variable, and re-reads before it answers', () => {
  it('sends exactly { pipeline.shadowMode: true }', async () => {
    const { forced } = mountConsole([false, true]);
    const user = userEvent.setup();
    const patches: Array<Record<string, unknown>> = [];
    vi.spyOn(api, 'saveVariables').mockImplementation(async (patch) => {
      patches.push(patch);
      return { variables: { 'pipeline.shadowMode': true } };
    });

    await screen.findByText(t.liveTitle);
    const readsBefore = forced.length;
    await user.click(screen.getByRole('button', { name: t.restore }));

    await waitFor(() => expect(patches.length).toBe(1));
    // AND NOTHING ELSE: the roadmap's own wording. A kill switch that carries
    // the whole draft of the variables editor would save whatever else was
    // typed there, from a button pressed to stop a console.
    expect(patches[0]).toEqual({ 'pipeline.shadowMode': true });

    // The re-read is forced: `?force=1` walks past the fifteen-second cache,
    // and a kill switch whose effect appears at the next poll is one nobody
    // trusts.
    await waitFor(() => expect(forced.length).toBeGreaterThan(readsBefore));
    expect(forced.slice(readsBefore)).toContain(true);
  });

  it('says nothing until the re-read has answered', async () => {
    // THE SECOND READ IS HELD OPEN. While it is in flight the write has
    // landed and the browser still holds the snapshot it polled, so this is
    // the window in which a component that announced first would be printing
    // « watch-only restored » directly under « watch-only mode is off ».
    const { release } = mountConsole([false, true], 1);
    const user = userEvent.setup();
    let saved = false;
    vi.spyOn(api, 'saveVariables').mockImplementation(async () => {
      saved = true;
      return { variables: { 'pipeline.shadowMode': true } };
    });

    await screen.findByText(t.liveTitle);
    await user.click(screen.getByRole('button', { name: t.restore }));
    await waitFor(() => expect(saved).toBe(true));

    // Settle everything React has pending, so this reads the state the
    // component really is in and not one tick before it.
    await new Promise((r) => setTimeout(r, 40));
    expect(screen.queryByText(t.restored)).toBeNull();
    expect(banner()).toBeTruthy();

    release();
    await screen.findByText(t.restored);
    expect(banner()).toBeNull();
  });

  it('announces the restoration, and stops saying the pipeline acts', async () => {
    mountConsole([false, true]);
    const user = userEvent.setup();
    vi.spyOn(api, 'saveVariables').mockResolvedValue({
      variables: { 'pipeline.shadowMode': true },
    });

    await screen.findByText(t.liveTitle);
    await user.click(screen.getByRole('button', { name: t.restore }));

    await screen.findByText(t.restored);
    expect(banner()).toBeNull();
    expect(screen.queryByRole('button', { name: t.restore })).toBeNull();
  });
});

describe('a refused write is said', () => {
  it('names what still holds, keeps the banner, and keeps the button', async () => {
    mountConsole([false]);
    const user = userEvent.setup();
    // The sentence the real route answers when the rule store cannot be
    // written: `describePgError` recovers it, and `RulesPage.toggle()` threw
    // exactly this away for its whole life.
    const reason = 'Database (rules): connect ECONNREFUSED 127.0.0.1:5432';
    vi.spyOn(api, 'saveVariables').mockRejectedValue(new ApiError(reason));

    await screen.findByText(t.liveTitle);
    await user.click(screen.getByRole('button', { name: t.restore }));

    await screen.findByText(t.restoreFailed(reason));
    // The write did not happen, so the state has not changed and the screen
    // must not pretend otherwise.
    expect(banner()).toBeTruthy();
    expect(screen.getByRole('button', { name: t.restore })).toBeTruthy();
  });
});

describe('the control is one-way', () => {
  it('offers nothing on the Alerts tab that leaves watch-only mode', async () => {
    mountConsole([true]);
    const user = userEvent.setup();
    const save = vi.spyOn(api, 'saveVariables');

    await queueRow();
    expect(banner()).toBeNull();
    expect(screen.queryByRole('button', { name: t.restore })).toBeNull();

    // Not merely "the button is absent": no control an operator can reach on
    // this screen writes a pipeline variable. The filter named « Watch only »
    // is why this is asserted on the WRITE and not on the wording — it reads
    // like a mode switch and it filters a table.
    await user.click(screen.getByRole('button', { name: c.queue.filters.shadow }));
    await user.click(screen.getByRole('button', { name: c.queue.filters.all }));
    await user.click(screen.getByRole('tab', { name: c.systems.viewSystems }));
    await user.click(screen.getByRole('tab', { name: c.systems.viewQueue }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: t.restore })).toBeNull();
  });
});

describe('the answer is announced and the condition is not', () => {
  it('puts the confirmation in a live region and the statement outside one', async () => {
    mountConsole([false, true]);
    const user = userEvent.setup();
    vi.spyOn(api, 'saveVariables').mockResolvedValue({
      variables: { 'pipeline.shadowMode': true },
    });

    // A STANDING CONDITION IS NOT ANNOUNCED. The console re-renders on every
    // poll, so a region here would read "watch-only mode is off" at every
    // refresh for as long as the install is live.
    const statement = await screen.findByText(t.liveTitle);
    expect(statement.closest('[role="status"]')).toBeNull();
    expect(statement.closest('[role="alert"]')).toBeNull();
    expect(statement.closest('[aria-live]')).toBeNull();

    await user.click(screen.getByRole('button', { name: t.restore }));

    // THE ANSWER IS. Somebody pressed a button and the banner it was in
    // disappears: without a region the answer to that press is silence.
    const confirmation = await screen.findByText(t.restored);
    const region = confirmation.closest('[role="status"]');
    expect(region).toBeTruthy();
    expect(within(region as HTMLElement).getByText(t.restored)).toBeTruthy();
  });
});
