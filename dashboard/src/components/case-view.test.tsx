/**
 * @vitest-environment jsdom
 */
/**
 * Tests de la carte d'incident.
 *
 * ============================================================================
 * CE QU'ILS PROTÈGENT
 *
 * C'est l'écran sur lequel un humain approuve ou refuse une action. Ce qu'il
 * montre des OBSERVABLES décide de ce que cette personne croit savoir, et deux
 * façons de se tromper n'y lèvent aucune erreur :
 *
 *   - taire un champ absent, ce qui le fait passer pour inexistant plutôt que
 *     pour vide — alors que « la donnée manquante est montrée comme
 *     manquante » ;
 *   - taire l'HÔTE, qui est la machine qu'une isolation viserait quand
 *     l'alerte ne porte pas d'adresse de destination. C'est le cas le plus
 *     courant, et c'était le cas jusqu'ici : le champ n'existait nulle part,
 *     ni dans le modèle, ni à l'écran.
 * ============================================================================
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { render } from '../vulnpipe/test-utils.tsx';
import { CaseView } from './CaseView.tsx';
import type { AlertCase, Approval } from '../lib/types.ts';

afterEach(cleanup);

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
    ...over,
  }) as unknown as AlertCase;

/** Le libellé et sa valeur vivent dans le même `<span>`. */
const fieldValue = (label: string): string => {
  const el = screen.getByText(label).closest('span');
  return (el?.textContent ?? '').replace(label, '').trim();
};

describe("la carte nomme la machine qu'une isolation viserait", () => {
  it("affiche l'hôte à côté des deux adresses", () => {
    render(<CaseView alertCase={kase()} onRefresh={() => {}} />);
    expect(fieldValue('Host')).toBe('srv-bastion-01');
    expect(fieldValue('Source')).toBe('185.220.101.47');
    expect(fieldValue('Destination')).toBe('10.12.4.31');
  });

  it("montre l'hôte absent COMME absent, au lieu de masquer la ligne", () => {
    // Masquer la ligne ferait croire que le champ n'existe pas. Le tiret dit
    // que la détection n'a nommé aucune machine — ce qui est précisément ce
    // qu'un approbateur doit savoir avant d'autoriser une isolation.
    render(<CaseView alertCase={kase({ host: null })} onRefresh={() => {}} />);
    expect(screen.getByText('Host')).toBeTruthy();
    expect(fieldValue('Host')).toBe('—');
  });

  it("n'invente pas d'hôte à partir de l'adresse de destination", () => {
    // Les deux champs répondent à deux questions différentes. Recopier l'une
    // dans l'autre donnerait une cible d'isolation qui n'a jamais été observée.
    render(<CaseView alertCase={kase({ host: null, dest_ip: '10.12.4.31' })} onRefresh={() => {}} />);
    expect(fieldValue('Host')).toBe('—');
    expect(fieldValue('Destination')).toBe('10.12.4.31');
  });
});

describe("l'identité de l'alerte est lisible sans dépliage", () => {
  it("porte l'identifiant et la règle qui a déclenché", () => {
    render(<CaseView alertCase={kase()} onRefresh={() => {}} />);
    expect(fieldValue('Id')).toBe('ALT-2026-0823-0412');
    expect(
      screen.getByText('Multiple failed SSH logins followed by successful auth'),
    ).toBeTruthy();
  });
});

/**
 * J0.3 — the card names the code that runs on this machine.
 *
 * Two failures are possible here and neither raises an error:
 *
 *   - saying WHICH repository without saying WHAT matched, which makes the
 *     claim uncheckable at the moment it matters most;
 *   - printing "not in the inventory" on a card of an install that has not
 *     filled the table in, which puts a line nobody can act on at the top of
 *     every incident.
 */
describe('the code that runs on the machine', () => {
  const withRepo = () =>
    kase({
      repository: {
        service: 'orders-api',
        repository: '/srv/src/orders-api',
        matched_on: 'host',
        matched_value: 'srv-bastion-01',
      },
    });

  it('names the service, the target, and what matched', () => {
    render(<CaseView alertCase={withRepo()} onRefresh={() => {}} />);
    expect(screen.getByText('orders-api')).toBeTruthy();
    expect(screen.getByText('/srv/src/orders-api')).toBeTruthy();
    // The value that matched sits in the SAME sentence as the field that
    // matched: "matched on the host" alone would not say on which host, and
    // the hostname alone is already elsewhere on the card.
    expect(screen.getByText(/matched on the host/).textContent).toContain('srv-bastion-01');
  });

  it('says NOTHING when the inventory knows nothing about the machine', () => {
    render(<CaseView alertCase={kase({ repository: null })} onRefresh={() => {}} />);
    expect(screen.queryByText('Code running here')).toBeNull();
  });

  it('hands the repository over, and starts no scan', () => {
    const asked: string[] = [];
    render(
      <CaseView alertCase={withRepo()} onRefresh={() => {}} onAnalyse={(r) => asked.push(r)} />,
    );
    const button = screen.getByRole('button', { name: /Analyse this code/ });
    button.click();
    // The button PREPARES an analysis. Launching one is spending money, and it
    // stays the operator's click on the Code tab.
    expect(asked).toEqual(['/srv/src/orders-api']);
  });

  it('keeps the information when there is nowhere to jump to', () => {
    // Same rule as the Lookup jump above it: the fact is worth showing even
    // where the destination tab is not reachable.
    render(<CaseView alertCase={withRepo()} onRefresh={() => {}} />);
    expect(screen.getByText('/srv/src/orders-api')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Analyse this code/ })).toBeNull();
  });

  /**
   * J0.1's other half — a case opened by promoting a scan finding. It has no
   * host, so nothing above could ever have named it; what names it is the scan
   * it came out of.
   */
  describe('when the case came out of a scan', () => {
    const fromScan = () =>
      kase({
        host: null,
        repository: {
          service: null,
          repository: '/srv/src/orders-api',
          matched_on: 'scan_target' as const,
          matched_value: 'scan-77',
        },
      });

    it('names the scan rather than claiming an observable matched', () => {
      render(<CaseView alertCase={fromScan()} onRefresh={() => {}} />);
      expect(screen.getByText('/srv/src/orders-api')).toBeTruthy();
      // "matched on …" would send somebody looking for the observable that did
      // it, and this case carries none.
      expect(screen.queryByText(/matched on/)).toBeNull();
      expect(screen.getByText(/the scan this case came from/).textContent)
        .toContain('scan-77');
    });

    it('prints no service, rather than the target a second time', () => {
      const { container } = render(<CaseView alertCase={fromScan()} onRefresh={() => {}} />);
      // Nobody has told us what this service is called: the inventory holds
      // that name and is keyed on machines this alert does not have.
      expect(container.querySelector('.soc-inv-service')).toBeNull();
      expect(container.querySelectorAll('.soc-inv-target')).toHaveLength(1);
    });

    it('hands the scanned target to the Code tab, and starts nothing', () => {
      const asked: string[] = [];
      render(
        <CaseView alertCase={fromScan()} onRefresh={() => {}} onAnalyse={(r) => asked.push(r)} />,
      );
      screen.getByRole('button', { name: /Analyse this code/ }).click();
      expect(asked).toEqual(['/srv/src/orders-api']);
    });
  });

  /**
   * J0.2 — WHY this alert is worth reading that code for.
   *
   * The offer was previously made on every case the inventory matched: the
   * same button on a brute force against SSH as on an exploited endpoint. Two
   * ways of getting it wrong, and again neither raises an error.
   *
   *   - offering the code with no reason, which is the state before this
   *     change and reads as noise on every card;
   *   - offering a scan without saying what it looks for, so a report finding
   *     nothing is read as "the code is fine" about an injection nobody
   *     looked for. Same rule as `clean` requiring a source that ANSWERED.
   */
  describe('why this alert is worth reading the code for', () => {
    const LEAD = { technique_id: 'T1190', technique: 'Exploit Public-Facing Application' };

    const exploited = () =>
      kase({
        code_lead: LEAD,
        repository: {
          service: 'orders-api',
          repository: '/srv/src/orders-api',
          matched_on: 'host',
          matched_value: 'srv-bastion-01',
        },
      });

    it('names the technique that made it say so', () => {
      const { container } = render(<CaseView alertCase={exploited()} onRefresh={() => {}} />);
      const lead = container.querySelector('.soc-inv-lead');
      expect(lead).not.toBeNull();
      // The claim is checkable: the technique it names is printed on the card
      // as well, under the note saying the tagging is inferred.
      expect(lead!.textContent).toContain('T1190');
      expect(lead!.textContent).toContain('Exploit Public-Facing Application');
    });

    it('says what the analysis looks for before anyone pays for it', () => {
      const { container } = render(<CaseView alertCase={exploited()} onRefresh={() => {}} />);
      const lead = container.querySelector('.soc-inv-lead')!;
      expect(lead.textContent!.toLowerCase()).toContain('access control');
    });

    it('offers no reason on an alert that carries none', () => {
      const { container } = render(
        <CaseView alertCase={kase({
          code_lead: null,
          repository: {
            service: 'orders-api',
            repository: '/srv/src/orders-api',
            matched_on: 'host',
            matched_value: 'srv-bastion-01',
          },
        })} onRefresh={() => {}} />,
      );
      // The plain jump stays — J0.3's line is "here is the code that runs on
      // this machine", which is true whatever the alert is about.
      expect(container.querySelector('.soc-inv-target')).not.toBeNull();
      expect(container.querySelector('.soc-inv-lead')).toBeNull();
    });

    it('stays silent when there is no code to point at', () => {
      // A sentence saying the flaw may be in the code, with no code named, is
      // a line nobody can act on — the same reason J0.3 prints nothing at all
      // on an install that has not filled the inventory in.
      const { container } = render(
        <CaseView alertCase={kase({ code_lead: LEAD, repository: null })} onRefresh={() => {}} />,
      );
      expect(container.querySelector('.soc-inv-lead')).toBeNull();
    });
  });
});

/* ==========================================================================
 * THE APPROVAL BANNER, WHOSE "ACCEPTED" BRANCH HAD NEVER RENDERED
 *
 * These cases are written by hand on purpose, and that is safe HERE: the
 * boundary under test is `AlertCase` → screen, and `AlertCase` is a declared
 * type. The boundary that a hand-written fixture cannot police is the one
 * above it — a node's output → `AlertCase` — and that is why the approval is
 * driven through the real pipeline in `engine/pipeline-to-case.test.ts`.
 *
 * It mattered: `cases.ts` read the settled approval under names the transform
 * does not write, so `outcome` was `rejected` for every answer a human gave,
 * `approver` was `null` and `triggers` was empty. Everything below rendered
 * one way and only one way — an orange warning saying "Declined by unknown",
 * with no reason and no list of why the person had been asked.
 * ========================================================================== */

const APPROVED: Approval = {
  requested_action: 'isolate_host_temporary',
  intent: 'Isolate srv-bastion-01 while the session is investigated.',
  blast_radius: 'The host loses network access. Sessions are cut.',
  rollback_plan: 'Reverts by itself after the TTL, or by hand.',
  triggers: ['confidence 0.71 < 0.85', 'a containment action is proposed'],
  outcome: 'approved',
  approver: {
    slack_username: 'alice', slack_user_id: null,
    responded_at: '2026-08-23T12:01:00.000Z',
    identity_source: 'console_self_declared', signature_verified: false,
  },
  human_reasoning: 'Confirmed with the owner: this login was not theirs.',
  timeout_minutes: 45,
  requested_at: '2026-08-23T11:55:00.000Z',
};

describe('an answered approval says what the human actually answered', () => {
  it('reads as accepted, by the person who accepted it, for their reason', () => {
    render(<CaseView alertCase={kase({ state: 'closed', executed: true, approval: APPROVED })} onRefresh={() => {}} />);

    expect(screen.getByText('Accepted by alice')).toBeTruthy();
    expect(screen.getByText(/Confirmed with the owner/)).toBeTruthy();
    // The two sentences the card used to show instead, on every approval.
    expect(screen.queryByText('Declined by unknown')).toBeNull();
    expect(screen.queryByText('No reason given.')).toBeNull();
  });

  it('shows why the person was asked, which is the case for asking them', () => {
    render(<CaseView alertCase={kase({ state: 'closed', executed: true, approval: APPROVED })} onRefresh={() => {}} />);

    expect(screen.getByText('Why you are being asked')).toBeTruthy();
    expect(screen.getByText(/confidence 0.71 < 0.85/)).toBeTruthy();
  });

  it('still reads as declined when it was declined', () => {
    // The control: the defect was a constant, so the fix must not be one.
    const declined: Approval = { ...APPROVED, outcome: 'rejected' };
    render(<CaseView alertCase={kase({ state: 'closed', approval: declined })} onRefresh={() => {}} />);

    expect(screen.getByText('Declined by alice')).toBeTruthy();
    expect(screen.queryByText('Accepted by alice')).toBeNull();
  });
});

/* ==========================================================================
 * THE TWO BUTTONS, AND WHETHER ANYBODY CAN PRESS THEM
 *
 * `ApprovalPanel` computes `canSubmit = approver.trim() && Boolean(execId)
 * && !busy`, with `execId = approval.execution_id`. `cases.ts` did not write
 * that field, so both controls rendered disabled on every case the pipeline
 * produced — and nothing said why, because the other term of the same `&&` is
 * the operator's own name: a greyed-out button is indistinguishable from "you
 * have not typed your identifier yet". Only `demo.ts` set it, which is why the
 * screen looked right in demonstration mode.
 *
 * The server half — that `buildCases` writes the field, and that the route
 * accepts what it writes — is driven through the real pipeline in
 * `server/approval-route.test.ts`. What only a mount can show is the link
 * between them: that this panel posts the identifier the card carries, to the
 * address the route answers on.
 * ========================================================================== */

const PENDING: Approval = {
  ...APPROVED,
  outcome: 'pending',
  approver: null,
  human_reasoning: null,
  // A run id, as `cases.ts` writes it. NEVER a wait token: that one resolves
  // the approval once and irreversibly, and this object is answered to the
  // assistant and to every MCP client.
  execution_id: 'run-04-7f3c',
};

describe('an approval still waiting for an answer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts the identifier the card carries, to the run it belongs to', async () => {
    /*
     * Both tests here pass before the fix as well as after, and deliberately:
     * this panel was never the wrong half. What they pin is the LINK — that
     * the address is built out of `approval.execution_id` and nothing else —
     * so the server-side fix cannot be undone by a panel that starts sending
     * something of its own. The red half of the change is in
     * `server/approval-route.test.ts`, where the field did not exist.
     */
    /*
     * `seen` collects the APPROVAL requests and not every request the card
     * makes, since S1.2's panel reads `GET /api/cases/:id/notes` when the card
     * mounts. The claim is unchanged and so is its exactness — it is about the
     * address this panel posts to, built out of `approval.execution_id` and
     * nothing else — and the notes read has claims of its own in
     * `case-human.test.tsx`. Widening this to "every request" would make it a
     * second, vaguer test of the whole card.
     */
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (url: unknown) => {
      if (String(url).includes('/api/approvals/')) seen.push(String(url));
      return new Response(JSON.stringify({ ok: true, detail: 'Decision relayed to the pipeline.' }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    });

    const user = userEvent.setup();
    render(<CaseView alertCase={kase({ approval: PENDING })} onRefresh={() => {}} />);

    const accept = screen.getByRole('button', { name: /Accept/ });
    // The defect, from the operator's side: before their name is typed the
    // button is legitimately disabled — and it stayed disabled afterwards.
    expect(accept.hasAttribute('disabled')).toBe(true);

    await user.type(screen.getByPlaceholderText('@first.last'), 'alice');
    expect(accept.hasAttribute('disabled')).toBe(false);

    await user.click(accept);
    expect(seen).toEqual(['/api/approvals/run-04-7f3c/resume']);
  });

  it('refuses to answer an approval it has no identifier for', async () => {
    /*
     * The control, and it claims the other side on purpose: it passes before
     * the fix as well as after. A panel that submitted anyway would post
     * `/api/approvals/undefined/resume` — a request about nothing, answered
     * 404, reported to the operator as a decision that did not land. Refusing
     * is right; what was wrong is that the field was never filled.
     */
    /*
     * `seen` collects the APPROVAL requests and not every request the card
     * makes, since S1.2's panel reads `GET /api/cases/:id/notes` when the card
     * mounts. The claim is unchanged and so is its exactness — it is about the
     * address this panel posts to, built out of `approval.execution_id` and
     * nothing else — and the notes read has claims of its own in
     * `case-human.test.tsx`. Widening this to "every request" would make it a
     * second, vaguer test of the whole card.
     */
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (url: unknown) => {
      if (String(url).includes('/api/approvals/')) seen.push(String(url));
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const user = userEvent.setup();
    const orphan: Approval = { ...PENDING, execution_id: null };
    render(<CaseView alertCase={kase({ approval: orphan })} onRefresh={() => {}} />);

    await user.type(screen.getByPlaceholderText('@first.last'), 'alice');
    const accept = screen.getByRole('button', { name: /Accept/ });
    expect(accept.hasAttribute('disabled')).toBe(true);
    expect(seen).toEqual([]);
  });
});
