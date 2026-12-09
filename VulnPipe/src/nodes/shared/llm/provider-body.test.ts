/**
 * A provider's answer, and what happens when its body cannot explain itself.
 *
 * ============================================================================
 * WHY THIS FILE EXISTS
 *
 * The three `fetch`-based adapters read their answer with
 * `await response.json()`, placed AFTER the try that catches a call which
 * could not be MADE and BEFORE the status classification. So a refusal whose
 * body is not JSON never reached the classification: the parser threw first,
 * with a sentence about JSON syntax naming neither the provider nor the
 * status — and `withRetry` only retries an `LlmError`, so the retry went with
 * it. The one refusal that layer exists for was the one it could not see.
 *
 * MEASURED on Node 22.23.5, real loopback sockets, one server per shape,
 * before the fix. `requests` is how many times the server was dialled:
 *
 *   answer                      error                                requests
 *   429 + text/html page        SyntaxError: Unexpected token '<'    1
 *   429 + JSON error (CONTROL)  LlmError rate_limit, retryable       3
 *   401 + empty body            SyntaxError: Unexpected end of…      1
 *   502 + text/html page        SyntaxError: Unexpected token '<'    1
 *   200, body cut after head    TypeError: terminated                1
 *   200 + literal `null`        TypeError: Cannot read properties…   1
 *
 * The control is what says the instrument reads the right thing: with a JSON
 * body the same 429 WAS classified and WAS retried three times. The first row
 * is the ordinary shape of a rate limit imposed by a gateway in front of a
 * provider rather than by the provider itself — Cloudflare answers HTML
 * carrying `error code: 1015`.
 *
 * WHY REAL SOCKETS AND NOT A FAKE. The same reason `redirect.test.ts` gives:
 * an injected transport hands back whatever `Response` the test wrote, so it
 * cannot show a body that could not be READ at all, and a synthetic answer
 * would agree with any implementation. A truncated `content-length` dropped
 * mid-answer is a network fact, and only a socket can state it.
 *
 * WHAT IS CLAIMED, AND HOW. Three of the four claims are about the SET of
 * clients rather than about the three files this change touched: a fifth
 * adapter added to this directory is driven by `clients()` on the day it is
 * written, or the derivation fails and names it. A text sweep was the other
 * option and is not available — `typescript` here is 7.0.2, the native port,
 * which exports no compiler API (measured: two exported keys), and this
 * directory's own prose quotes `response.json()` a dozen times, so a regex
 * over the source would vouch for a comment.
 * ============================================================================
 */

import { readdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';

import { AnthropicClient } from './anthropic.ts';
import { GeminiClient } from './gemini.ts';
import { OllamaClient } from './ollama.ts';
import { OpenAiCompatibleClient } from './openai-compatible.ts';
import { LlmError, readProviderBody, type LlmClient, type LlmRequest } from './types.ts';

const REQUEST: LlmRequest = {
  system: 'You audit code.',
  user: 'app.get("/orders/:id", (req, res) => db.find(req.params.id))',
  schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
};

/** No wait: a test that verifies a CLASSIFICATION has no reason to serve it. */
const FAST_RETRY = { attempts: 3, sleep: async (): Promise<void> => undefined };
const ONCE = { attempts: 1, sleep: async (): Promise<void> => undefined };

const open: Server[] = [];
const ANTHROPIC_BASE_URL = process.env.ANTHROPIC_BASE_URL;

afterEach(async () => {
  await Promise.all(open.splice(0).map((s) => new Promise((r) => s.close(r))));
  // Restored rather than deleted: this file leaves the environment the way it
  // found it, whatever it found.
  if (ANTHROPIC_BASE_URL === undefined) delete process.env.ANTHROPIC_BASE_URL;
  else process.env.ANTHROPIC_BASE_URL = ANTHROPIC_BASE_URL;
});

function listen(handler: Parameters<typeof createServer>[1]): Promise<string> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    open.push(server);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

interface Answer {
  status: number;
  body: string;
  contentType?: string;
  /** Promise bytes, send a few, then kill the socket AFTER the head is in. */
  cut?: boolean;
}

/** A server that answers one shape and counts how often it was dialled. */
async function answering(answer: Answer): Promise<{ url: string; hits: () => number }> {
  let hits = 0;
  const url = await listen((req, res) => {
    hits += 1;
    req.resume();
    req.on('end', () => {
      if (answer.cut) {
        res.writeHead(answer.status, { 'content-type': 'application/json', 'content-length': '200' });
        res.write('{"choices"');
        // 150 ms: the client must have resolved the headers first, or `fetch`
        // itself rejects and the body read is never reached.
        setTimeout(() => res.socket?.destroy(), 150);
        return;
      }
      res.writeHead(answer.status, { 'content-type': answer.contentType ?? 'application/json' });
      res.end(answer.body);
    });
  });
  return { url, hits: () => hits };
}

/** A gateway's rate limit, which is HTML and not the provider's JSON. */
const HTML_429 =
  '<html><head><title>429 Too Many Requests</title></head>\n'
  + '<body><h1>error code: 1015</h1></body></html>';

/** An answer every adapter can read: all four shapes in one object. */
const VERDICT = JSON.stringify({
  choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
  candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
  message: { content: '{"ok":true}' },
  content: [{ type: 'text', text: '{"ok":true}' }],
  usage: { input_tokens: 1, output_tokens: 1 },
});

interface Driven {
  name: string;
  /** Points the client at a local socket, with every wait removed. */
  make: (baseUrl: string, retry: typeof FAST_RETRY) => LlmClient;
}

/**
 * The adapters that put a request on a socket.
 *
 * Anthropic is here although it never calls `fetch` itself — the SDK owns the
 * socket, `ANTHROPIC_BASE_URL` is the operator's knob, and a sweep of this
 * directory's own call sites would pass straight over it, which is the note
 * `redirect.test.ts` already carries.
 */
const DRIVEN: Driven[] = [
  {
    name: 'OllamaClient',
    make: (baseUrl, retry) => new OllamaClient({ model: 'm', baseUrl, retry }),
  },
  {
    name: 'OpenAiCompatibleClient',
    make: (baseUrl, retry) =>
      new OpenAiCompatibleClient({ providerName: 'openrouter', apiKey: 'k', model: 'm', baseUrl, retry }),
  },
  {
    name: 'GeminiClient',
    make: (baseUrl, retry) => new GeminiClient({ apiKey: 'k', model: 'm', baseUrl, retry }),
  },
  {
    name: 'AnthropicClient',
    make: (baseUrl, retry) => {
      process.env.ANTHROPIC_BASE_URL = baseUrl;
      return new AnthropicClient({ apiKey: 'k', model: 'm', retry, maxRetries: 0 });
    },
  },
];

/**
 * The local provider, which classifies no status as `auth`.
 *
 * Ollama dials a server on the same machine and there is no api key in the
 * picture, so everything but a 404 is `unavailable` and retryable on purpose —
 * a server that has not finished loading its model is the common case. The
 * `auth` claim below is therefore about the KEYED adapters, as a subtraction
 * rather than a skip: a fifth keyed adapter joins it on the day it is written.
 */
const LOCAL_PROVIDER = 'OllamaClient';

const KEYED = DRIVEN.filter((d) => d.name !== LOCAL_PROVIDER);

/**
 * Clients that reach no socket, and why each one is not in `DRIVEN`.
 *
 * Asserted in the other direction below, so an entry whose class has gone
 * fails and asks to be deleted rather than passing over nothing.
 */
const NO_SOCKET: Record<string, string> = {
  FakeLlmClient: 'answers from a scripted list; there is no far end to misbehave',
  ClaudeSubscriptionClient:
    'speaks to the agent SDK over the person own session: a spawned process, no HTTP body to read',
};

/** Every `LlmClient` this directory exports, read off the directory. */
async function exportedClients(): Promise<string[]> {
  const files = readdirSync(new URL('.', import.meta.url))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

  const found: string[] = [];
  for (const file of files) {
    // An absolute `file://` URL rather than a relative template: vite's
    // dynamic-import-vars plugin rewrites the second and warns on every run
    // that it cannot enumerate this directory, and a warning in a test's
    // output is noise people learn to read past.
    const module = (await import(new URL(file, import.meta.url).href)) as Record<string, unknown>;
    for (const [name, value] of Object.entries(module)) {
      if (typeof value !== 'function') continue;
      const proto = (value as { prototype?: Record<string, unknown> }).prototype;
      if (proto && typeof proto.complete === 'function') found.push(name);
    }
  }
  return found.sort();
}

/** The one sentence no diagnosis here may ever be. */
const JSON_SYNTAX = [
  'is not valid JSON',
  'Unexpected end of JSON input',
  'Unexpected token',
  'Cannot read properties',
];

function names(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

describe('the set of clients this rule covers is derived, not listed', () => {
  it('every exported LlmClient is either driven here or exempt with a reason', async () => {
    const all = await exportedClients();
    // A floor, measured: four HTTP adapters plus the two that reach no socket.
    // Without it a walk that found nothing would agree with everything.
    expect(all.length).toBeGreaterThanOrEqual(6);
    const covered = new Set([...DRIVEN.map((d) => d.name), ...Object.keys(NO_SOCKET)]);
    expect(all.filter((n) => !covered.has(n))).toEqual([]);
  });

  it('no exemption outlives the class it names', async () => {
    const all = new Set(await exportedClients());
    expect(Object.keys(NO_SOCKET).filter((n) => !all.has(n))).toEqual([]);
    // And an exemption may not quietly become the whole list.
    expect(DRIVEN.length).toBeGreaterThan(Object.keys(NO_SOCKET).length);
    // The keyed subset is DRIVEN minus exactly the local provider. Without
    // this, renaming `OllamaClient` would silently subtract nothing — or
    // subtract everything — and the reason above would stop applying to
    // anything.
    expect(DRIVEN.map((d) => d.name)).toContain(LOCAL_PROVIDER);
    expect(KEYED).toHaveLength(DRIVEN.length - 1);
  });
});

describe('a refusal is classified by its STATUS, whatever its body', () => {
  for (const { name, make } of DRIVEN) {
    it(`${name}: a 429 carrying a gateway HTML page is a rate limit, and it is retried`, async () => {
      const server = await answering({ status: 429, body: HTML_429, contentType: 'text/html' });
      const error = await make(server.url, FAST_RETRY).complete(REQUEST).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(LlmError);
      expect((error as LlmError).retryable).toBe(true);
      // Before: one request, because a SyntaxError is not an `LlmError` and
      // `withRetry` does not retry one. The SDK does its own retrying, which
      // `maxRetries: 0` switches off, so it legitimately counts one.
      if (name !== 'AnthropicClient') expect(server.hits()).toBe(3);
    });


    it(`${name}: no diagnosis is ever a sentence about JSON syntax`, async () => {
      for (const answer of [
        { status: 429, body: HTML_429, contentType: 'text/html' },
        { status: 401, body: '' },
        { status: 502, body: HTML_429, contentType: 'text/html' },
        { status: 200, body: 'null' },
        { status: 200, body: '' },
        { status: 200, body: HTML_429, contentType: 'text/html' },
        { status: 200, body: VERDICT, cut: true },
      ]) {
        const server = await answering(answer);
        const error = await make(server.url, ONCE).complete(REQUEST).catch((e: unknown) => e);

        expect(error, `${answer.status} / ${answer.body.slice(0, 12)}`).toBeInstanceOf(LlmError);
        for (const fragment of JSON_SYNTAX) {
          expect(names(error), `${answer.status} / ${answer.body.slice(0, 12)}`)
            .not.toContain(fragment);
        }
      }
    });
  }

  for (const { name, make } of KEYED) {
    it(`${name}: a 401 with an empty body is an auth failure, and it is NOT retried`, async () => {
      const server = await answering({ status: 401, body: '' });
      const error = await make(server.url, FAST_RETRY).complete(REQUEST).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(LlmError);
      expect((error as LlmError).kind).toBe('auth');
      expect((error as LlmError).retryable).toBe(false);
      // Before: one request too, but for the wrong reason — a SyntaxError is
      // not an `LlmError`, so nothing was retryable and nothing was refused
      // either. The `kind` above is what tells the two apart.
      expect(server.hits()).toBe(1);
    });
  }

  /**
   * Ollama's own classification is deliberately coarser than the other two —
   * everything that is not a 404 is `unavailable` and retryable, because a
   * local server that has not finished loading its model is the common case.
   * Claimed separately rather than bent into the loop above, which is why the
   * 401 claim there reads `auth` for it as well: it does not.
   */
  it('ollama keeps its own vocabulary for a refusal it cannot read', async () => {
    const server = await answering({ status: 503, body: '' });
    const error = await new OllamaClient({ model: 'm', baseUrl: server.url, retry: ONCE })
      .complete(REQUEST)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LlmError);
    expect((error as LlmError).kind).toBe('unavailable');
    expect(names(error)).toContain('503');
    expect(names(error)).toContain('the body is empty');
  });
});

describe('every client lets a test switch the waiting off', () => {
  /**
   * `CLAUDE.md` states this about the whole set — *"every client takes a
   * `retry` option and the error tests pass `{ attempts: 1 }`"* — and it was
   * false for Gemini, which exposed none. That is not a cosmetic gap: it is
   * why this adapter's refusal path had no coverage at all. Measured on the
   * boundary test below, against a retryable 429: **4,268 ms** without the
   * option, 3 ms with it. A test that waits out a real backoff to check a
   * classification is the test people learn to ignore.
   */
  for (const { name, make } of DRIVEN) {
    it(`${name}: an injected attempts of 1 means exactly one request`, async () => {
      const server = await answering({
        status: 429,
        body: JSON.stringify({ error: { message: 'slow down' } }),
      });
      await make(server.url, ONCE).complete(REQUEST).catch(() => undefined);
      expect(server.hits()).toBe(1);
    });
  }
});

describe('the three states a body can be in are three sentences', () => {
  it('an empty body says empty, and a cut one says it was cut', async () => {
    const empty = await answering({ status: 502, body: '' });
    const cut = await answering({ status: 200, body: VERDICT, cut: true });
    const mk = (url: string) =>
      new OpenAiCompatibleClient({ providerName: 'openrouter', apiKey: 'k', model: 'm', baseUrl: url, retry: ONCE });

    const onEmpty = names(await mk(empty.url).complete(REQUEST).catch((e: unknown) => e));
    const onCut = names(await mk(cut.url).complete(REQUEST).catch((e: unknown) => e));

    expect(onEmpty).toContain('the body is empty');
    // `res.text()` rejects AFTER the status line is in. Calling that "empty"
    // sends somebody looking for the intermediary that answered nothing when
    // the fault is the network, so the two may not share a sentence.
    expect(onCut).toContain('cut before it could be read');
    expect(onCut).not.toContain('the body is empty');
    expect(onEmpty).not.toBe(onCut);
  });

  it('a present body is quoted, flattened to one line and clipped', async () => {
    const long = `<html>\n  <body>${'A'.repeat(400)}</body>\n</html>`;
    const server = await answering({ status: 503, body: long, contentType: 'text/html' });
    const message = names(
      await new OpenAiCompatibleClient({
        providerName: 'openrouter', apiKey: 'k', model: 'm', baseUrl: server.url, retry: ONCE,
      }).complete(REQUEST).catch((e: unknown) => e),
    );

    expect(message).toContain('the body is not JSON (text/html)');
    expect(message).toContain('<html>');
    // One line: it is persisted in the run journal and printed in a report.
    expect(message).not.toContain('\n');
    expect(message.length).toBeLessThan(400);
  });

  it('a body that PARSES is not therefore readable', async () => {
    // `null`, a number and a string are valid JSON naming no field, and
    // `null.error` throws. Before: `TypeError: Cannot read properties of null`.
    for (const body of ['null', '42', '"hi"', '[]']) {
      const server = await answering({ status: 200, body });
      const error = await new OllamaClient({ model: 'm', baseUrl: server.url, retry: ONCE })
        .complete(REQUEST)
        .catch((e: unknown) => e);

      expect(error, body).toBeInstanceOf(LlmError);
      expect((error as LlmError).kind, body).toBe('bad_output');
      expect(names(error), body).toContain('not an object');
    }
  });

  it('a success status with an unreadable body is not reported as an empty answer', async () => {
    // `Réponse vide (finish_reason=…)` is true of a JSON answer carrying no
    // content and of nothing else. An HTML page delivered with a 200 is a
    // different fault, and it had been borrowing that sentence.
    const server = await answering({ status: 200, body: HTML_429, contentType: 'text/html' });
    const error = await new OpenAiCompatibleClient({
      providerName: 'openrouter', apiKey: 'k', model: 'm', baseUrl: server.url, retry: ONCE,
    }).complete(REQUEST).catch((e: unknown) => e);

    expect((error as LlmError).kind).toBe('bad_output');
    expect(names(error)).toContain('HTTP 200');
    expect(names(error)).toContain('the body is not JSON');
    expect(names(error)).not.toContain('Réponse vide');
  });
});

/**
 * The boundary. These four pass BEFORE this change as much as after, on
 * purpose: a guard that moved the path which already worked would be worse
 * than the defect, and trading one wrong sentence for another is not a fix.
 */
describe('a provider that explains itself keeps its own words', () => {
  it('a JSON error body still supplies the message and the classification', async () => {
    const server = await answering({
      status: 429,
      body: JSON.stringify({ error: { message: 'rate limited, retry in 7s' } }),
    });
    const error = await new OpenAiCompatibleClient({
      providerName: 'openrouter', apiKey: 'k', model: 'm', baseUrl: server.url, retry: ONCE,
    }).complete(REQUEST).catch((e: unknown) => e);

    expect((error as LlmError).kind).toBe('rate_limit');
    // Byte-identical to what this adapter answered before the change: the
    // status is NOT bolted on when the body named a reason.
    expect(names(error)).toBe('openrouter : rate limited, retry in 7s');
  });

  it("gemini still reads its own error status out of the body", async () => {
    const server = await answering({
      status: 429,
      body: JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota' } }),
    });
    const error = await new GeminiClient({ apiKey: 'k', model: 'm', baseUrl: server.url, retry: ONCE })
      .complete(REQUEST)
      .catch((e: unknown) => e);

    expect(names(error)).toBe('Gemini RESOURCE_EXHAUSTED : quota');
  });

  it('a refusal with no body at all still names only its status when there is nothing else', async () => {
    const server = await answering({ status: 418, body: JSON.stringify({ ok: true }) });
    const error = await new OpenAiCompatibleClient({
      providerName: 'openrouter', apiKey: 'k', model: 'm', baseUrl: server.url, retry: ONCE,
    }).complete(REQUEST).catch((e: unknown) => e);

    // The body parsed and carried no `error`, which is exactly the state the
    // old `?? \`HTTP ${status}\`` described. Unchanged.
    expect(names(error)).toBe('openrouter : HTTP 418');
  });

  it('the happy path still parses a verdict', async () => {
    for (const { name, make } of DRIVEN) {
      const server = await answering({ status: 200, body: VERDICT });
      const answer = await make(server.url, ONCE).complete<{ ok: boolean }>(REQUEST);
      expect(answer.parsed, name).toEqual({ ok: true });
    }
  });
});

describe('readProviderBody never hands back something a field read can crash on', () => {
  it('returns an object for every shape, and says which one it was', async () => {
    const cases: Array<[string, string | null, boolean]> = [
      ['{"a":1}', null, true],
      ['', 'the body is empty', false],
      ['   ', 'the body is empty', false],
      ['<html></html>', 'the body is not JSON', false],
      ['null', 'the body is JSON but not an object', false],
      ['[1]', 'the body is JSON but not an object', false],
    ];
    for (const [body, expected, parsed] of cases) {
      const result = await readProviderBody<{ a?: number }>(
        new Response(body, { status: 200, headers: { 'content-type': 'application/json' } }),
      );
      expect(typeof result.json, body).toBe('object');
      expect(result.json, body).not.toBeNull();
      if (expected === null) expect(result.unreadable, body).toBeNull();
      else expect(result.unreadable ?? '', body).toContain(expected);
      expect(result.json.a === 1, body).toBe(parsed);
    }
  });
});
