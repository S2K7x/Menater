/**
 * @vitest-environment jsdom
 */
/**
 * What a queue row says about an alert the entry point refused — `B-02`.
 *
 * ============================================================================
 * TWO CELLS ON ONE ROW, BOTH SAYING THE ALERT WAS STILL ON ITS WAY
 *
 * An alert `01-Ingestion` refuses has no enrichment, no decision and no
 * routing outcome, so it used to fall through `deriveState`'s whole ladder to
 * `ingested`, and the queue printed « Received » — the word it prints for an
 * alert that arrived forty milliseconds ago. It stayed there for ever: nothing
 * downstream was ever going to run for it.
 *
 * The cell beside it said the same thing twice. « pending » is a PROMISE that
 * a decision is coming, and `03-AI-Decision` will never run for this payload.
 *
 * The behaviour of `deriveState` itself is driven through the real workflows
 * in `server/engine/pipeline-to-case.test.ts`, which is where a field-name
 * defect can surface. What this file owns is the row an operator reads.
 * ============================================================================
 */

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';

import { render } from '../vulnpipe/test-utils.tsx';
import { AlertQueue } from './AlertQueue.tsx';
import { consoleDictionary } from '../i18n/console.ts';
import type { AlertCase, CaseState } from '../lib/types.ts';

afterEach(cleanup);

const q = consoleDictionary('en').queue;

const kase = (over: Partial<AlertCase> = {}): AlertCase =>
  ({
    alert_id: 'ALT-REFUSED-1',
    received_at: '2026-08-23T11:54:07.000Z',
    state: 'refused',
    severity: 'high',
    rule_name: 'Outbound connection to a flagged destination',
    // The mapping bug the door exists to name, kept as it ARRIVED.
    source_ip: 'workstation-of-jean',
    dest_ip: '—',
    host: 'web-01',
    raw_log: 'firewall: deny tcp 10.0.0.9 -> 185.220.101.5:443',
    shadow_mode: false,
    executed: false,
    routing_outcome: null,
    enrichment: null,
    enrichment_meta: null,
    decision: null,
    approval: null,
    audit: null,
    stages: [],
    errors: [],
    attack: [],
    dwell_ms: null,
    ...over,
  }) as unknown as AlertCase;

const rowOf = (id: string): HTMLElement =>
  screen.getByText(id, { exact: false }).closest('tr') as HTMLElement;

describe('a row for an alert the door refused', () => {
  it('does not print the word it prints for an alert that just arrived', () => {
    render(<AlertQueue cases={[kase()]} selectedId={null} onSelect={() => {}} />);
    const row = within(rowOf('ALT-REFUSED-1'));

    expect(row.getByText(q.states.refused)).toBeTruthy();
    // « Received » is the lie, and it is a DIFFERENT string from the one above:
    // asserting the new label alone would pass on a row showing both.
    expect(row.queryByText(q.states.ingested)).toBeNull();
  });

  it('does not promise a decision that will never be asked for', () => {
    render(<AlertQueue cases={[kase()]} selectedId={null} onSelect={() => {}} />);
    const row = within(rowOf('ALT-REFUSED-1'));

    expect(row.getByText(q.neverAsked)).toBeTruthy();
    expect(row.queryByText(q.pending)).toBeNull();
  });

  it('still says "pending" on an alert that really is still being worked', () => {
    // THE CONTROL, and the reason the fix cannot be "never say pending". An
    // alert that is genuinely mid-chain has a decision coming.
    render(
      <AlertQueue
        cases={[kase({ alert_id: 'ALT-LIVE-1', state: 'enriched' })]}
        selectedId={null}
        onSelect={() => {}}
      />,
    );
    const row = within(rowOf('ALT-LIVE-1'));
    expect(row.getByText(q.pending)).toBeTruthy();
    expect(row.queryByText(q.neverAsked)).toBeNull();
  });

  it('sorts a refusal under a technical failure and over everything live', () => {
    /*
     * The order is the working order: what blocks a human, then what broke,
     * then what will never move. Sunk to the bottom a refused alert reads as
     * « it never arrived » — the defect the `recent` sort already exists to
     * correct — and promoted over a failure it would displace a chain that
     * really is broken.
     */
    const states: CaseState[] = [
      'closed', 'ingested', 'refused', 'failed', 'awaiting_approval', 'actioned', 'enriched',
    ];
    render(
      <AlertQueue
        cases={states.map((state, i) => kase({ alert_id: `ALT-${i}-${state}`, state }))}
        selectedId={null}
        onSelect={() => {}}
      />,
    );

    const order = [...document.querySelectorAll('tbody tr')]
      .map((tr) => tr.querySelector('td .soc-pill')?.textContent?.trim());
    expect(order).toEqual([
      q.states.awaiting_approval,
      q.states.failed,
      q.states.refused,
      q.states.enriched,
      q.states.ingested,
      q.states.actioned,
      q.states.closed,
    ]);
  });

  it('gives every case state a label of its own', () => {
    /*
     * THE SUBTRACTION. `queue.states` is typed `Record<CaseState, string>`, so
     * a state with no label fails the typecheck — but two states sharing one
     * word would pass it, and the State column would then have two rows an
     * operator cannot tell apart. Spelled as literals, this record once agreed
     * perfectly with a `CaseState` that had grown an eighth value.
     */
    const labels = Object.values(q.states);
    expect(labels.length).toBeGreaterThanOrEqual(8);
    expect(new Set(labels).size).toBe(labels.length);
    for (const label of labels) expect(label.trim()).not.toBe('');
  });
});
