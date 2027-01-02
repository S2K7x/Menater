/**
 * @vitest-environment jsdom
 */
/**
 * The half of a case a human owns, on screen — S1.1's status and S1.2's notes.
 *
 * ============================================================================
 * WHAT THIS FILE IS FOR
 *
 * Both halves of M2's human axis shipped server-side on 2026-12-28, each with
 * its store, its route and its own refusal, and each with the same property
 * asserted at two layers: a read that did not happen must never come back as
 * *nobody is working on this case*. That property now has a THIRD layer —
 * the one a person actually reads — and a render is where it is cheapest to
 * lose, because the reassuring sentence is one `??` away from the honest one.
 *
 * So the claims here are paired. For every state that says "nobody has this"
 * there is one that says "nothing answered", asserted to be a DIFFERENT
 * sentence; and for every empty list there is a refused read, asserted to
 * print the server's reason where the list would have been.
 *
 * ============================================================================
 * THE TWO ABSENCES, AND WHY `=== null` IS NOT THE GUARD
 *
 * `AlertCase.triage` is typed `CaseTriage | null`, so testing it against
 * `null` reads as exact. It is not: a field that is ABSENT is `undefined`, and
 * `undefined` fell through to the branch that prints a status. Measured — the
 * first draft of this component crashed on `triage.status` across **twenty**
 * of `case-view.test.tsx`'s claims, with the incident card replaced by an
 * empty `<div>`. That is the worst shape this defect has: the screen a human
 * approves a containment on, gone, because a sub-panel could not read a
 * field. Both spellings of "nothing answered" are claimed below.
 *
 * The same family one layer out: `call()` CASTS the parsed body to the
 * declared type and checks nothing, so a 200 carrying no `notes` array is not
 * an empty list either.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { render } from '../vulnpipe/test-utils.tsx';
import { CaseHuman } from './CaseHuman.tsx';
import { AlertQueue } from './AlertQueue.tsx';
import { consoleDictionary } from '../i18n/console.ts';
import { I18nProvider } from '../i18n/context.tsx';
import { ThemeProvider } from '../theme/context.tsx';
import type { AlertCase, CaseNote, CaseTriage } from '../lib/types.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const EN = consoleDictionary('en');
const H = EN.caseHuman;

const kase = (over: Partial<AlertCase> = {}): AlertCase =>
  ({
    alert_id: 'ALT-2026-0823-0412',
    received_at: '2026-08-23T11:54:07.000Z',
    state: 'awaiting_approval',
    severity: 'high',
    rule_name: 'Multiple failed SSH logins followed by successful auth',
    source_ip: '185.220.101.47',
    dest_ip: '10.12.4.31',
    host: 'srv-bastion-01',
    raw_log: 'Aug 23 11:54:07 web01 sshd[2211]: Accepted password for root',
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
    triage: null,
    ...over,
  }) as unknown as AlertCase;

const triage = (over: Partial<CaseTriage> = {}): CaseTriage => ({
  status: 'open', changed_at: null, changed_by: null, ...over,
});

const note = (over: Partial<CaseNote> = {}): CaseNote => ({
  id: '1',
  body: 'Checked the bastion: the successful auth is the on-call engineer.',
  created_at: '2026-08-23T12:10:00.000Z',
  created_by: 'console_self_declared',
  ...over,
});

/**
 * Drives every request this panel can make, and records them.
 *
 * The notes read is answered by default, because a panel that cannot read its
 * notes prints a refusal — and a test about the TRIAGE half would then be
 * asserting over a screen in a failure state it did not ask for.
 */
function stub(handler: (url: string, init?: RequestInit) => { status?: number; body?: unknown; text?: string } = () => ({})) {
  const calls: Array<{ url: string; method: string; body: string | null }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: RequestInit) => {
    const u = String(url);
    calls.push({
      url: u,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? init.body : null,
    });
    const out = handler(u, init);
    if (out.text !== undefined || out.body !== undefined || out.status !== undefined) {
      return new Response(out.text ?? JSON.stringify(out.body ?? {}), {
        status: out.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    // The default: an empty, readable notes list.
    if (u.includes('/notes')) {
      return new Response(JSON.stringify({ alert_id: 'x', notes: [] }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
  return calls;
}

/** Settles the mount effect, so a claim is not read off a half-rendered panel. */
async function mounted() {
  await act(async () => {});
}

/**
 * The status as the panel PRINTS it, told apart from the three buttons.
 *
 * The control is a segmented picker carrying the same three words, so
 * `getByText('Nobody has it')` is ambiguous by construction — and a test that
 * resolved the ambiguity by reading the pressed BUTTON would be asserting the
 * control against itself. The printed value is the thing a person reads
 * (`CLARITY.md` § 3: a state REPORTS), and it is what these claims are about.
 */
const printed = (c: HTMLElement): string => c.querySelector('.soc-claim-now')?.textContent ?? '';

/* ==========================================================================
 * 1. The status: "nobody has it" and "nothing answered" are different words
 * ========================================================================== */

describe('a triage status nothing answered about is not an unclaimed case', () => {
  it('says so in its own words, and never the unclaimed one', async () => {
    // THE CLAIM. `null` means no database, the sample set, or a
    // `soc_case_triage` the read could not reach. `open` means the table
    // answered and holds no claim. A render that prints the second over the
    // first tells every analyst that every case is free (`D30`).
    stub();
    const { container } = render(<CaseHuman alertCase={kase({ triage: null })} />);
    await mounted();
    expect(printed(container)).toBe('');
    expect(screen.getByText(H.unknown)).toBeTruthy();
    expect(screen.queryByText(H.statuses.open)).toBeNull();
    // And the two strings are not the same string, which is what makes the
    // claim above mean anything.
    expect(H.unknown).not.toBe(H.statuses.open);
  });

  it('says where the reason is, because the reason is not this card’s', async () => {
    stub();
    render(<CaseHuman alertCase={kase({ triage: null })} />);
    await mounted();
    expect(screen.getByText(H.unknownWhy)).toBeTruthy();
  });

  it('treats an ABSENT field the same way, which is how it first crashed', async () => {
    // The measured defect, and the reason the guard is `triage ?? null` rather
    // than `triage === null`: twenty of `case-view.test.tsx`'s claims went red
    // with the card rendered as an empty `<div>`, because every one of its
    // fixtures predates the column.
    stub();
    const withoutTheField = kase();
    delete (withoutTheField as { triage?: unknown }).triage;
    render(<CaseHuman alertCase={withoutTheField} />);
    await mounted();
    expect(screen.getByText(H.unknown)).toBeTruthy();
    expect(screen.queryByText(H.statuses.open)).toBeNull();
  });

  it('offers no status button at all, rather than one the server will refuse', async () => {
    // `CredentialStatus.locked`'s rule, and `McpPanel` is where this console
    // paid for the other direction: with no triage store the write answers
    // 503 and with an unreadable table it throws, so the press cannot land
    // either way. A disabled-looking control that writes nothing is a control
    // somebody presses twice.
    stub();
    render(<CaseHuman alertCase={kase({ triage: null })} />);
    await mounted();
    for (const s of ['open', 'in_progress', 'closed'] as const) {
      expect(screen.queryByRole('button', { name: H.setTo(H.statuses[s]) })).toBeNull();
    }
  });
});

describe('a status the store DID answer', () => {
  it('tells "never taken" apart from "handed back"', async () => {
    // The whole reason `open` is a stored value and not a missing row (`D30`):
    // a case taken and handed back carries a timestamp, a case nobody ever
    // touched carries none, and the status word is identical on both.
    stub();
    const first = render(
      <CaseHuman alertCase={kase({ triage: triage({ status: 'open', changed_at: null }) })} />,
    );
    await mounted();
    expect(printed(first.container)).toBe(H.statuses.open);
    expect(screen.getByText(H.neverClaimed)).toBeTruthy();
    first.unmount();

    stub();
    const second = render(
      <CaseHuman
        alertCase={kase({ triage: triage({ status: 'open', changed_at: '2026-08-23T12:00:00.000Z' }) })}
      />,
    );
    await mounted();
    expect(printed(second.container)).toBe(H.statuses.open);
    expect(screen.queryByText(H.neverClaimed)).toBeNull();
  });

  it('marks the button that matches it, so the control shows the state', async () => {
    stub();
    render(<CaseHuman alertCase={kase({ triage: triage({ status: 'in_progress' }) })} />);
    await mounted();
    const pressed = screen.getByRole('button', { name: H.setTo(H.statuses.in_progress) });
    expect(pressed.getAttribute('aria-pressed')).toBe('true');
    expect(
      screen.getByRole('button', { name: H.setTo(H.statuses.closed) }).getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('renders a status outside the catalogue AS IT CAME, never as undefined', async () => {
    // `CLARITY.md` § 5, and the reason `queue.states` is typed from the union:
    // a value the catalogue has no word for is shown, not blanked. This is
    // what an older browser bundle polling a newer server lands on.
    stub();
    render(
      <CaseHuman
        alertCase={kase({ triage: { status: 'escalated', changed_at: null, changed_by: null } as unknown as CaseTriage })}
      />,
    );
    await mounted();
    expect(screen.getByText('escalated')).toBeTruthy();
    expect(screen.queryByText('undefined')).toBeNull();
  });
});

/* ==========================================================================
 * 2. The write: what it sends, and what it does with the answer
 * ========================================================================== */

describe('claiming a case', () => {
  it('posts the status and NOTHING else — no identity travels from here', async () => {
    // `D13`: the route reads no `by` field, so a client that sent one would be
    // writing an authentication that never happened — and, worse, a field that
    // is silently dropped looks like a feature from this side.
    const calls = stub((u) =>
      u.includes('/triage')
        ? { body: { alert_id: 'ALT-2026-0823-0412', triage: triage({ status: 'in_progress', changed_at: '2026-08-23T12:30:00.000Z', changed_by: 'console_self_declared' }) } }
        : {});
    const user = userEvent.setup();
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();

    await user.click(screen.getByRole('button', { name: H.setTo(H.statuses.in_progress) }));

    const wrote = calls.filter((c) => c.url.includes('/triage'));
    expect(wrote.length).toBe(1);
    expect(wrote[0]!.method).toBe('POST');
    expect(wrote[0]!.url).toContain('/api/cases/ALT-2026-0823-0412/triage');
    expect(JSON.parse(wrote[0]!.body!)).toEqual({ status: 'in_progress' });
  });

  it('shows the status the SERVER answered, not the one that was pressed', async () => {
    // Two spellings of one fact is how the two start disagreeing. The route
    // answers with the row it wrote; the screen prints that row.
    stub((u) =>
      u.includes('/triage')
        ? { body: { alert_id: 'x', triage: triage({ status: 'closed', changed_at: '2026-08-23T12:30:00.000Z' }) } }
        : {});
    const user = userEvent.setup();
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();

    await user.click(screen.getByRole('button', { name: H.setTo(H.statuses.in_progress) }));
    await waitFor(() => expect(screen.getByText(H.saved(H.statuses.closed))).toBeTruthy());
    expect(
      screen.getByRole('button', { name: H.setTo(H.statuses.closed) }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('prints the server’s refusal and leaves the status where it was', async () => {
    // A write that did not land must not look like one that did — and the
    // sentence is the SERVER's, which is the only one that names the cause
    // (`triageFailed(pgCause(err))`).
    stub((u) =>
      u.includes('/triage')
        ? { status: 503, body: { error: 'The triage status could not be saved: relation "soc_case_triage" does not exist.' } }
        : {});
    const user = userEvent.setup();
    render(<CaseHuman alertCase={kase({ triage: triage({ status: 'open' }) })} />);
    await mounted();

    await user.click(screen.getByRole('button', { name: H.setTo(H.statuses.in_progress) }));
    await waitFor(() =>
      expect(screen.getByText(/relation "soc_case_triage" does not exist/)).toBeTruthy());
    expect(
      screen.getByRole('button', { name: H.setTo(H.statuses.open) }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.queryByText(H.saved(H.statuses.in_progress))).toBeNull();
  });

  it('lands its answer in a region that pre-existed the sentence', async () => {
    // `CLARITY.md` § 8: a live region created together with its first message
    // is announced by some screen readers and missed by others, and "sometimes"
    // is not a guarantee. `Announce` is a wrapper that is always in the DOM.
    stub();
    const { container } = render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    const regions = container.querySelectorAll('[role="status"]');
    expect(regions.length).toBe(2);
    for (const r of regions) expect(r.textContent).toBe('');
  });
});

/* ==========================================================================
 * 3. The notes: an empty list is a positive claim
 * ========================================================================== */

describe('the notes panel', () => {
  it('reads the notes of the case it is showing, once', async () => {
    const calls = stub();
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    const reads = calls.filter((c) => c.url.includes('/notes') && c.method === 'GET');
    expect(reads.length).toBe(1);
    expect(reads[0]!.url).toContain('/api/cases/ALT-2026-0823-0412/notes');
  });

  it('says nobody has written one only when the table ANSWERED', async () => {
    stub((u) => (u.includes('/notes') ? { body: { alert_id: 'x', notes: [] } } : {}));
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    expect(screen.getByText(H.noNotes)).toBeTruthy();
  });

  it('prints the server’s reason where the list would have been, and NOT the empty state', async () => {
    // THE CLAIM OF THIS HALF (`D31`). `[]` on a war-room card reads as *nobody
    // has worked on this case*, and an analyst who believes it duplicates
    // whatever is sitting in a table the console could not query. The 503 is
    // the ORDINARY path on an upgrade: `sql/` runs on a database's first start
    // only.
    stub((u) =>
      u.includes('/notes')
        ? { status: 503, body: { error: 'The investigation notes could not be read: relation "soc_case_note" does not exist.' } }
        : {});
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    await waitFor(() =>
      expect(screen.getByText(/relation "soc_case_note" does not exist/)).toBeTruthy());
    expect(screen.queryByText(H.noNotes)).toBeNull();
  });

  it('refuses a 200 whose body carries no list, rather than calling it empty', async () => {
    // `call()` CASTS and checks nothing, so `notes` arrives `undefined` from
    // any 200 that is not this route's — and reading `.length` off it is what
    // replaced the whole card with an empty `<div>`.
    stub((u) => (u.includes('/notes') ? { body: { alert_id: 'x' } } : {}));
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    await waitFor(() => expect(screen.getByText(H.notesUnread)).toBeTruthy());
    expect(screen.queryByText(H.noNotes)).toBeNull();
    // The card is still a card: the panel's own heading is on screen. By ROLE,
    // because `Explain`'s bubble repeats the label it is given inside a
    // `<strong>` — a definition exists once, and it prints its own title.
    expect(screen.getByRole('heading', { name: new RegExp(H.notesTitle) })).toBeTruthy();
  });

  it('never files the refusal behind a fold', async () => {
    // `CLARITY.md` § 3 and § 8: a failure never folds, and a region inside a
    // closed `<details>` is ABSENT from the accessibility tree — so a refusal
    // there could not even be heard. Asserted structurally, because jsdom
    // hides nothing.
    stub((u) =>
      u.includes('/notes') ? { status: 503, body: { error: 'The notes table did not answer.' } } : {});
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    const said = await screen.findByText('The notes table did not answer.');
    expect(said.closest('details')).toBeNull();
  });

  it('shows what somebody wrote, and who the server says wrote it', async () => {
    stub((u) =>
      u.includes('/notes')
        ? { body: { alert_id: 'x', notes: [note(), note({ id: '2', body: 'Second look: nothing on the host.' })] } }
        : {});
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    expect(screen.getByText(/the on-call engineer/)).toBeTruthy();
    expect(screen.getByText(/Second look/)).toBeTruthy();
    expect(screen.getByText(H.notesCount(2))).toBeTruthy();
  });
});

/* ==========================================================================
 * 3b. Three things only the RENDERED screen said
 *
 * Every claim in this block was written after looking at the built card in
 * Chromium, and none of them could have come from reading the component.
 * `CLARITY.md` § 7 is the rule: reading components does not find these.
 * ========================================================================== */

describe('what the screen said that the source did not', () => {
  it('never paints the status picker in the accent, which means something WAITS on you', async () => {
    // Measured on the rendered card: the chosen status was a `soc-primary`,
    // i.e. a SOLID `--accent` block, on a card whose approval panel is
    // bordered in the same token — and it was the loudest thing in the
    // column, on a case that wanted nothing from anybody. `styles.css` rule 4
    // reserves the accent for something waiting on a human.
    stub();
    const { container } = render(
      <CaseHuman alertCase={kase({ triage: triage({ status: 'in_progress' }) })} />,
    );
    await mounted();
    const buttons = [...container.querySelectorAll('.soc-claim-set button')];
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    expect(buttons.filter((b) => b.className.includes('soc-primary')).length).toBe(0);
    // And the chosen one is still marked — by the attribute the stylesheet
    // reads, so the state is not carried by a colour at all.
    expect(buttons.filter((b) => b.getAttribute('aria-pressed') === 'true').length).toBe(1);
  });

  it('prints a note’s exact moment, not only how long ago it was', async () => {
    // « 131d ago » is what the card printed for every note on a case more
    // than a day old. A note is append-only because it OUTLIVES the
    // investigation, and a number of days is not a record of when anything
    // happened.
    stub((u) =>
      u.includes('/notes') ? { body: { alert_id: 'x', notes: [note({ created_at: '2026-08-23T12:10:00.000Z' })] } } : {});
    const { container } = render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    const at = container.querySelector('.soc-note-at');
    expect(at, 'the note carries an absolute stamp').toBeTruthy();
    expect(at!.textContent).toContain('2026');
    // The relative form stays beside it: it is what tells two notes apart at
    // a glance, and it is a DIFFERENT element, so the rule that keeps the
    // stamp's spelling cannot take it with it.
    expect(container.querySelector('.soc-note-meta')!.textContent).toMatch(/ago|in /);
  });

  it('gives the provenance a word instead of printing the identifier', async () => {
    // `created_by` is `console_self_declared` on every row until `S2.1`, and
    // the rule around it uppercases what it is given: the card read « BY
    // CONSOLE_SELF_DECLARED », a pipeline identifier shown raw and dressed as
    // a username. `CLARITY.md` § 5.
    stub((u) =>
      u.includes('/notes') ? { body: { alert_id: 'x', notes: [note({ created_by: 'console_self_declared' })] } } : {});
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    expect(screen.getByText(new RegExp(H.noteBy(H.provenance.console_self_declared!)))).toBeTruthy();
    expect(screen.queryByText(/console_self_declared/)).toBeNull();
  });

  it('renders a provenance it has no word for AS IT CAME', async () => {
    // The other half of the same rule, and what a note written by a signed-in
    // approver will land on once `S2.1` exists.
    stub((u) =>
      u.includes('/notes') ? { body: { alert_id: 'x', notes: [note({ created_by: 'oidc:alice' })] } } : {});
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    expect(screen.getByText(/oidc:alice/)).toBeTruthy();
    expect(screen.queryByText(/undefined/)).toBeNull();
  });

  it('keeps the stamp out of the uppercase rule that wraps it', async () => {
    // `text-transform` REWRITES what it is given — the trap that made the
    // console name a file that does not exist. Claimed over the stylesheet,
    // because jsdom applies no cascade; and the selector names its parent,
    // since both classes are (0,1,0) and source order is not a thing to rest
    // on.
    const css = readFileSync(join(import.meta.dirname, '..', 'styles.css'), 'utf8');
    expect(css).toMatch(/\.soc-note-meta\s+\.soc-note-at\s*\{[^}]*text-transform:\s*none/);
    expect(css).toMatch(/\.soc-note-meta\s*\{[^}]*text-transform:\s*uppercase/);
  });
});

describe('adding a note', () => {
  it('posts the trimmed body and nothing else', async () => {
    const calls = stub((u, init) =>
      u.includes('/notes') && init?.method === 'POST'
        ? { body: { alert_id: 'x', note: note({ id: '7', body: 'Nothing on the host.' }) } }
        : u.includes('/notes') ? { body: { alert_id: 'x', notes: [] } } : {});
    const user = userEvent.setup();
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();

    await user.type(screen.getByPlaceholderText(H.notePlaceholder), '  Nothing on the host.  ');
    await user.click(screen.getByRole('button', { name: new RegExp(H.noteAdd) }));

    const wrote = calls.filter((c) => c.url.includes('/notes') && c.method === 'POST');
    expect(wrote.length).toBe(1);
    expect(JSON.parse(wrote[0]!.body!)).toEqual({ body: 'Nothing on the host.' });
  });

  it('adds the row the server answered with, to the list already on screen', async () => {
    stub((u, init) =>
      u.includes('/notes') && init?.method === 'POST'
        ? { body: { alert_id: 'x', note: note({ id: '7', body: 'The server’s own copy.' }) } }
        : u.includes('/notes') ? { body: { alert_id: 'x', notes: [note()] } } : {});
    const user = userEvent.setup();
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();

    await user.type(screen.getByPlaceholderText(H.notePlaceholder), 'whatever was typed');
    await user.click(screen.getByRole('button', { name: new RegExp(H.noteAdd) }));

    // The row the route WROTE, not the text that was typed: the two differ
    // here on purpose, because the server trims and the server timestamps.
    await waitFor(() => expect(screen.getByText('The server’s own copy.')).toBeTruthy());
    expect(screen.queryByText('whatever was typed')).toBeNull();
    expect(screen.getByText(H.notesCount(2))).toBeTruthy();
  });

  it('prints the server’s refusal and keeps the text in the box', async () => {
    // The cap lives on the server (`NOTE_MAX_CHARS`, pinned against the
    // database's own CHECK) and nothing here spells it — so the refusal IS the
    // feedback, and losing the typed note along with it would make the limit
    // cost more than it saves.
    stub((u, init) =>
      u.includes('/notes') && init?.method === 'POST'
        ? { status: 400, body: { error: 'A note is at most 4000 characters; this one is 4210.' } }
        : u.includes('/notes') ? { body: { alert_id: 'x', notes: [] } } : {});
    const user = userEvent.setup();
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();

    const box = screen.getByPlaceholderText(H.notePlaceholder) as HTMLTextAreaElement;
    await user.type(box, 'a long one');
    await user.click(screen.getByRole('button', { name: new RegExp(H.noteAdd) }));

    await waitFor(() => expect(screen.getByText(/at most 4000 characters/)).toBeTruthy());
    expect(box.value).toBe('a long one');
    expect(screen.queryByText(H.noteAdded)).toBeNull();
  });

  it('offers no press for a blank note, which the server would refuse anyway', async () => {
    stub();
    const user = userEvent.setup();
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    const add = screen.getByRole('button', { name: new RegExp(H.noteAdd) });
    expect(add.hasAttribute('disabled')).toBe(true);
    await user.type(screen.getByPlaceholderText(H.notePlaceholder), '   ');
    expect(add.hasAttribute('disabled')).toBe(true);
    await user.type(screen.getByPlaceholderText(H.notePlaceholder), 'x');
    expect(add.hasAttribute('disabled')).toBe(false);
  });

  it('keeps offering the form when the READ failed, because a write is a second statement', async () => {
    // A table the console could not SELECT from may still take an INSERT, and
    // the refusal that comes back names itself. What is refused rather than
    // offered is the control whose refusal is already known — the triage
    // buttons, where `triage === null` is the store saying it is not there.
    stub((u) =>
      u.includes('/notes') ? { status: 503, body: { error: 'The notes table did not answer.' } } : {});
    render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    await screen.findByText('The notes table did not answer.');
    expect(screen.getByPlaceholderText(H.notePlaceholder)).toBeTruthy();
  });
});

describe('moving to another case', () => {
  it('re-reads, and shows no note of the case it just left', async () => {
    // The card is keyed per case in `App.tsx`, but the prop can change under
    // the component too — and a note from the previous case under a new title
    // is the worst kind of wrong, because nothing about it looks wrong.
    const calls = stub((u) =>
      u.includes('ALT-2026-0823-0412/notes')
        ? { body: { alert_id: 'a', notes: [note({ body: 'Belongs to the first case.' })] } }
        : u.includes('/notes') ? { body: { alert_id: 'b', notes: [] } } : {});
    // The rerender carries the PROVIDERS, which `render` from `test-utils`
    // wraps around the root: handing `rerender` a bare `<CaseHuman>` replaces
    // that root, and the component throws *useI18n must be used inside
    // <I18nProvider>* — measured. `readability.test.tsx` records the mirror of
    // this, where the wrapper is what must NOT be re-mounted.
    const { rerender } = render(<CaseHuman alertCase={kase({ triage: triage() })} />);
    await mounted();
    expect(screen.getByText('Belongs to the first case.')).toBeTruthy();

    rerender(
      <ThemeProvider>
        <I18nProvider initialLocale="en">
          <CaseHuman alertCase={kase({ alert_id: 'ALT-OTHER', triage: triage() })} />
        </I18nProvider>
      </ThemeProvider>,
    );
    await mounted();
    await waitFor(() => expect(screen.getByText(H.noNotes)).toBeTruthy());
    expect(screen.queryByText('Belongs to the first case.')).toBeNull();
    expect(calls.filter((c) => c.url.includes('/notes') && c.method === 'GET').length).toBe(2);
  });
});

/* ==========================================================================
 * 4. The same fact on the QUEUE, where it is read rather than set
 *
 * The control is on the card and the fact is on the queue, which is `D35`:
 * the rows of this table are clickable (clicking one opens the case), so a
 * write control inside a row is a mis-press away from claiming somebody
 * else's case — and what a scanning analyst needs from forty rows is the
 * exception, not a status on every one of them.
 * ========================================================================== */

const rowOf = (id: string): HTMLElement =>
  screen.getByText(id, { exact: false }).closest('tr') as HTMLElement;

describe('the human’s claim on the triage queue', () => {
  const queued = (over: Partial<AlertCase> = {}) =>
    kase({ alert_id: 'ALT-QUEUE-1', state: 'closed', ...over });

  it('prints a claim for a case somebody has', () => {
    render(
      <AlertQueue
        cases={[queued({ triage: triage({ status: 'in_progress', changed_at: '2026-08-23T12:00:00.000Z' }) })]}
        selectedId={null}
        onSelect={() => {}}
      />,
    );
    expect(within(rowOf('ALT-QUEUE-1')).getByText(H.statuses.in_progress)).toBeTruthy();
  });

  it('prints a claim for a case a human has filed', () => {
    render(
      <AlertQueue
        cases={[queued({ triage: triage({ status: 'closed', changed_at: '2026-08-23T12:00:00.000Z' }) })]}
        selectedId={null}
        onSelect={() => {}}
      />,
    );
    expect(within(rowOf('ALT-QUEUE-1')).getByText(H.statuses.closed)).toBeTruthy();
  });

  it('prints NOTHING for the table’s resting state, which is forty rows of it', () => {
    // `open` is an answer and it is the answer on almost every row. A word
    // saying so names nothing and buries the one row that IS taken — which is
    // the whole reason this column exists.
    render(
      <AlertQueue cases={[queued({ triage: triage({ status: 'open' }) })]} selectedId={null} onSelect={() => {}} />,
    );
    expect(within(rowOf('ALT-QUEUE-1')).queryByText(H.statuses.open)).toBeNull();
  });

  it('invents nothing for a case nothing answered about', () => {
    // THE CLAIM. `triage: null` is the state every row is in with no database
    // — the sample set, and what `npm run smoke` and every evaluator see — and
    // a row that printed "Nobody has it" there would be the console saying a
    // case is free on the strength of a table nobody queried. The reason
    // travels to the Health block instead (`findingTriageUnreadable`), once
    // per screen rather than once per row.
    render(
      <AlertQueue cases={[queued({ triage: null })]} selectedId={null} onSelect={() => {}} />,
    );
    const row = within(rowOf('ALT-QUEUE-1'));
    for (const s of ['open', 'in_progress', 'closed'] as const) {
      expect(row.queryByText(H.statuses[s])).toBeNull();
    }
    expect(row.queryByText(H.unknown)).toBeNull();
  });

  it('writes nothing from a row: the queue carries no triage control', () => {
    // `D35`. A row's own `onClick` opens the case, so a button inside it would
    // need `stopPropagation` and a mis-press would write a claim on somebody
    // else's case in a table that grants no DELETE.
    const { container } = render(
      <AlertQueue
        cases={[queued({ triage: triage({ status: 'in_progress' }) })]}
        selectedId={null}
        onSelect={() => {}}
      />,
    );
    expect(container.querySelectorAll('tbody button').length).toBe(0);
  });

  it('spells the status out of the card’s own catalogue, so the two cannot drift', () => {
    // One fact, two screens: a second spelling here is how the queue comes to
    // say « Taken » about a case the card calls « In progress ».
    const { container } = render(
      <AlertQueue
        cases={[queued({ triage: triage({ status: 'in_progress' }) })]}
        selectedId={null}
        onSelect={() => {}}
      />,
    );
    const claim = container.querySelector('.soc-claim');
    expect(claim).toBeTruthy();
    expect(claim!.textContent).toBe(H.statuses.in_progress);
  });
});
