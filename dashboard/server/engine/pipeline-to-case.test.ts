/**
 * The real pipeline, and the case the console builds out of it.
 *
 * ============================================================================
 * THE CLASS OF DEFECT THIS FILE EXISTS TO CLOSE
 *
 * `cases.ts` reads named node outputs — and then reads NAMED FIELDS inside
 * them. `cases.test.ts` checks the node ids against the workflow definitions,
 * so a renamed node fails a test. Nothing checked the field names, and every
 * fixture in that file was written by hand from the same memory that wrote the
 * reader. Three defects got through that way, all found by injecting a real
 * alert and reading the screen:
 *
 *   - `validation.valid` where the transform writes `validation_ok`, so a
 *     REJECTED alert's stage note said "received and validated";
 *   - `tuning.routing_outcome`, which that transform does not produce at all;
 *   - `row_id` read as a number when Postgres hands back `bigint` as a string.
 *
 * A hand-written fixture cannot catch any of those, because it is written by
 * the same person making the same assumption. So this file writes NO fixture:
 * it runs the actual workflows through the actual engine, hands the resulting
 * runs and steps to `buildCases`, and asserts on what an operator would see.
 * ============================================================================
 */

import { describe, expect, it, vi } from 'vitest';

import { Engine } from './engine.ts';
import { MemoryRunStore } from './store.ts';
import { buildRegistry } from './transforms/registry.ts';
import { pureHandlers } from './nodes/pure.ts';
import { ioHandlers } from './nodes/io.ts';
import { controlHandlers } from './nodes/control.ts';
import { PIPELINE_WORKFLOWS } from './workflows/pipeline.ts';
import { ROUTING_WORKFLOWS } from './workflows/routing.ts';
import { buildCases, replayPayload, CASE_INPUTS, CASE_OUTPUTS } from './cases.ts';
import { computeMetrics } from '../snapshot.ts';
import { DEFAULT_LOCALE, messages } from '../i18n.ts';
import { OUTPUT_NOT_READ } from './types.ts';
import type { RunRecord, StepRecord } from './types.ts';

const NOW = new Date('2026-09-04T10:00:00.000Z');

/**
 * The whole pipeline, on an in-memory store.
 *
 * Only the OUTSIDE is stubbed — the database, the model, Slack, HTTP. Every
 * transform, every guardrail and every wire is the real one, which is the only
 * way a field-name mismatch can surface.
 */
function assemble(
  opts: {
    rules?: unknown[]; dedup?: boolean; live?: boolean; chatRefuses?: boolean;
    /** The deduplication store does not answer at all: the door leaves by `respond-500`. */
    dedupDown?: boolean;
  } = {},
) {
  const store = new MemoryRunStore();
  /** Every address the pipeline dialled, so a live run can be checked. */
  const calls: string[] = [];
  const vars = new Map<string, unknown>([
    ['pipeline.shadowMode', opts.live !== true],
    // DELIBERATELY NOT 30 when live. `cases.ts` invented 30 when it could not
    // read the deadline, so a test configured at 30 would have agreed with the
    // defect by coincidence.
    ['approval.timeoutMinutes', opts.live === true ? 45 : 30],
    ['isolation.ttlMinutes', 60],
    ['shadow.exitThreshold', 50],
    ['slack.approvalChannel', '#soc-approvals'],
    ['slack.escalationChannel', '#soc-escalation'],
    ['slack.warningsChannel', '#soc-warnings'],
    ['slack.criticalChannel', '#soc-critical'],
    ['endpoint.isolation', opts.live === true ? 'https://edr.test/isolate' : ''],
    ['endpoint.ticket', ''],
    ['errors.windowMinutes', 60],
    ['errors.systemicThreshold', 5],
    ['errors.suppressMinutes', 30],
    ['llm.model', 'test/model'],
  ]);

  let auditRow = 1000;
  const deps = {
    transforms: buildRegistry({
      now: () => NOW,
      resumeUrl: (runId: string) => `https://console.test/?run=${runId}`,
    }),
    vars: () => vars,
    now: () => NOW,
    // No model key: the pipeline takes its fail-safe verdict, which is the
    // state a fresh install is actually in. A live run needs the chat
    // credential and nothing else: the approval wait is reached only through a
    // request that was POSTED, so without it the graph escalates instead.
    secret: (name: string) => (opts.live === true && name === 'slack.botToken' ? 'xoxb-test' : undefined),
    // The wait's token, fixed so the test can answer the question the pipeline
    // asked, exactly as the console's approval route does.
    newToken: () => 'approval-token',
    fetch: (async (url: string) => {
      calls.push(String(url));
      if (opts.chatRefuses === true && String(url).includes('slack.com')) {
        // THE SHAPE A SLACK REFUSAL ACTUALLY TAKES: HTTP 200 with
        // `ok: false`. The status code says nothing — that is the trap
        // CLAUDE.md records about this transport — so the node reads the
        // envelope, throws, and `post-approval` leaves by its `error` port.
        return new Response('{"ok":false,"error":"channel_not_found"}', {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{"ok":true,"ts":"1"}', {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof globalThis.fetch,
    query: async (sql: string) => {
      if (sql.includes('soc_ingested_alerts')) {
        // THROWN, not answered falsely: `read-dedup` has to leave by its error
        // port for the door to reach `respond-500`, and a stub that returns
        // `is_duplicate: false` would exercise the accepting branch instead.
        if (opts.dedupDown === true) throw new Error('connection refused');
        return [{ is_duplicate: opts.dedup === true }];
      }
      if (sql.includes('soc_tuning_rule')) return (opts.rules ?? []) as never[];
      if (sql.includes('INSERT INTO soc_audit_log')) {
        auditRow += 1;
        // A STRING, exactly as `pg` returns a `bigserial`. This is the shape
        // that made every case look untraceable.
        return [{
          id: String(auditRow),
          alert_id: 'x',
          prev_hash: 'aaaa',
          integrity_hash: 'bbbb',
          event_time: NOW.toISOString(),
        }] as never[];
      }
      if (sql.includes('soc_metrics_7d')) return [{ alerts_total: 1 }] as never[];
      return [];
    },
    runSubflow: async (workflowId: string, input: unknown, alertId: string | null) => {
      const sub = await engine.start(workflowId, input, alertId);
      return { run_id: sub.id, status: sub.status };
    },
  };

  const engine: Engine = new Engine({
    store,
    handlers: { ...pureHandlers(deps), ...ioHandlers(deps), ...controlHandlers(deps) },
    now: () => NOW,
  });
  for (const wf of [...PIPELINE_WORKFLOWS, ...ROUTING_WORKFLOWS]) engine.register(wf);
  return { engine, store, calls };
}

/** Every run the store holds, with its steps — what `snapshot.ts` reads. */
async function collect(store: MemoryRunStore, at: Date = NOW) {
  const runs: RunRecord[] = await store.recentRuns({ limit: 200, inputOf: CASE_INPUTS });
  const steps: Map<string, StepRecord[]> = await store.stepsOfMany(
    runs.map((r) => r.id),
    // The projection `snapshot.ts` passes: these harnesses exist to assert on
    // what an operator sees, so they must read the window production reads.
    { outputsOf: CASE_OUTPUTS },
  );
  return buildCases(runs, steps, { limit: 200, locale: DEFAULT_LOCALE, now: () => at });
}

const ALERT = {
  alert_id: 'E2E-1',
  rule_name: 'Multiple failed SSH logins followed by successful auth',
  severity: 'high',
  timestamp: NOW.toISOString(),
  raw_log: 'sshd[1234]: Accepted password for root from 185.220.101.5',
  source_ip: '185.220.101.5',
  host: 'web-01',
};

describe('a valid alert, end to end, as the console shows it', () => {
  it('produces a case whose every displayed field is populated', async () => {
    const { engine, store } = assemble();
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);
    const { cases } = await collect(store);

    expect(cases).toHaveLength(1);
    const c = cases[0];

    // Identity, read off the payload that entered the pipeline.
    expect(c.alert_id).toBe('E2E-1');
    expect(c.rule_name).toBe(ALERT.rule_name);
    expect(c.severity).toBe('high');
    expect(c.source_ip).toBe('185.220.101.5');
    expect(c.host).toBe('web-01');
    expect(c.raw_log).toContain('Accepted password');

    // The five stages, in order.
    expect(c.stages.map((s) => s.workflow)).toEqual([
      '01-Ingestion', '02-Enrichment', '03-AI-Decision', '04-Action-Routing', '05-Audit-Log',
    ]);

    // Enrichment: no key, so nothing ANSWERED — and that is said, not hidden
    // behind a reassuring "clean".
    expect(c.enrichment).not.toBeNull();
    expect(c.enrichment_meta).not.toBeNull();
    expect(c.enrichment_meta!.sources_ok).toHaveLength(0);

    // The fail-safe verdict, which is what a console with no model key produces.
    expect(c.decision).not.toBeNull();
    expect(c.decision!.verdict).toBe('needs_human');
    expect(c.decision!.confidence).toBe(0);
    expect(c.decision!.is_fallback).toBe(true);

    // Shadow mode is the default, so nothing touched the outside world.
    expect(c.shadow_mode).toBe(true);
    expect(c.executed).toBe(false);
    expect(c.routing_outcome).toBeTruthy();

    // The audit row, with the id arriving as a STRING from the database.
    expect(c.audit).not.toBeNull();
    expect(c.audit!.committed).toBe(true);
    expect(typeof c.audit!.row_id).toBe('number');
    expect(c.audit!.integrity_hash).toBeTruthy();

    // Inferred, and labelled as inferred on the card.
    expect(c.attack.map((a) => a.id)).toContain('T1110');
    // J0.2 — a credential attack says nothing about the source of the service
    // running there, so the card offers no reason to go and read it.
    expect(c.code_lead).toBeNull();

    // Not one stage note falls back to "unknown": every one of them is a field
    // this file could have read under the wrong name.
    for (const s of c.stages) {
      expect(s.note, `${s.workflow} has no readable note`).toBeTruthy();
      expect(s.note.toLowerCase(), `${s.workflow} fell back to "unknown"`).not.toBe('unknown');
    }
  });

  /*
   * J0.2, through the real pipeline rather than through `tagAttack` alone.
   * `cases.ts` computes the lead in its second pass, next to the state and the
   * dwell time; the three field-name defects this file was written for all
   * lived in exactly that kind of second read, so the assertion is made on a
   * case the engine really produced.
   */
  it('offers the code on an alert that says the way in was the application', async () => {
    const { engine, store } = assemble();
    const web = {
      ...ALERT,
      alert_id: 'E2E-WEB',
      rule_name: 'Web attack: SQL injection attempt on /api/orders',
      raw_log: "GET /api/orders?id=1%20OR%201=1 HTTP/1.1\" 200",
      source: 'generic',
    };
    await engine.start('01-ingestion', web, web.alert_id);
    const { cases } = await collect(store);

    const c = cases.find((k) => k.alert_id === 'E2E-WEB')!;
    expect(c).toBeDefined();
    expect(c.code_lead).toEqual({
      technique_id: 'T1190', technique: 'Exploit Public-Facing Application',
    });
    // The technique the lead names is on the card too: the operator can check
    // the reason for the offer against something already in front of them.
    expect(c.attack.map((a) => a.id)).toContain(c.code_lead!.technique_id);
  });

  it('reports the chain as complete, with nothing needing attention', async () => {
    const { engine, store } = assemble();
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);
    const { trace } = await collect(store);

    expect(trace.counts.broken).toBe(0);
    expect(trace.counts.attention).toBe(0);
    expect(trace.counts.complete).toBe(1);
    expect(trace.chains[0].missing).toHaveLength(0);
    // The payload is held, so a replay would replay the real alert rather than
    // one reconstructed from memory. It is held SERVER-SIDE: the chain says
    // only that a replay is possible, and `POST /api/replay` reads the alert
    // back through `replayPayload` — see `trace-payload.test.ts`.
    expect(trace.chains[0].replayable).toBe(true);
    expect(replayPayload(trace, ALERT.alert_id)).not.toBeNull();
    expect(replayPayload(trace, ALERT.alert_id)!.rule_name).toBe(ALERT.rule_name);
  });
});

describe('an invalid alert', () => {
  it('is REJECTED, and the case says which fields were missing', async () => {
    const { engine, store } = assemble();
    // No alert_id, no rule_name, no timestamp, no raw_log.
    await engine.start('01-ingestion', { severity: 'high', source: 'generic' }, null);

    const response = await engine.responseOf(
      (await store.recentRuns({ limit: 1 }))[0].id,
    );
    // THE PIPELINE'S OWN VERDICT. The entry point returns this rather than a
    // blanket 202, so the sender learns its alert was refused.
    expect(response?.status).toBe(400);
    expect(JSON.stringify(response?.body)).toMatch(/missing_required_fields/);

    const { trace } = await collect(store);
    const orphan = trace.orphans[0];
    expect(orphan).toBeDefined();
    // It has no alert_id, so it attaches to no case — and it is LISTED.
    expect(orphan.orphan_reason).toBe('no_alert_id');
  });

  it('does not make the diagnostic probe look like an anomaly', async () => {
    const { engine, store } = assemble();
    // The Health tab's probe is invalid ON PURPOSE, to prove the entry point
    // and the validator work. Counting it would raise `attention` after every
    // connectivity test, and a permanent alarm stops being read.
    await engine.start('01-ingestion', { diagnostic_probe: true, source: 'generic' }, null);
    const { trace } = await collect(store);

    expect(trace.orphans).toHaveLength(1);
    expect(trace.orphans[0].orphan_reason).toBe('diagnostic_probe');
    expect(trace.counts.orphans).toBe(0);
    expect(trace.counts.attention).toBe(0);
  });
});

describe('a duplicate', () => {
  it('stops at 01 without costing an enrichment or a model call', async () => {
    const { engine, store } = assemble({ dedup: true });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);
    const { cases } = await collect(store);

    const stages = cases[0].stages.map((s) => s.workflow);
    expect(stages).toEqual(['01-Ingestion']);
    expect(cases[0].decision).toBeNull();
  });
});

/**
 * B-02 — what the door answered, on the two screens that report where a case
 * stands.
 *
 * ============================================================================
 * THE DEFECT, AND WHY NEITHER SCREEN COULD SEE IT
 *
 * `01-Ingestion` can end a case at the door in three documented ways: the
 * schema refuses it (400), deduplication has already seen it, or the
 * deduplication store does not answer (500). In all three the pipeline did
 * exactly what it was built to do — it ANSWERED the sender — and nothing
 * downstream will ever run.
 *
 * Measured through this harness before the fix:
 *
 *   · the case state fell through the whole ladder to `ingested`, which the
 *     queue prints as « Received » — the same word as an alert that arrived
 *     forty milliseconds ago and is still being enriched, and it stays that
 *     way for ever;
 *   · the chain's verdict was `stalled` for the thirty-minute window and
 *     `running` after it, so a schema-refused alert raised *« 1 thing to look
 *     at »* on the Tracking tab for half an hour and then claimed to be moving;
 *   · `terminal_reason` — the field whose own type says *« a LEGITIMATE reason
 *     for a stop before the audit »* — was `null` for all three. The one value
 *     it did carry was `'audited'`, which `TerminalReason` never declared and
 *     `queue.terminalReasons` has no sentence for, so every COMPLETED chain
 *     rendered an empty paragraph and the three sentences written for the
 *     stops that do exist were unreachable.
 *
 * The three branches are read off the same three node outputs `noteFor`
 * already reads for its stage note. That note is the only place the reason has
 * ever appeared, and it is prose on the case card: a sentence is not a reader,
 * so the queue and the Tracking tab could not act on it.
 * ============================================================================
 */

/** An alert whose source address is present and is not an address. */
const REFUSED = {
  alert_id: 'E2E-REFUSED',
  rule_name: 'Outbound connection to a flagged destination',
  severity: 'high',
  timestamp: NOW.toISOString(),
  raw_log: 'firewall: deny tcp 10.0.0.9 -> 185.220.101.5:443',
  // The mapping bug this door exists to name: a hostname where an address goes.
  source_ip: 'workstation-of-jean',
  host: 'web-01',
};

/** The three legitimate stops `TerminalReason` declares, spelled out here. */
const TERMINAL_REASONS = ['schema_rejected', 'duplicate', 'dedup_down'];

describe('an alert the door refused', () => {
  it('does not read as one still arriving', async () => {
    const { engine, store } = assemble();
    const run = await engine.start(
      '01-ingestion', { ...REFUSED, source: 'generic' }, REFUSED.alert_id,
    );

    // THE REFUSAL REALLY HAPPENED, and it is the schema's: the sender was told
    // what was wrong with its alert rather than handed a blanket 202.
    const response = await engine.responseOf(run.id);
    expect(response?.status).toBe(400);
    expect(JSON.stringify(response?.body)).toMatch(/invalid_source_ip/);

    const { cases } = await collect(store);
    expect(cases).toHaveLength(1);
    const c = cases[0];

    // The state an operator reads first. It was `ingested` — « Received ».
    expect(c.state).toBe('refused');

    // AND IT IS NOT `failed`. A rejection is the pipeline working; dressing it
    // as a technical failure is the mirror of dressing a failure as a success,
    // and it would put the alert in the queue's « Technical failure » filter
    // beside chains that really broke.
    expect(c.state).not.toBe('failed');
    expect(c.errors).toHaveLength(0);

    // Nothing downstream ran, which is what makes `refused` the whole story.
    expect(c.stages.map((s) => s.workflow)).toEqual(['01-Ingestion']);
    expect(c.enrichment).toBeNull();
    expect(c.decision).toBeNull();
    expect(c.routing_outcome).toBeNull();
    expect(c.executed).toBe(false);

    // THE FLOOR UNDER THE NEW STATE: the reason is still on the card, in the
    // stage note, and it still names the field. A state that replaced the
    // sentence would have been a worse console than the one with the bug.
    expect(c.stages[0].note).toContain('invalid_source_ip');
  });

  it('is a chain that stopped by design, not one that is running', async () => {
    const { engine, store } = assemble();
    await engine.start('01-ingestion', { ...REFUSED, source: 'generic' }, REFUSED.alert_id);

    // Read THREE DAYS later, which is the state this defect lived in: the
    // 30-minute stall window has long closed and the chain claimed `running`.
    const { trace } = await collect(store, new Date(NOW.getTime() + 3 * 24 * 3600_000));
    expect(trace.chains).toHaveLength(1);
    const chain = trace.chains[0];

    expect(chain.terminal_reason).toBe('schema_rejected');
    expect(chain.verdict).toBe('complete');
    expect(chain.verdict).not.toBe('running');
    // `break_at` is for a step that ran and handed NOTHING on. This step handed
    // nothing on because it never reached the handoff at all — `absent`, not
    // `empty` — so the Tracking tab must not accuse it of breaking.
    expect(chain.break_at).toBeNull();
    // The four stages that never ran are still listed as never having run.
    expect(chain.missing).toEqual([
      '02-Enrichment', '03-AI-Decision', '04-Action-Routing', '05-Audit-Log',
    ]);
  });

  /*
   * THE STALL WINDOW IS NOT DRIVEN HERE, and the reason is a property of this
   * harness rather than a choice. `MemoryRunStore` stamps `endedAt` with the
   * REAL clock while `startedAt` comes from the injected one, so every
   * `duration_ms` this file produces is the distance between its fixture date
   * and today — measured, 9,638,094,934 ms — and `idle_ms` comes out NEGATIVE.
   * A claim about `stalled` written here is GREEN against the very defect it
   * was written for, which is the one thing a test may not be. It lives in
   * `cases.test.ts`, where both timestamps are the test's own.
   */
});

describe('the other two stops the door can take', () => {
  it('names a duplicate as a duplicate', async () => {
    const { engine, store } = assemble({ dedup: true });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);

    const { cases, trace } = await collect(store, new Date(NOW.getTime() + 3 * 24 * 3600_000));
    expect(trace.chains[0].terminal_reason).toBe('duplicate');
    expect(trace.chains[0].verdict).toBe('complete');
    // IT IS NOT `refused`. The alert was not refused, it was already known —
    // and the remedy is nothing at all, where a refusal's remedy is a mapping
    // fix. The queue's own word for it stays open (`B-30`).
    expect(cases[0].state).not.toBe('refused');
  });

  it('names a deduplication store that did not answer', async () => {
    const { engine, store } = assemble({ dedupDown: true });
    const run = await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);

    // The door answered 500: the sender is told to come back, which is the one
    // of the three outcomes that is the console's fault and not the sender's.
    expect((await engine.responseOf(run.id))?.status).toBe(500);

    const { cases, trace } = await collect(store, new Date(NOW.getTime() + 3 * 24 * 3600_000));
    expect(trace.chains[0].terminal_reason).toBe('dedup_down');
    expect(trace.chains[0].verdict).toBe('complete');
    expect(cases[0].state).not.toBe('refused');
  });
});

describe('a chain that reached the audit', () => {
  it('carries no terminal reason, because it did not stop before the audit', async () => {
    const { engine, store } = assemble();
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);

    const { trace } = await collect(store);
    const chain = trace.chains[0];
    expect(chain.verdict).toBe('complete');
    // IT WAS `'audited'`: a fourth value, outside the union the field is typed
    // with, which `queue.terminalReasons` cannot look up — so the paragraph
    // under every completed chain rendered empty. The field's own comment says
    // « a legitimate reason for a stop BEFORE the audit »; an audited chain has
    // none, and saying so is the whole of the fix on this branch.
    expect(chain.terminal_reason).toBeNull();
  });

  it('wins over a refusal the same alert id was once given', async () => {
    // A sender that fixes its mapping and re-sends under the same `alert_id`
    // leaves the case with TWO 01-Ingestion runs, and the run that got through
    // is the one that describes it. WHICH of the two is « second » is not
    // decided here — the engine's clock is frozen, so both carry the same
    // `startedAt` and `recentRuns` breaks the tie on their UUIDs. That is why
    // the rule is « an acceptance clears the stop » and not « the last run
    // wins », and why the two orders are driven in `cases.test.ts`.
    const { engine, store } = assemble();
    await engine.start('01-ingestion', { ...REFUSED, source: 'generic' }, REFUSED.alert_id);
    await engine.start(
      '01-ingestion',
      { ...REFUSED, source_ip: '185.220.101.5', source: 'generic' },
      REFUSED.alert_id,
    );

    const { cases, trace } = await collect(store);
    expect(cases).toHaveLength(1);
    // It went all the way this time, so neither screen may still call it refused.
    expect(cases[0].state).toBe('closed');
    expect(trace.chains[0].terminal_reason).toBeNull();
    expect(trace.chains[0].verdict).toBe('complete');
  });
});

describe('every terminal reason the console writes', () => {
  /**
   * THE SUBTRACTION, in both directions and with a floor on what it examined.
   *
   * `queue.terminalReasons` holds one sentence per declared reason and the
   * catalogue is typed from the union, so a reason with no sentence fails the
   * typecheck. What the typecheck cannot see is a reason the BUILDER invents —
   * `terminal_reason` reached the browser as `'audited'` for the whole life of
   * the field, and the renderer looks it up with `t.terminalReasons[reason]`,
   * which answers `undefined` and prints nothing.
   */
  it('is one the type declares, over all four outcomes of the door', async () => {
    const seen = new Set<string>();
    const scenarios: Array<[string, Parameters<typeof assemble>[0], Record<string, unknown>]> = [
      ['audited', {}, ALERT],
      ['refused', {}, REFUSED],
      ['duplicate', { dedup: true }, ALERT],
      ['dedup down', { dedupDown: true }, ALERT],
    ];

    for (const [name, opts, alert] of scenarios) {
      const { engine, store } = assemble(opts);
      await engine.start('01-ingestion', { ...alert, source: 'generic' }, String(alert.alert_id));
      const { trace } = await collect(store, new Date(NOW.getTime() + 3 * 24 * 3600_000));
      expect(trace.chains, name).toHaveLength(1);
      const reason = trace.chains[0].terminal_reason;
      if (reason !== null) {
        expect(TERMINAL_REASONS, `${name} invented a terminal reason`).toContain(reason);
        seen.add(reason);
      }
    }

    // THE FLOOR: a sweep that produced no reason at all would pass the claim
    // above by examining nothing. All three declared reasons are reachable,
    // and this is what says the list is not one value short.
    expect([...seen].sort()).toEqual([...TERMINAL_REASONS].sort());
  });
});

describe('a tuning rule that closes an alert', () => {
  it('routes straight to the audit log, and the case names the action', async () => {
    const RULE = {
      id: 'r1',
      name: 'weekly authorised scan',
      enabled: true,
      priority: 10,
      // `values` is a LIST, compared as OR \u2014 not a single `value`.
      conditions: [{ field: 'rule_name', op: 'contains', values: ['failed SSH'] }],
      action: 'allow',
      severity: null,
      owner: 'qa',
      reason: 'authorised',
      expires_at: null,
      created_at: '2026-08-01T00:00:00Z',
      updated_at: '2026-08-01T00:00:00Z',
    };
    const { engine, store } = assemble({ rules: [RULE] });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);
    const { cases } = await collect(store);

    const stages = cases[0].stages.map((s) => s.workflow);
    expect(stages).toContain('05-Audit-Log');
    expect(stages).not.toContain('03-AI-Decision');
    // CLOSED, NOT DROPPED — and the outcome is the action the rule took, read
    // from the field the transform actually writes.
    expect(cases[0].routing_outcome).toBe('allow');
    expect(cases[0].state).toBe('closed');
  });
});

/* ==========================================================================
 * THE APPROVAL, WHICH ONLY EXISTS ONCE AN INSTALL HAS LEFT SHADOW MODE
 *
 * Everything above runs in shadow mode, because that is the default — and the
 * `request` / `attente` / `interpret` branch of `04-Action-Routing` sits behind
 * the `shadow` if-node, so none of it was ever driven here. That is precisely
 * where the field-name defect this whole file exists to close came back: the
 * console read the settled approval under three names `interpretApproval` does
 * not write, and the request under two `buildApprovalRequest` does not write.
 *
 * The cost lands on the only installs where an action can touch a real
 * machine, and on the one number CLAUDE.md says gates leaving shadow mode:
 * `human_disagreement_rate` counts `outcome === 'rejected'`, and every settled
 * approval read as rejected.
 * ========================================================================== */

/** Answering the question the pipeline stopped to ask. */
async function answer(engine: Engine, decision: 'approve' | 'reject') {
  return engine.resumeWait('approval-token', {
    decision,
    approver: 'alice',
    reason: 'Owner confirmed the maintenance window.',
  });
}

describe('an alert put to a human, end to end', () => {
  it('records the approval a human gave, not the opposite of it', async () => {
    const { engine, store, calls } = assemble({ live: true });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);
    // The request was posted, so the run is waiting on a person.
    expect(calls).toContain('https://slack.com/api/chat.postMessage');
    await answer(engine, 'approve');

    const { cases } = await collect(store);
    const ap = cases[0].approval;
    expect(ap).not.toBeNull();

    // WHAT THE HUMAN DID. `interpretApproval` returns it under `approval`, and
    // the reader was looking for a top-level `approved` that does not exist —
    // so this was `rejected`, on a case whose action had just been executed.
    expect(ap!.outcome).toBe('approved');
    expect(cases[0].executed).toBe(true);
    expect(calls).toContain('https://edr.test/isolate');

    // WHO, AND WHY. Both are on the card; both read `null` and rendered as
    // "by unknown" and "no reason given".
    expect(ap!.approver?.slack_username).toBe('alice');
    expect(ap!.human_reasoning).toBe('Owner confirmed the maintenance window.');

    // WHY THEY WERE ASKED. `buildApprovalRequest` writes `approval_triggers`;
    // read as `triggers` it was always `[]`, so the block naming the reasons
    // never rendered — the approver authorised an action without seeing them.
    expect(ap!.triggers.length).toBeGreaterThan(0);
    expect(ap!.triggers.join(' ')).toMatch(/fallback decision/);

    // HOW LONG THEY HAD. `ttl_minutes` on the request; read as
    // `timeout_minutes` it fell to a hardcoded 30 — a deadline nobody set,
    // printed on the card as though it were the configured one.
    expect(ap!.timeout_minutes).toBe(45);
  });

  it('quotes the deadline an approver actually has, while they still have it', async () => {
    // The state the card is read in: the run is waiting, nobody has answered,
    // and the screen says how long there is. Nothing on the request carried
    // that number, so the card printed a hardcoded 30 — which is the DEFAULT
    // value of `approval.timeoutMinutes`, so it agreed with itself on a fresh
    // install and was silently wrong for anyone who had changed it. The
    // neighbouring `ttl_minutes` is not it: that is how long an isolation lasts.
    const { engine, store } = assemble({ live: true });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);

    const { cases } = await collect(store);
    expect(cases[0].state).toBe('awaiting_approval');
    expect(cases[0].approval!.outcome).toBe('pending');
    expect(cases[0].approval!.timeout_minutes).toBe(45);
    expect(cases[0].approval!.triggers.length).toBeGreaterThan(0);
  });

  it('still records a refusal as a refusal', async () => {
    // The control. Without it, hard-coding `approved` would pass the test
    // above — the defect being fixed is a constant, so the fix must not be one.
    const { engine, store, calls } = assemble({ live: true });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);
    await answer(engine, 'reject');

    const { cases } = await collect(store);
    expect(cases[0].approval!.outcome).toBe('rejected');
    expect(cases[0].approval!.approver?.slack_username).toBe('alice');
    expect(cases[0].executed).toBe(false);
    expect(calls).not.toContain('https://edr.test/isolate');
  });

  it('reports what `interpret` decided, not what the branch below it did', async () => {
    /*
     * `rejected` and `timeout` are the branches TAKEN BECAUSE OF `interpret`'s
     * answer, so neither may overwrite it — otherwise the card cannot ever
     * disagree with the branch, and a disagreement is exactly what a defect
     * upstream of `interpret` looks like.
     *
     * There WAS one, and this payload is what it looked like:
     * `routes/approvals.ts` posted `{ approved, human_reasoning, approver: {…} }`
     * while `interpretApproval` read `payload.decision`, so a human pressing
     * "approve" was interpreted as SILENCE. The route speaks the pipeline's
     * vocabulary now and would refuse this body with a 400 — see
     * `server/approval-route.test.ts`, which drives the real route.
     *
     * The payload is KEPT here, because `resumeWait` is engine API and this is
     * the shape that still drives `interpret` to an outcome the branch below
     * it does not imply. That is the only way to check the rule rather than
     * the value: whatever `interpret` concluded is what the card says.
     */
    const { engine, store } = assemble({ live: true });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);
    await engine.resumeWait('approval-token', {
      approved: true,
      human_reasoning: 'Owner confirmed the maintenance window.',
      approver: {
        slack_username: 'alice', slack_user_id: null,
        responded_at: NOW.toISOString(),
        identity_source: 'console_self_declared', signature_verified: false,
      },
    });

    const runs = await store.recentRuns({ limit: 200, inputOf: CASE_INPUTS });
    const routing = runs.find((r) => r.workflowId === '04-action-routing')!;
    const steps = await store.stepsOf(routing.id);
    const interpreted = steps.find((st) => st.nodeId === 'interpret')!.output as { outcome: string };

    const { cases } = await collect(store);
    expect(cases[0].approval!.outcome).toBe(interpreted.outcome);
  });

  it('does not report 100% human disagreement over a human who agreed', async () => {
    // The sharpest cost, and the reason this is not a cosmetic defect.
    // CLAUDE.md § Measurement: `human_disagreement_rate` is "the only
    // false-positive proxy observable without ground truth" and "THIS is the
    // one that gates leaving shadow mode". It counts cases whose approval
    // outcome is `rejected` — so with every settled approval read as rejected,
    // it reported 100 the moment anybody approved anything.
    const { engine, store } = assemble({ live: true });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);
    await answer(engine, 'approve');

    const { cases } = await collect(store);
    expect(computeMetrics(cases).human_disagreement_rate_pct).toBe(0);
  });
});

/* ===========================================================================
 * A QUESTION THAT WAS NEVER PUT, AND A CARD OFFERING TO ANSWER IT
 *
 * `04-Action-Routing` has two branches that reach the audit record WITHOUT
 * opening a wait, and the graph's own comment says they are the same shape:
 * "BELOW THE THRESHOLD: no question, therefore no waiting. It joins the audit
 * record directly, exactly like a request Slack refused."
 *
 *   notify? --false--> below-threshold    --> audit-record
 *   post-approval --error--> notify-failed --> audit-record
 *
 * Both transforms say so in the engine's own vocabulary: `approvalBelowThreshold`
 * and `approvalRequestFailed` each return `approval: null`. `cases.ts` honoured
 * that for ONE of them — `if (ran(steps, 'below-threshold')) c.approval = null`
 * — and the other kept the `pending` approval built from the `request` node, on
 * a case the pipeline had already escalated, closed and audited.
 *
 * What that costs, and it is not only the card:
 *
 *   - `CaseView` renders `ApprovalPanel` on any non-null approval and its live
 *     Approve / Reject form on `outcome === 'pending'`. Those buttons post to
 *     `/api/approvals/:runId/resume`, which resolves through
 *     `RunStore.openWaitOfRun` — and no wait was ever created, so the answer is
 *     the catalogue's "that approval is not open any more; the first answer
 *     stands". There was no first answer. A sentence must not be reachable from
 *     a state it does not describe.
 *   - `assistant/tools.ts` reads `c.approval?.outcome === 'pending'` in three
 *     places: `alertRow`'s `awaiting_approval` field, `search_alerts`'
 *     `awaiting_human` filter, and `get_attention`, which is what the
 *     `shift-handover` and `why-waiting` prompts are built on. So the next
 *     shift was told an alert was waiting on them, for a question nobody ever
 *     asked, that nothing can ever answer.
 *   - `alertRow` then carried `state: 'closed'` and `awaiting_approval: true`
 *     in the same row, to a model.
 *
 * THE FIX IS NOT A SECOND NODE NAME. The fact wanted is "no wait was ever
 * opened", and the node that opens one is `attente` — `beginStep` runs before
 * a handler, so a suspended wait HAS a step row and a genuinely pending
 * approval is unaffected. Keyed that way the console offers the form exactly
 * when `openWaitOfRun` would find something, and a third bypass branch wired
 * tomorrow is covered on the day it is wired rather than on the day somebody
 * remembers to add it to a list.
 * ========================================================================= */

describe('an approval request the chat transport refused', () => {
  it('leaves no approval to answer on a case nobody was asked about', async () => {
    const { engine, store, calls } = assemble({ live: true, chatRefuses: true });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);

    // The branch under test was really taken: the post was attempted and the
    // graph left `post-approval` by its error port.
    const runs = await store.recentRuns({ limit: 200, inputOf: CASE_INPUTS });
    const routing = runs.find((r) => r.workflowId === '04-action-routing')!;
    const steps = await store.stepsOf(routing.id);
    expect(calls).toContain('https://slack.com/api/chat.postMessage');
    expect(steps.map((s) => s.nodeId)).toContain('notify-failed');
    expect(steps.map((s) => s.nodeId)).not.toContain('attente');

    const { cases } = await collect(store);
    expect(cases).toHaveLength(1);
    const c = cases[0];

    // NOBODY WAS ASKED, SO THERE IS NOTHING TO ANSWER. This is the assertion
    // that was false: the card showed a live Approve / Reject form.
    expect(c.approval).toBeNull();

    // The reason is still said — and it is the reason, not the other branch's.
    // "we could not ask" and "we chose not to ask" call for different fixes.
    expect(c.routing_outcome).toBe('approval_request_failed');
    expect(c.state).toBe('closed');
    expect(c.executed).toBe(false);
    expect(calls).not.toContain('https://edr.test/isolate');
  });

  it('does not report the alert to the next shift as waiting on them', async () => {
    // The predicate `assistant/tools.ts` reads three times, including in
    // `get_attention` — what the `shift-handover` prompt is built on.
    const { engine, store } = assemble({ live: true, chatRefuses: true });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);

    const { cases } = await collect(store);
    expect(cases.filter((c) => c.approval?.outcome === 'pending')).toHaveLength(0);
    // And the two numbers the console derives about one fact agree:
    // `computeMetrics` counts the STATE, `get_attention` counts the approval.
    expect(computeMetrics(cases).awaiting_approval).toBe(0);
  });

  it('still offers the form when a wait really is open', async () => {
    // THE CONTROL, and the reason the fix cannot be "always null". Same live
    // run, chat answering normally: the question was put, the run is suspended
    // on `attente`, and the operator is the only thing that can move it.
    const { engine, store } = assemble({ live: true });
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);

    const { cases } = await collect(store);
    expect(cases[0].approval).not.toBeNull();
    expect(cases[0].approval!.outcome).toBe('pending');
    expect(cases[0].state).toBe('awaiting_approval');
    expect(computeMetrics(cases).awaiting_approval).toBe(1);
  });
});

/* ==========================================================================
 * THE WORK ONE REBUILD DOES ON ITS TIMESTAMPS (B-33)
 *
 * `snapshot.ts` rebuilds this window every fifteen seconds, on the single
 * thread that also answers the ingestion webhook, so what `buildCases` spends
 * is a bill the whole product pays. These claims are about WORK — how many
 * times a timestamp string is parsed — and never about milliseconds, which is
 * the flaky kind this repository removed once already.
 *
 * THE DEFECT THEY WERE WRITTEN RED AGAINST. The window was ordered with
 * `Date.parse(a.startedAt) - Date.parse(b.startedAt) || WORKFLOW_ORDER.indexOf(…)`,
 * i.e. two string parses PER COMPARISON, and the same strings were then parsed
 * again by `durationOf` — called three times for every run, once for the
 * execution row, once for the stage and once for the chain step — and once more
 * to build `times`. Measured at the documented 500-run ceiling: 9,400 parses
 * for 500 runs, 18.8 per run, of which 5,200 were the comparator.
 *
 * THE BUDGET IS DERIVED, NOT TUNED. What the data genuinely needs is each
 * run's two timestamps (`startedAt`, `endedAt`), each case's `received_at`
 * against its last stage, and each chain step's own start — about three per run
 * on a five-run chain. Four per run is that with room, and it is a number a
 * reader can check against the fields rather than against a previous run.
 * ========================================================================== */

/**
 * A window with many cases in it, re-stamped the way a real clock writes one.
 *
 * THE ENGINE'S CLOCK IS INJECTED AND FROZEN HERE, which puts every run of
 * every alert in ONE millisecond — the pathological input for a comparator
 * that ties, and not the input production hands it. So the runs come from the
 * real engine and only the clock is spread out afterwards: one alert every
 * twelve seconds, the five runs it starts inside one millisecond because a
 * sub-workflow is started by its parent, and the whole window answered newest
 * first as `recentRuns` answers it (`started_at DESC, id DESC`, so the order
 * INSIDE a millisecond is a UUID's, i.e. arbitrary).
 */
async function seedWindow(alerts: number) {
  const { engine, store } = assemble();
  for (let i = 0; i < alerts; i += 1) {
    await engine.start('01-ingestion', { ...ALERT, alert_id: `WIN-${i}`, host: `web-${i}`, source: 'generic' }, `WIN-${i}`);
  }
  const runs: RunRecord[] = await store.recentRuns({ limit: 500, inputOf: CASE_INPUTS });
  const steps: Map<string, StepRecord[]> = await store.stepsOfMany(
    runs.map((r) => r.id), { outputsOf: CASE_OUTPUTS },
  );

  const byAlert = new Map<string, RunRecord[]>();
  for (const r of runs) {
    const key = r.alertId ?? r.id;
    if (!byAlert.has(key)) byAlert.set(key, []);
    byAlert.get(key)!.push(r);
  }
  const base = Date.parse('2026-12-25T01:00:00.000Z');
  let nth = 0;
  for (const group of byAlert.values()) {
    const at = base + nth * 12_000;
    nth += 1;
    for (const r of group) {
      // The duration the engine recorded is preserved; only the instant moves.
      const held = r.endedAt === null ? null : Date.parse(r.endedAt) - Date.parse(r.startedAt);
      r.startedAt = new Date(at).toISOString();
      if (held !== null) r.endedAt = new Date(at + held).toISOString();
    }
  }
  runs.sort((a, b) => (Date.parse(b.startedAt) - Date.parse(a.startedAt)) || b.id.localeCompare(a.id));
  return { runs, steps, cases: byAlert.size };
}

/** Every `Date.parse` one rebuild performs, counted. */
function parsesForOneRebuild(runs: RunRecord[], steps: Map<string, StepRecord[]>) {
  const spy = vi.spyOn(Date, 'parse');
  try {
    const built = buildCases(runs, steps, { limit: 500, locale: DEFAULT_LOCALE, now: () => NOW });
    return { calls: spy.mock.calls.length, built };
  } finally {
    spy.mockRestore();
  }
}

describe('the work one rebuild of the window does on its timestamps', () => {
  it('parses a run\'s timestamps a bounded number of times, not once per comparison', async () => {
    const { runs, steps, cases } = await seedWindow(40);

    // The floor: a sweep over a window too small to order is not a measurement.
    expect(runs.length).toBeGreaterThanOrEqual(150);
    expect(cases).toBe(40);

    const { calls, built } = parsesForOneRebuild(runs, steps);
    expect(built.cases).toHaveLength(40);
    // AND A FLOOR ON THE COUNTER ITSELF: every run's `startedAt` has to be
    // parsed at least once for the window to be ordered at all, so a counter
    // that reports nothing — a spy on the wrong object, a rebuild that threw
    // and was swallowed — fails here instead of passing the budget vacuously.
    expect(calls).toBeGreaterThanOrEqual(runs.length);
    expect(`${(calls / runs.length).toFixed(1)} parses per run (${calls} for ${runs.length} runs)`)
      .toBe(`${Math.min(4, calls / runs.length).toFixed(1)} parses per run (${calls} for ${runs.length} runs)`);
  });

  it('parses nothing inside the comparator: the count does not move with the order the store answered in', async () => {
    const { runs, steps } = await seedWindow(40);
    const reversed = [...runs].reverse();

    const asAnswered = parsesForOneRebuild(runs, steps);
    const oldestFirst = parsesForOneRebuild(reversed, steps);

    // A comparator that parses pays per COMPARISON, and the number of
    // comparisons is a property of the input order — so these two counts
    // agreeing is the claim that the parsing left the comparator. Tuning a
    // budget cannot satisfy it.
    expect(asAnswered.calls).toBeGreaterThanOrEqual(runs.length);
    expect(oldestFirst.calls).toBe(asAnswered.calls);
  });

  it('orders the window the same way whichever order the store answered in', async () => {
    const { runs, steps } = await seedWindow(40);
    const reversed = [...runs].reverse();

    const a = buildCases(runs, steps, { limit: 500, locale: DEFAULT_LOCALE, now: () => NOW });
    const b = buildCases(reversed, steps, { limit: 500, locale: DEFAULT_LOCALE, now: () => NOW });

    // Green before this change and after it: the keys are a pure function of
    // the run, so reading them once cannot reorder anything. It is the control
    // that says the two claims above were not bought with a different window.
    expect(b.trace.executions.map((e) => e.execution_id)).toEqual(a.trace.executions.map((e) => e.execution_id));
    expect(b.cases.map((c) => c.alert_id)).toEqual(a.cases.map((c) => c.alert_id));
    expect(b.trace.chains.map((ch) => ch.steps.map((s) => s.workflow).join('>')))
      .toEqual(a.trace.chains.map((ch) => ch.steps.map((s) => s.workflow).join('>')));

    // AND THE ORDER IS THE ONE THE COMMENT PROMISES, not merely a stable one.
    // Reading the keys once is only safe if they are still the same two keys:
    // the instant first, the pipeline's own order second. Sorting on the
    // tie-break first groups every `01-Ingestion` of the window together, and
    // sorting on the instant alone puts a chain's five runs in whatever order
    // the store answered in — neither of which a comparison of two rebuilds
    // against each other can see.
    const starts = a.trace.executions.map((e) => Date.parse(e.started_at));
    expect(starts).toEqual([...starts].sort((x, y) => x - y));
    for (const chain of a.trace.chains) {
      expect(chain.steps.map((st) => st.workflow))
        .toEqual(['01-Ingestion', '02-Enrichment', '03-AI-Decision', '04-Action-Routing', '05-Audit-Log']);
    }
  });

  it('gives one run\'s duration to all three of its readers, and it is the run\'s own', async () => {
    const { runs, steps } = await seedWindow(40);
    const built = buildCases(runs, steps, { limit: 500, locale: DEFAULT_LOCALE, now: () => NOW });

    // THE NUMBER IS COMPUTED ONCE AND READ THREE TIMES — the execution row, the
    // stage on the card and the chain step — so this claim is what says the one
    // computation is still the right one. Derived here from the run's own two
    // timestamps rather than copied from the reader, which is the whole point
    // of this file.
    const expected = new Map(runs.map((r) => [
      r.id, r.endedAt === null ? null : Math.max(0, Date.parse(r.endedAt) - Date.parse(r.startedAt)),
    ]));
    for (const e of built.trace.executions) expect(e.duration_ms).toBe(expected.get(e.execution_id));
    for (const c of built.cases) {
      for (const st of c.stages) expect(st.duration_ms).toBe(expected.get(st.execution_id));
    }
    // `TraceStep.execution_id` is nullable — a chain can hold a step the window
    // no longer carries a run for — so the steps that name one are counted, and
    // the count is asserted, rather than the null ones being skipped in silence.
    let chainSteps = 0;
    for (const ch of built.trace.chains) {
      for (const st of ch.steps) {
        if (st.execution_id === null) continue;
        chainSteps += 1;
        expect(st.duration_ms).toBe(expected.get(st.execution_id));
      }
    }
    expect(chainSteps).toBe(built.trace.chains.reduce((n, ch) => n + ch.steps.length, 0));
    // The floor: a window whose every duration is null or zero would satisfy
    // the three loops above while measuring nothing.
    expect(built.trace.executions.filter((e) => (e.duration_ms ?? 0) > 0).length)
      .toBeGreaterThanOrEqual(runs.length);
  });
});

/**
 * ============================================================================
 * WHAT THE READER DOES TO ANSWER « WHAT DID THIS NODE PRODUCE »
 * ============================================================================
 *
 * `outputOf` is the net under `NODE_CONTRACT`: every field the case card and
 * the Tracking tab show comes through it, and its own header states a rule —
 * *« LAST entry wins: a node the engine re-ran … is described by what it
 * finally produced, not by its first stumble »*. Measured before these claims
 * existed, **four mutations of that function survived the whole suite**: the
 * rule reversed to first-wins, the loud refusal of an unfetched output moved
 * so that only the last row is checked, `undefined` counted as an output, and
 * a non-object output read as a record. Nothing asserted any of the four.
 *
 * TWO ROWS FOR ONE NODE ARE A SHAPE ONLY A RETRY CAN PRODUCE, which is the
 * first claim below and the reason these fixtures are built rather than
 * driven: `soc_run_step`'s key is `(run_id, node_id, attempt)`, `beginStep` is
 * `ON CONFLICT DO NOTHING`, and `engine.ts` writes `attempt = 1` and nothing
 * else — a replayed `pure` or `read` step UPDATES its own row rather than
 * adding one. So the rule is pre-positioned for `B-ENG1`, the open row that
 * would give the engine a real retry, and it is asserted here against the
 * journal shape that row would create, on top of a window the real pipeline
 * produced.
 */
describe('the reader asking a run\'s steps what a node produced', () => {
  /**
   * One real alert, with `nodeId`'s row answered a SECOND time.
   *
   * The appended row is the first one with `attempt: 2` and another output,
   * i.e. exactly what a second attempt writes — not an invented record.
   */
  async function replayed(
    nodeId: string,
    second: unknown,
    first?: (held: StepRecord) => unknown,
    opts: Parameters<typeof assemble>[0] = {},
  ) {
    const { engine, store } = assemble(opts);
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);
    const runs: RunRecord[] = await store.recentRuns({ limit: 200, inputOf: CASE_INPUTS });
    const steps: Map<string, StepRecord[]> = await store.stepsOfMany(
      runs.map((r) => r.id), { outputsOf: CASE_OUTPUTS },
    );
    const owner = runs.find((r) => (steps.get(r.id) ?? []).some((s) => s.nodeId === nodeId))!;
    const held = steps.get(owner.id)!;
    const original = held.find((s) => s.nodeId === nodeId)!;
    if (first) original.output = first(original);
    held.push({ ...original, attempt: 2, output: second });
    return { runs, steps };
  }

  const noteOf = (runs: RunRecord[], steps: Map<string, StepRecord[]>, workflow: string) => {
    const built = buildCases(runs, steps, { limit: 200, locale: DEFAULT_LOCALE, now: () => NOW });
    return built.cases[0].stages.find((s) => s.workflow === workflow)!.note;
  };

  it('is asked about ONE row per node, because that is all the engine writes', async () => {
    const { engine, store } = assemble();
    await engine.start('01-ingestion', { ...ALERT, source: 'generic' }, ALERT.alert_id);
    const runs: RunRecord[] = await store.recentRuns({ limit: 200, inputOf: CASE_INPUTS });
    const steps: Map<string, StepRecord[]> = await store.stepsOfMany(
      runs.map((r) => r.id), { outputsOf: CASE_OUTPUTS },
    );

    let examined = 0;
    for (const [runId, held] of steps) {
      const seen = new Set<string>();
      for (const s of held) {
        examined += 1;
        // The primary key, re-derived from the journal instead of read off the
        // schema: one row per (run, node, attempt), and one attempt.
        expect(s.attempt).toBe(1);
        expect(seen.has(`${runId}|${s.nodeId}`)).toBe(false);
        seen.add(`${runId}|${s.nodeId}`);
      }
    }
    // The floor: a window with no steps in it satisfies every loop above.
    expect(examined).toBeGreaterThanOrEqual(40);
  });

  it('describes a node by what it FINALLY produced, in both directions', async () => {
    // A validation that failed and was then re-run successfully. First-wins
    // leaves the card saying the alert was REFUSED by a pipeline that accepted
    // it — and `01-Ingestion`'s note is the only place that reason appears.
    const recovered = await replayed(
      'validate',
      { validation_ok: true, errors: [] },
      () => ({ validation_ok: false, errors: ['forced: the first attempt'] }),
    );
    expect(noteOf(recovered.runs, recovered.steps, '01-Ingestion'))
      .toBe(messages(DEFAULT_LOCALE).stages.received);

    // And the other way round, because a rule asserted in one direction is
    // satisfied by a reader that always answers that direction: a validation
    // that PASSED and then failed must not read as accepted.
    const regressed = await replayed('validate', { validation_ok: false, errors: ['forced: the second attempt'] });
    expect(noteOf(regressed.runs, regressed.steps, '01-Ingestion'))
      .toBe(messages(DEFAULT_LOCALE).stages.rejected('forced: the second attempt'));
  });

  it('refuses an output the window did not fetch wherever the row sits', async () => {
    // The undeclared output is on the FIRST of the two rows, with a perfectly
    // good one behind it. A refusal that only looks at the row it is about to
    // read answers normally here — and the whole point of that refusal is that
    // `OUTPUT_NOT_READ` must never be read as "this node produced nothing",
    // which would report every chain broken over healthy runs.
    const { runs, steps } = await replayed(
      'validate', { validation_ok: true, errors: [] }, () => OUTPUT_NOT_READ,
    );
    expect(() => buildCases(runs, steps, { limit: 200, locale: DEFAULT_LOCALE, now: () => NOW }))
      // The message names the fix, not the symptom.
      .toThrow(/the output of "validate" was not fetched/);
  });

  it('does not read an output that is not an object as one', async () => {
    // `rec()` is `v ?? {}`, so a non-object output read as a record is TRUTHY
    // and every `if (out)` above it becomes true. `respond-500` is the branch
    // where that decides a sentence: its mere presence is what makes the door
    // report *« the deduplication store is unavailable »*, on the case card
    // and as the chain's `terminal_reason`. So a string there would have the
    // console announce an outage of a store that answered.
    //
    // Driven on the dedup-down door, because that is the only run in which
    // `respond-500` exists at all.
    const { runs, steps } = await replayed(
      'respond-500', 'down', () => 'down', { dedupDown: true },
    );
    const built = buildCases(runs, steps, { limit: 200, locale: DEFAULT_LOCALE, now: () => NOW });
    expect(built.cases[0].stages.find((st) => st.workflow === '01-Ingestion')!.note)
      .toBe(messages(DEFAULT_LOCALE).stages.received);
    expect(built.trace.chains[0].terminal_reason).toBeNull();
  });

  it('does not read an absent output as one', async () => {
    // `undefined` is not `null` here: the memory store keeps whatever a
    // handler handed it, while `PgRunStore` writes `null` for the same thing,
    // so it is a shape only one of the two can hold — and counted as an output
    // it WINS the last-wins rule and erases the row that really carries one.
    //
    // Read on `assemble`, because that is where the difference is a sentence
    // an operator acts on: `enrichment_meta.degraded` is what makes the
    // enrichment stage say *« incomplete intelligence »*, and a reader that
    // takes the absent row answers `null`, `rec(null)` is `{}`, and `{}` is not
    // degraded. Three sources failed and the card would stop saying so, which
    // is this repository's *unread is not empty* on the one stage whose whole
    // job is to report what did not answer.
    const { runs, steps } = await replayed('assemble', undefined);

    // THE FIXTURE IS ASSERTED, because the claim is about one value in it: a
    // second row carrying a real output instead of an absent one leaves this
    // test green while testing nothing, which is a surviving mutation that
    // means the claim stopped exercising its rule.
    const rows = [...steps.values()].flat().filter((st) => st.nodeId === 'assemble');
    expect(rows).toHaveLength(2);
    expect(rows[1].attempt).toBe(2);
    expect('output' in rows[1] && rows[1].output === undefined).toBe(true);

    const sg = messages(DEFAULT_LOCALE).stages;
    expect(noteOf(runs, steps, '02-Enrichment')).toBe(sg.sources(sg.noneLabel, true));
  });
});

/** Every `Array.prototype.push` one rebuild performs, counted. */
function pushesForOneRebuild(runs: RunRecord[], steps: Map<string, StepRecord[]>): number {
  // Counted by hand rather than with `vi.spyOn`: a spy on `push` records its
  // arguments, and recording them is itself an append.
  const real = Array.prototype.push;
  let calls = 0;
  (Array.prototype as unknown as { push: unknown }).push = function push(
    this: unknown[], ...items: unknown[]
  ) {
    calls += 1;
    return real.apply(this, items);
  };
  try {
    buildCases(runs, steps, { limit: 500, locale: DEFAULT_LOCALE, now: () => NOW });
  } finally {
    (Array.prototype as unknown as { push: unknown }).push = real;
  }
  return calls;
}

/** The same window with every DECLARED output emptied: every answer is `null`. */
function answersEmptied(steps: Map<string, StepRecord[]>): Map<string, StepRecord[]> {
  const out = new Map<string, StepRecord[]>();
  for (const [id, held] of steps) {
    out.set(id, held.map((s) => (CASE_OUTPUTS.has(s.nodeId) ? { ...s, output: null } : s)));
  }
  return out;
}

describe('the work one rebuild does to answer those questions', () => {
  it('appends nothing in order to answer: the count does not move when the answers do', async () => {
    const { runs, steps } = await seedWindow(40);

    // The floor: a window too small to read is not a measurement.
    expect(runs.length).toBeGreaterThanOrEqual(150);

    const emptied = answersEmptied(steps);

    // THE FLOOR ON THE OTHER HALF OF THE COMPARISON. `answersEmptied` returning
    // the window unchanged would make the claim below trivially true — the
    // same number compared with itself — so what it removed is counted, in
    // both directions, before either count is taken.
    const answered = (held: Map<string, StepRecord[]>) => [...held.values()]
      .flat()
      .filter((st) => CASE_OUTPUTS.has(st.nodeId) && st.output !== null).length;
    expect(answered(steps)).toBeGreaterThanOrEqual(runs.length);
    expect(answered(emptied)).toBe(0);

    const asRun = pushesForOneRebuild(runs, steps);
    const withNoAnswers = pushesForOneRebuild(runs, emptied);

    // AND A FLOOR ON THE COUNTER ITSELF: every run appends its own execution
    // row, so a counter reporting nothing — a patch on the wrong object, a
    // rebuild that threw and was swallowed — fails here rather than passing
    // the claim below vacuously.
    expect(asRun).toBeGreaterThanOrEqual(runs.length);

    // THE CLAIM A BUDGET CANNOT SATISFY. A reader that collects a node's
    // matching steps into an array in order to read one element of it pays per
    // ANSWER FOUND, so emptying every answer changes the count — measured
    // 3,500 against 1,700 at the 500-run ceiling, and 840 against 408 at the
    // default window. A reader that keeps the last match in a variable pays
    // per row EMITTED, which is a property of the window and not of what is in
    // it, so the two are equal.
    expect(`${withNoAnswers} appends with every answer emptied (${asRun} as the window really is)`)
      .toBe(`${asRun} appends with every answer emptied (${asRun} as the window really is)`);
  });
});
