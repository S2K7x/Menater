/**
 * What the pipeline DOES has one store, and the console had two.
 *
 * ============================================================================
 * WHY THIS FILE EXISTS
 *
 * `runtime.ts` reads the engine's settings out of `config.variables`, re-read
 * on every call so a change applies to the next alert with no restart. That is
 * the one store. `config.pipeline` was a SECOND one: eleven fields on a
 * Settings sub-tab — watch-only mode, the four chat channels, the ticket and
 * isolation addresses, the isolation TTL and the three error-window numbers —
 * each the twin of a pipeline variable, down to its default value, and read by
 * the engine NOWHERE. `grep` for a consumer returned `saveConfig`'s four
 * clamps, `publicView`, the Settings screen, and one line of
 * `assistant/tools.ts`.
 *
 * It is the n8n era: under n8n those values were the instance's environment,
 * which is why that sub-tab's own effect pill said *restart required*. The
 * built-in engine replaced them with the variables, and the Settings copy was
 * never removed.
 *
 * **Identical defaults are what hid it.** Both stores shipped
 * `shadowMode: true`, `#soc-approvals`, `60`, `5`, `30`; they agree until
 * somebody changes one. *A default that agrees with the default is the hardest
 * kind to see* — this table's own words, about the approval deadline.
 *
 * MEASURED THROUGH THE REAL HANDLERS AND THE REAL SIX WORKFLOWS, on an install
 * that had left watch-only through `PUT /api/workflows/variables` (the control
 * that works) and then pressed the Settings checkbox to go back:
 *
 *                                    screen (GET /api/settings)   get_setup_state
 *   watch-only, variable true  before            true                   true
 *   LIVE, variable false       before            true                   true
 *   watch-only, variable true  after       (no such field)               true
 *   LIVE, variable false       after       (no such field)              false
 *
 * Row 2 is the whole defect, twice over. The operator ticked *Watch-only mode*
 * to stop a console that was acting, was answered **200**, and the box stayed
 * ticked — over a pipeline that went on requesting approvals and executing
 * what was approved. And `get_setup_state` is the assistant's and the MCP
 * endpoint's answer to *is this console allowed to act*: it reported `true`
 * and sent its paragraph with it — *"the pipeline decides and records but
 * executes nothing"* — to a model, about an install executing containments.
 *
 * The other ten are the same shape and two of them are sharper than cosmetic.
 * `endpoint.isolation` is the containment address: filled in on that screen,
 * absent for the engine, and `04-Action-Routing` then FAILS the alert —
 * measured, `Variable "endpoint.isolation" is absent` — on an install whose
 * screen shows the address.
 *
 * THE FIX IS A SUBTRACTION. The duplicate is gone; the controls that work stay
 * exactly where the engine reads them (Ingestion → Pipeline), and
 * `get_setup_state` now reads `readShadowMode`, the function
 * `03-AI-Decision` itself calls — so the report is what the NEXT alert will
 * do, fail-safe default included.
 *
 * WHAT MUST NOT CHANGE, claimed here on purpose by three tests that pass
 * BEFORE this change as much as after: the variables route still reaches the
 * engine, `PUT /api/settings` still applies the sections that were never
 * broken, and the fail-safe still reads an absent variable as watch-only.
 * Removing a control that controlled nothing must not remove one that did.
 * ============================================================================
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRATCH = mkdtempSync(join(tmpdir(), 'menater-pipeline-store-'));
const CONFIG = join(SCRATCH, 'config.json');
process.env.MENATER_CONFIG = CONFIG;
process.env.MENATER_CREDENTIALS = join(SCRATCH, 'credentials.json');

// Imported AFTER the paths above: both are resolved at module load.
const { handleRequest } = await import('./app.ts');
const { getConfig, publicView, saveConfig } = await import('./config.ts');
const { pipelineVariables } = await import('./runtime.ts');
const { readShadowMode } = await import('./engine/transforms/decision.ts');
const { TOOL_BY_NAME } = await import('./assistant/tools.ts');

afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

interface Captured { status: number; body: string }

/** Drives the real handler, exactly as a socket delivers the request. */
async function call(method: string, url: string, payload?: unknown): Promise<Captured> {
  const raw = payload === undefined ? null : JSON.stringify(payload);
  const captured: Captured = { status: 0, body: '' };
  const req: any = {
    method, url, headers: {}, socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (raw !== null) yield Buffer.from(raw, 'utf8');
    },
  };
  const res: any = {
    req,
    headersSent: false,
    writeHead(status: number) { captured.status = status; res.headersSent = true; },
    end(chunk?: Buffer | string) {
      if (chunk) captured.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    },
    setHeader() {},
  };
  await handleRequest(req, res);
  return captured;
}

/** `get_setup_state`, through the real tool the assistant and MCP both call. */
async function setupState(): Promise<any> {
  return TOOL_BY_NAME.get('get_setup_state')!.run({} as any, {} as any);
}

/**
 * The eleven pairs, as DATA, because they are the measurement and not a rule
 * that generalises. Left of the arrow: the field the dead Settings block
 * carried. Right: the pipeline variable the engine really reads.
 *
 * ASSERTED IN BOTH DIRECTIONS. A test that only forbade the field names would
 * go green the day somebody deleted the variables too, which is the opposite
 * defect and a worse one — so the second claim is that every one of these
 * variables still exists.
 */
const DUPLICATED = [
  ['shadowMode', 'pipeline.shadowMode'],
  ['slackApproval', 'slack.approvalChannel'],
  ['slackEscalation', 'slack.escalationChannel'],
  ['slackWarnings', 'slack.warningsChannel'],
  ['slackCritical', 'slack.criticalChannel'],
  ['ticketEndpoint', 'endpoint.ticket'],
  ['isolationEndpoint', 'endpoint.isolation'],
  ['isolationTtlMinutes', 'isolation.ttlMinutes'],
  ['errorWindowMinutes', 'errors.windowMinutes'],
  ['errorSystemicThreshold', 'errors.systemicThreshold'],
  ['errorSuppressMinutes', 'errors.suppressMinutes'],
] as const;

beforeEach(() => {
  const c = getConfig();
  c.auth.enabled = false;
  // The cached object is what the routes read, so the premise is installed
  // there and not only on disk.
  c.variables['pipeline.shadowMode'] = true;
  c.variables['endpoint.isolation'] = '';
});

describe('the console reports what the engine will do, not a settings field', () => {
  /**
   * The four values `readShadowMode` distinguishes, which is more than a
   * boolean: a pipeline variable is a string in the store, and the engine's
   * rule is that ONLY the exact string "false" (or the boolean) leaves
   * watch-only. Rows 2 and 3 are red before this change.
   */
  const CASES: [stored: string | boolean, expected: boolean, why: string][] = [
    [true, true, 'the boolean true: watch-only'],
    [false, false, 'the boolean false: live'],
    ['false', false, 'the STRING "false", which is what the variables route stores'],
    ['no', true, 'anything else: watch-only, because the default is fail-safe'],
  ];

  it.each(CASES)('reports shadow_mode=%s as %s — %s', async (stored, expected) => {
    getConfig().variables['pipeline.shadowMode'] = stored as never;

    const state = await setupState();

    expect(state.shadow_mode).toBe(expected);
    // The property, not just the value: ONE reader. `03-AI-Decision` calls
    // this same function, so the report cannot drift from the decision.
    expect(state.shadow_mode).toBe(readShadowMode(pipelineVariables()).shadowMode);
  });

  it('reads an ABSENT variable as watch-only, and so does the engine', async () => {
    delete getConfig().variables['pipeline.shadowMode'];

    expect((await setupState()).shadow_mode).toBe(true);
    expect(readShadowMode(pipelineVariables()).shadowMode).toBe(true);
  });

  it('keeps the paragraph it sends a model about what shadow mode means', async () => {
    // The sentence is the reason the field is worth getting right: a model
    // reads both, and the value is what makes the paragraph true or false.
    const state = await setupState();
    expect(state.shadow_mode_meaning).toMatch(/executes nothing/);
  });
});

describe('the Settings payload carries no second answer about the pipeline', () => {
  it('offers none of the eleven duplicated fields', async () => {
    const settings = publicView() as Record<string, unknown>;
    const seen: string[] = [];
    for (const section of Object.values(settings)) {
      if (section === null || typeof section !== 'object') continue;
      for (const [field] of DUPLICATED) {
        if (field in (section as Record<string, unknown>)) seen.push(field);
      }
    }

    expect(seen).toEqual([]);
  });

  /**
   * The vacuity guard, and it is the other direction of the same claim: the
   * eleven variables the removed block duplicated have to still be there. A
   * list of forbidden field names is satisfied by a console that configures
   * nothing at all.
   */
  it('still holds every one of the eleven variables the engine reads', () => {
    const vars = getConfig().variables;
    for (const [, variable] of DUPLICATED) {
      expect(Object.hasOwn(vars, variable), `missing variable ${variable}`).toBe(true);
    }
  });

  it('cannot show watch-only ON over an install that has left it', async () => {
    await call('PUT', '/api/workflows/variables', { 'pipeline.shadowMode': false });

    const body = JSON.parse((await call('GET', '/api/settings')).body);

    // The behavioural form of the claim above: there is no field here that
    // could disagree with the engine, and the engine is live.
    expect(JSON.stringify(body.settings)).not.toContain('shadowMode');
    expect(readShadowMode(pipelineVariables()).shadowMode).toBe(false);
    expect((await setupState()).shadow_mode).toBe(false);
  });

  /**
   * `saveConfig` is exported, so the second lock applies here too: a caller
   * that skipped the route must not be able to put the duplicate back on disk.
   */
  it('does not write a pipeline section back into config.json', () => {
    saveConfig({ pipeline: { shadowMode: false, isolationEndpoint: 'https://edr.corp' } } as never);

    expect(getConfig()).not.toHaveProperty('pipeline');
    expect(JSON.parse(readFileSync(CONFIG, 'utf8'))).not.toHaveProperty('pipeline');
    // And it changed nothing about what the pipeline does.
    expect(readShadowMode(pipelineVariables()).shadowMode).toBe(true);
  });
});

/**
 * THE BOUNDARY. These three pass before this change as much as after, on
 * purpose: what was removed is a control that controlled nothing, and taking a
 * working one with it would be a different bug.
 */
describe('the controls that worked still work', () => {
  it('still changes what the pipeline does, through the variables route', async () => {
    const r = await call('PUT', '/api/workflows/variables', {
      'pipeline.shadowMode': false,
      'endpoint.isolation': 'https://edr.corp/isolate',
      'isolation.ttlMinutes': 15,
    });

    expect(r.status).toBe(200);
    expect(readShadowMode(pipelineVariables()).shadowMode).toBe(false);
    expect(pipelineVariables().get('endpoint.isolation')).toBe('https://edr.corp/isolate');
    expect(pipelineVariables().get('isolation.ttlMinutes')).toBe(15);
  });

  it('still refuses a variable name no workflow reads', async () => {
    const r = await call('PUT', '/api/workflows/variables', { 'pipeline.shadowmode': false });

    expect(r.status).toBe(400);
    expect(readShadowMode(pipelineVariables()).shadowMode).toBe(true);
  });

  it('still applies the settings sections that were never broken', async () => {
    const r = await call('PUT', '/api/settings', {
      console: { refreshSeconds: 45, executionWindow: 200, forceDemo: false },
      webhook: { mode: 'on', secret: 'a-shared-secret' },
    });

    expect(r.status).toBe(200);
    expect(getConfig().console.refreshSeconds).toBe(45);
    expect(getConfig().console.executionWindow).toBe(200);
    expect(getConfig().webhook.mode).toBe('on');
    // Rule 1: the secret is stored and never comes back out.
    expect(publicView().webhook.secretSet).toBe(true);
    expect(JSON.stringify(publicView())).not.toContain('a-shared-secret');
  });
});
