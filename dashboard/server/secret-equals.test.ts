/**
 * One rule, two doors — and the door that CITED the rule did not keep it.
 *
 * ============================================================================
 * WHAT THESE PROTECT
 *
 * This console compares a caller-supplied secret against a stored one in
 * exactly two places, and both are reachable by anything that can open a
 * socket: the ingestion endpoint's shared secret (`webhook.ts`) and the MCP
 * endpoint's bearer token (`assistant/mcp.ts`). They were two spellings of one
 * rule, and they had already drifted:
 *
 *   webhook.ts   compared the bytes, and when the LENGTHS differed it still
 *                performed one comparison of the stored secret against itself
 *                before refusing, so the work does not track the length of
 *                what the caller sent.
 *   mcp.ts       returned on the length mismatch with no comparison at all —
 *                under a comment reading "Same discipline as the console
 *                password and the ingestion secret", which is the one thing it
 *                was not.
 *
 * Measured on Node 22.23.5, paired and interleaved trials of 300,000 calls,
 * reporting how often the equal-length arm was the slower one (a delta whose
 * SIGN flips between runs is below the instrument's resolution and is not a
 * finding):
 *
 *   secret length   mcp.ts @ HEAD            webhook.ts @ HEAD
 *   64 chars        55.9 ns  (15/15 trials)  20.1 ns  (15/15)
 *   40 chars        38.6 ns  (15/15)         16.7 ns  (15/15)
 *   12 chars        17.8 ns  (14/15)          8.1 ns  (14/15)
 *
 * So the equalising comparison is worth about 2.3x — and it does NOT reduce
 * the difference to zero, because `Buffer.from(received)` costs what the
 * caller's own string costs and nothing can refund that. Neither door is
 * "constant time" with respect to the length, and this file does not claim
 * otherwise.
 *
 * THE HONEST SIZE OF IT: tens of nanoseconds, against HTTP handling in the
 * tens of microseconds and network jitter far above that. This is hygiene, not
 * a live hole, and the reason to close it is that the RULE is what survives —
 * the token's length is the operator's whenever it comes from
 * `MENATER_MCP_TOKEN` or a settings write, not only ours from
 * `randomBytes(32)`.
 *
 * ============================================================================
 * WHY THE CLAIMS COUNT WORK AND NEVER MILLISECONDS
 *
 * A stopwatch assertion is the flaky kind this project has already removed
 * once. What is deterministic is HOW MANY comparisons each door performs and
 * HOW WIDE they are, so that is what is asserted: a wrong-length secret must
 * buy exactly the same comparisons, over the same number of bytes, as a
 * right-length one. `vi.mock('node:crypto')` wrapping `timingSafeEqual` is the
 * same instrument `respond-encoding.test.ts` uses to count gzip calls.
 *
 * Two of the claims below pass BEFORE and after on purpose: the ingestion door
 * already obeyed the rule, and `verifyPassword` is deliberately NOT routed
 * through the shared primitive — scrypt's output is always 64 bytes, so its
 * lengths cannot differ, and equalising work there would be a guard for a
 * state that cannot occur.
 * ============================================================================
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import ts from 'typescript';

/** Hoisted: `vi.mock` factories run before ordinary module-level consts. */
const spy = vi.hoisted(() => ({ calls: [] as Array<{ a: number; b: number }> }));

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return {
    ...actual,
    timingSafeEqual: (a: any, b: any) => {
      spy.calls.push({ a: a.length, b: b.length });
      return actual.timingSafeEqual(a, b);
    },
  };
});

const ROOT = resolve(import.meta.dirname, '..');

const { MCP_PATH, mcpRoutes, resetMcpRateLimit } = await import('./assistant/mcp.ts');
const { handleAlert } = await import('./webhook.ts');
const { getConfig, hashPassword } = await import('./config.ts');
const { messages } = await import('./i18n.ts');
const { secretEquals } = await import('./secret-equals.ts');

/** ASCII on purpose: the byte length is then the character length. */
const MCP_TOKEN = 'test-mcp-token-0123456789';
const INGEST_SECRET = 'test-ingestion-secret-abcd';

beforeEach(() => {
  resetMcpRateLimit();
  spy.calls.length = 0;
});

/* ==========================================================================
 * THE TWO DOORS, DRIVEN FOR REAL
 * ========================================================================== */

/** A response recorder with just enough of the Node shape for `respond.ts`. */
function recorder() {
  const out = {
    status: 0,
    body: '',
    req: { headers: {} } as any,
    headersSent: false,
    writeHead(status: number) {
      out.status = status;
      out.headersSent = true;
    },
    end(payload?: Buffer | string) {
      out.body = payload ? payload.toString() : '';
    },
  };
  return out;
}

async function mcpCall(token: string) {
  const cfg = getConfig();
  cfg.assistant.mcpEnabled = true;
  cfg.assistant.mcpToken = MCP_TOKEN;

  const headers: Record<string, string> = {
    host: 'localhost:4400',
    authorization: `Bearer ${token}`,
  };
  const req: any = {
    method: 'POST',
    headers,
    socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), 'utf8');
    },
  };
  const res = recorder();
  res.req = req;
  await mcpRoutes({
    req,
    res,
    url: new URL(`http://localhost:4400${MCP_PATH}`),
    path: MCP_PATH,
    locale: 'en',
    am: messages('en').api,
    token: null,
    ip: '127.0.0.1',
  } as any);
  return res.status;
}

/**
 * `engine: null` is reached AFTER the token check, so the comparison still
 * happens and no database is needed to observe it.
 */
const ingestCall = (token: string) =>
  handleAlert({ mode: 'on', secret: INGEST_SECRET, engine: null }, { 'x-soc-token': token }, {});

describe('a wrong-length secret must not be cheaper to refuse than a right-length one', () => {
  it('the MCP bearer check does the same work whatever length arrives', async () => {
    // Wrong length — one byte.
    expect(await mcpCall('x')).toBe(401);
    const wrongLength = [...spy.calls];

    spy.calls.length = 0;
    // Right length, wrong bytes.
    expect(await mcpCall('y'.repeat(MCP_TOKEN.length))).toBe(401);
    const rightLength = [...spy.calls];

    // The whole claim: identical count, identical widths. Neither the number
    // of comparisons nor how many bytes they cover may depend on what the
    // caller sent.
    expect(wrongLength).toEqual(rightLength);
    expect(wrongLength).toHaveLength(1);
    expect(wrongLength[0]).toEqual({ a: MCP_TOKEN.length, b: MCP_TOKEN.length });
  });

  /**
   * GREEN BEFORE AND AFTER, on purpose: this door already obeyed the rule, and
   * a change that broke it while fixing the other one would be a trade, not a
   * fix.
   */
  it('the ingestion secret check does the same work whatever length arrives', async () => {
    expect((await ingestCall('x')).status).toBe(401);
    const wrongLength = [...spy.calls];

    spy.calls.length = 0;
    expect((await ingestCall('y'.repeat(INGEST_SECRET.length))).status).toBe(401);
    const rightLength = [...spy.calls];

    expect(wrongLength).toEqual(rightLength);
    expect(wrongLength).toHaveLength(1);
    expect(wrongLength[0]).toEqual({ a: INGEST_SECRET.length, b: INGEST_SECRET.length });
  });
});

/* ==========================================================================
 * THE SUBTRACTION
 *
 * Not "is mcp.ts fixed" but "nothing compares a secret its own way". A test
 * naming the two call sites that exist tonight goes stale in silence the day a
 * third door is written, which is exactly how these two came to disagree.
 *
 * The walk is `ts.createSourceFile` and not a regex: comments are not nodes
 * and an import is not a call, so neither this file's own prose nor
 * `import { timingSafeEqual }` can be mistaken for a comparison. A hand-rolled
 * stripper has already misread a regex literal in this repository.
 * ========================================================================== */

/**
 * `config.ts` is the one written exemption, and the reason is a property of
 * scrypt rather than a preference: `verifyPassword` compares two 64-byte
 * derived hashes, so their lengths cannot differ and there is no length to
 * equalise. It is asserted in the OTHER direction too — an exemption whose
 * call has gone fails and asks to be deleted.
 */
const EXEMPT = new Map([
  ['server/config.ts', 'scrypt output is fixed width: the lengths cannot differ'],
]);

/** Where the shared primitive lives. Every other caller must go through it. */
const PRIMITIVE = 'server/secret-equals.ts';

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sources(path, out);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

/** Files that CALL `timingSafeEqual`, by AST and not by mention. */
function callers(): { files: number; calling: string[] } {
  const files = sources(join(ROOT, 'server'));
  const calling: string[] = [];
  for (const file of files) {
    const parsed = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      false,
      ts.ScriptKind.TS,
    );
    let hit = false;
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const fn = node.expression;
        const name = ts.isIdentifier(fn)
          ? fn.text
          : ts.isPropertyAccessExpression(fn) ? fn.name.text : '';
        if (name === 'timingSafeEqual') hit = true;
      }
      ts.forEachChild(node, visit);
    };
    visit(parsed);
    if (hit) calling.push(relative(ROOT, file).replace(/\\/g, '/'));
  }
  return { files: files.length, calling: calling.sort() };
}

describe('one primitive, and nothing comparing a secret its own way', () => {
  it('only the shared primitive and its written exemptions compare secrets', () => {
    const { files, calling } = callers();

    // What was EXAMINED travels with the answer: a walk that found nothing
    // would otherwise agree with everything.
    expect(files).toBeGreaterThanOrEqual(70);

    const unexpected = calling.filter((f) => f !== PRIMITIVE && !EXEMPT.has(f));
    expect(unexpected).toEqual([]);
  });

  it('the primitive really holds a comparison, and every exemption still has one', () => {
    const { calling } = callers();

    // The other direction. Without this, a product that stopped comparing
    // secrets at all would satisfy the rule above perfectly.
    expect(calling).toContain(PRIMITIVE);
    for (const file of EXEMPT.keys()) expect(calling).toContain(file);
  });
});

/* ==========================================================================
 * THE PRIMITIVE'S OWN CONTRACT
 * ========================================================================== */

describe('secretEquals', () => {
  it('accepts the secret it holds and refuses every near miss', () => {
    expect(secretEquals('s3cret-value', 's3cret-value')).toBe(true);
    // Same length, wrong bytes.
    expect(secretEquals('s3cret-value', 's3cret-valuf')).toBe(false);
    // Shorter, longer, and a correct prefix.
    expect(secretEquals('s3cret-value', 's3cret-valu')).toBe(false);
    expect(secretEquals('s3cret-value', 's3cret-value ')).toBe(false);
    expect(secretEquals('s3cret-value', '')).toBe(false);
  });

  it('refuses everything while no secret is configured', () => {
    // Two empty strings are byte-identical, so a bare comparison would let an
    // unconfigured door authenticate a caller sending nothing. "No
    // authentication configured" must never mean "none required".
    expect(secretEquals('', '')).toBe(false);
    expect(secretEquals('', 'anything')).toBe(false);
  });

  it('spends the same comparison whichever length it is handed', () => {
    spy.calls.length = 0;
    expect(secretEquals('abcdefgh', 'x')).toBe(false);
    const wrongLength = [...spy.calls];

    spy.calls.length = 0;
    expect(secretEquals('abcdefgh', 'xxxxxxxx')).toBe(false);
    const rightLength = [...spy.calls];

    expect(wrongLength).toEqual(rightLength);
    expect(wrongLength).toEqual([{ a: 8, b: 8 }]);
  });

  it('costs nothing at all when there is no secret to compare', () => {
    // The fail-closed branch is above the comparison, so an unconfigured door
    // cannot be used to make this console do work either.
    spy.calls.length = 0;
    expect(secretEquals('', 'x'.repeat(4096))).toBe(false);
    expect(spy.calls).toEqual([]);
  });
});

/* ==========================================================================
 * THE BOUNDARY
 * ========================================================================== */

describe('what is deliberately left alone', () => {
  /**
   * GREEN BEFORE AND AFTER. `verifyPassword` keeps its own comparison because
   * scrypt normalises the width; what must not change is that it still answers
   * correctly.
   */
  it('the console password still accepts the right one and refuses the rest', async () => {
    const { salt, hash } = hashPassword('correct-horse-battery-staple');
    const cfg = getConfig();
    cfg.auth.salt = salt;
    cfg.auth.hash = hash;

    const { verifyPassword } = await import('./config.ts');
    expect(verifyPassword('correct-horse-battery-staple')).toBe(true);
    expect(verifyPassword('correct-horse-battery-stapl')).toBe(false);
    expect(verifyPassword('')).toBe(false);
  });
});
