/**
 * Is this console allowed to act, and does its own answer say so?
 *
 * ============================================================================
 * WHAT WAS WRONG
 *
 * `GET /api/snapshot` is what every screen of this console polls: the triage
 * queue, the metrics, the health block and the unreduced trace, in one cached
 * object. Measured through the real handler on an install that had left
 * watch-only mode through the control that works
 * (`PUT /api/workflows/variables` -> 200, and the engine then reads
 * `shadowMode = false`):
 *
 *   GET /api/snapshot -> 200, 24,688 bytes
 *   top-level keys: cases, metrics, trace, health, refresh_seconds
 *   health keys   : mode, engine, workflows, audit_db, blocking_findings, checked_at
 *   occurrences of "shadow_mode" in the whole answer: 7  <- all seven are CASES
 *   occurrences of "shadowMode"  in the whole answer: 0
 *   cases[0].shadow_mode = false   (a fact about THAT case, not about the pipeline)
 *
 * So the console could not say, anywhere outside Ingestion -> Pipeline's own
 * fetch of `GET /api/workflows`, whether the next alert's approved action will
 * be executed for real. A per-case badge is HISTORY: it says what the pipeline
 * did to that alert, which is a different fact from what it is about to do —
 * and on an install with no database the sample set answers `alerts_live: 5`,
 * so the metrics cannot be read as the current mode either. They say the
 * opposite of it.
 *
 * ============================================================================
 * WHAT IS CLAIMED
 *
 * 1. The answer carries the pipeline's current authority, on BOTH build paths
 *    (a mounted engine, and the demonstration set an install with no database
 *    falls back to).
 * 2. It is the ENGINE's own reading and never a second one: the field equals
 *    `readShadowMode(pipelineVariables())`, the function `03-AI-Decision`
 *    itself calls, for every shape that function distinguishes — fail-safe
 *    default included. `get_setup_state` already reads it that way for a
 *    model, and two spellings of one number is how the two start disagreeing.
 * 3. A write is not outlived by the cache: pressing the control and polling
 *    again reports the new mode, with no forced rebuild.
 *
 * And one boundary, claimed on purpose and green BEFORE this change as much as
 * after: a CASE's own `shadow_mode` is untouched. The new field reports the
 * configuration; the per-case one reports what happened to that alert, and
 * collapsing them would lose the distinction this file exists to draw.
 * ============================================================================
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRATCH = mkdtempSync(join(tmpdir(), 'menater-authority-'));
process.env.MENATER_CONFIG = join(SCRATCH, 'config.json');
process.env.MENATER_CREDENTIALS = join(SCRATCH, 'credentials.json');

// Imported AFTER the paths above: both are resolved at module load.
const { handleRequest } = await import('./app.ts');
const { getConfig, saveConfig } = await import('./config.ts');
const { pipelineVariables } = await import('./runtime.ts');
const { readShadowMode } = await import('./engine/transforms/decision.ts');
const { invalidate } = await import('./snapshot.ts');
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

async function readSnapshot(query = ''): Promise<any> {
  const answer = await call('GET', `/api/snapshot${query}`);
  expect(answer.status).toBe(200);
  return JSON.parse(answer.body);
}

/** `get_setup_state`, through the real tool the assistant and MCP both call. */
async function setupState(): Promise<any> {
  return TOOL_BY_NAME.get('get_setup_state')!.run({} as any, {} as any);
}

beforeEach(() => {
  // The variables are a store on disk and the snapshot is cached in memory:
  // both have to be put back, or a case reads the previous one's answer.
  saveConfig({ variables: { ...getConfig().variables, 'pipeline.shadowMode': true } } as never);
  invalidate();
});

describe('the console says whether it is allowed to act', () => {
  it('reports a pipeline that executes, on the demonstration path', async () => {
    const put = await call('PUT', '/api/workflows/variables', { 'pipeline.shadowMode': false });
    expect(put.status).toBe(200);

    const snap = await readSnapshot();
    // The install this runs on has no database, so this IS the demonstration
    // path — the one whose sample cases answer `alerts_live: 5` whatever the
    // configuration says.
    expect(snap.health.mode).toBe('demo');
    expect(snap.pipeline.shadow_mode).toBe(false);
  });

  it('reports watch-only mode when that is what the next alert will get', async () => {
    const snap = await readSnapshot();
    expect(snap.pipeline.shadow_mode).toBe(true);
  });

  it('answers the engine’s own reading, for every shape it distinguishes', async () => {
    // The five shapes `readShadowMode` separates, including the two that are
    // not booleans: an interface writes `false`, a hand-edited config.json can
    // hold `"false"`, and anything unreadable is watch-only.
    const shapes: unknown[] = [true, false, 'false', 'true', 'nonsense'];
    for (const value of shapes) {
      saveConfig({ variables: { ...getConfig().variables, 'pipeline.shadowMode': value } } as never);
      invalidate();
      const snap = await readSnapshot();
      const engine = readShadowMode(pipelineVariables()).shadowMode;
      expect(snap.pipeline.shadow_mode, `shape ${JSON.stringify(value)}`).toBe(engine);
      // And the same answer the assistant and the MCP endpoint already give a
      // model: one reading of one store, or the screen and the model disagree
      // about whether this console is acting.
      expect((await setupState()).shadow_mode, `shape ${JSON.stringify(value)}`).toBe(engine);
    }
  });

  it('carries the fail-safe when the variable is absent altogether', async () => {
    const vars = { ...getConfig().variables };
    delete (vars as Record<string, unknown>)['pipeline.shadowMode'];
    saveConfig({ variables: vars } as never);
    invalidate();

    expect(readShadowMode(pipelineVariables()).shadowMode).toBe(true);
    expect((await readSnapshot()).pipeline.shadow_mode).toBe(true);
  });
});

describe('the cache does not outlive the write', () => {
  it('reports the new mode on the next ordinary poll, unforced', async () => {
    // Warm the cache with the state BEFORE the press. Without this the test
    // would pass over a console that never caches at all.
    expect((await readSnapshot()).pipeline.shadow_mode).toBe(true);

    const put = await call('PUT', '/api/workflows/variables', { 'pipeline.shadowMode': false });
    expect(put.status).toBe(200);

    // No `?force=1`: that flag is the Refresh button's, and a kill switch
    // whose effect is only visible to somebody who presses Refresh is a
    // control nobody can trust.
    expect((await readSnapshot()).pipeline.shadow_mode).toBe(false);
  });
});

describe('a case’s own shadow_mode is a different fact', () => {
  it('leaves it exactly where it was', async () => {
    // Green BEFORE this change as much as after, on purpose: the per-case
    // field says what the pipeline DID to that alert. Reporting the
    // configuration must not rewrite the history beside it.
    const snap = await readSnapshot();
    expect(snap.cases.length).toBeGreaterThan(0);
    for (const c of snap.cases) expect(typeof c.shadow_mode).toBe('boolean');
    expect(snap.cases.some((c: any) => c.shadow_mode === false)).toBe(true);
  });
});
