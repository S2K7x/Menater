/**
 * A call that could not be MADE, and what the operator is told about it.
 *
 * ============================================================================
 * WHY THIS FILE EXISTS
 *
 * Node's `fetch` rejects EVERY transport fault with the same two words. The
 * reason sits one level down in `err.cause`, and all four adapters read
 * `(error as Error).message` instead — so a hostname with a typo, a model
 * server that is switched off, a firewall, an `https` base URL pointed at a
 * plain-HTTP listener and a peer that hung up mid-handshake all reached the
 * scan report as `fetch failed`.
 *
 * MEASURED on Node 22.23.5 over real loopback sockets, before the fix. Five
 * faults, and the number of DISTINCT sentences each adapter produced for them:
 *
 *   adapter                 sentences   what it said
 *   OllamaClient                1       "Serveur Ollama injoignable sur <url> :
 *                                        fetch failed. Est-il démarré ?"
 *   OpenAiCompatibleClient      1       "Appel openrouter impossible : fetch failed"
 *   GeminiClient                1       "Appel Gemini impossible : fetch failed"
 *   AnthropicClient             1       "API Anthropic injoignable."
 *
 * The paid adapter is the worst of the four and it is not a `fetch failed`
 * case: the SDK wraps whatever its transport threw into `APIConnectionError`
 * (message `"Connection error."`, cause the `TypeError`, cause of THAT the
 * coded `Error`) and the catch replaced all of it with a sentence naming
 * nothing. Its own deadline landed there too — `APIConnectionTimeoutError`
 * extends `APIConnectionError`, so the sibling branch above caught it and
 * reported a host that did not answer in time as a host that could not be
 * reached.
 *
 * And Ollama's sentence ends `Est-il démarré (\`ollama serve\`) ?` — a
 * question about a state that did not occur on four of those five faults. It
 * is the rule this project states about `makeLlm`: *a fallback sentence must
 * not be reachable from a state it does not describe.*
 *
 * WHY REAL SOCKETS AND NOT A FAKE. The whole subject is what Node's own
 * transport rejects with. An injected `fetch` hands back whatever the test
 * wrote, so it would agree with any implementation — the reason
 * `redirect.test.ts` and `provider-body.test.ts` both drive real servers. The
 * five faults here are provoked, never borrowed from the machine: the refused
 * port is a server this file listened on and closed, the unresolvable name is
 * under `.invalid` (reserved by RFC 2606), and nothing depends on what else
 * happens to be listening.
 * ============================================================================
 */

import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';

import { AnthropicClient } from './anthropic.ts';
import { GeminiClient } from './gemini.ts';
import { OllamaClient } from './ollama.ts';
import { OpenAiCompatibleClient } from './openai-compatible.ts';
import { LlmError, describeFetchError, type LlmClient, type LlmRequest } from './types.ts';

const REQUEST: LlmRequest = {
  system: 'You audit code.',
  user: 'app.get("/orders/:id", (req, res) => db.find(req.params.id))',
  schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
};

/** No wait: a test that verifies a SENTENCE has no reason to serve a backoff. */
const ONCE = { attempts: 1, sleep: async (): Promise<void> => undefined };

const open: Server[] = [];
const ANTHROPIC_BASE_URL = process.env.ANTHROPIC_BASE_URL;

afterEach(async () => {
  // `closeAllConnections` FIRST, and it is not tidiness: a deadline that
  // expires abandons an open socket at a server that will never answer, and
  // `close()` alone waits for that connection to go of its own accord.
  // Measured: 4,004 ms per teardown, 16.5 s of this file's 17.8 s — the slow
  // test people learn to re-run rather than believe.
  await Promise.all(open.splice(0).map((s) => {
    s.closeAllConnections();
    return new Promise((r) => s.close(r));
  }));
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

/** A port nobody is listening on, because this file just stopped listening. */
async function refusedPort(): Promise<string> {
  const url = await listen(() => undefined);
  const server = open.pop()!;
  await new Promise<void>((r) => server.close(() => r()));
  return url;
}

/** A listener that accepts the connection and answers nothing, ever. */
function silentListener(): Promise<string> {
  return listen((req) => req.resume());
}

interface Driven {
  name: string;
  /**
   * Points the client at a base URL, with every wait removed.
   *
   * `deadlineMs` is what makes the deadline claim affordable: the SDK's own
   * default is ten minutes, so without it the Anthropic row would sit there
   * for the length of a lunch break. Measured: 153 ms with it.
   */
  make: (baseUrl: string, deadlineMs?: number) => LlmClient;
}

/**
 * The adapters that put a request on a socket.
 *
 * Anthropic is here although it never calls `fetch` itself: the SDK owns the
 * socket, `ANTHROPIC_BASE_URL` is the operator's knob, and a sweep of this
 * directory's own call sites walks straight past it — the note
 * `redirect.test.ts` already carries about the same file.
 */
const DRIVEN: Driven[] = [
  {
    name: 'OllamaClient',
    make: (baseUrl, timeoutMs) => new OllamaClient({ model: 'm', baseUrl, retry: ONCE, timeoutMs }),
  },
  {
    name: 'OpenAiCompatibleClient',
    make: (baseUrl, timeoutMs) =>
      new OpenAiCompatibleClient({
        providerName: 'openrouter', apiKey: 'k', model: 'm', baseUrl, retry: ONCE, timeoutMs,
      }),
  },
  {
    name: 'GeminiClient',
    make: (baseUrl, timeoutMs) =>
      new GeminiClient({ apiKey: 'k', model: 'm', baseUrl, retry: ONCE, timeoutMs }),
  },
  {
    name: 'AnthropicClient',
    make: (baseUrl, timeoutMs) => {
      process.env.ANTHROPIC_BASE_URL = baseUrl;
      return new AnthropicClient({ apiKey: 'k', model: 'm', retry: ONCE, maxRetries: 0, timeoutMs });
    },
  },
];

/**
 * Clients that reach no socket, and why each one is not in `DRIVEN`.
 *
 * Asserted in the other direction below, so an entry whose class has gone
 * fails and asks to be deleted rather than passing over nothing.
 */
const NO_SOCKET: Record<string, string> = {
  FakeLlmClient: 'answers from a scripted list; there is no call to fail',
  ClaudeSubscriptionClient:
    'speaks to the agent SDK over the person own session: a spawned process, not an address',
};

/** Every `LlmClient` this directory exports, read off the directory. */
async function exportedClients(): Promise<string[]> {
  const files = readdirSync(new URL('.', import.meta.url))
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

  const found: string[] = [];
  for (const file of files) {
    // An absolute `file://` URL rather than a relative template: vite's
    // dynamic-import-vars plugin rewrites the second and warns on every run.
    const module = (await import(new URL(file, import.meta.url).href)) as Record<string, unknown>;
    for (const [name, value] of Object.entries(module)) {
      if (typeof value !== 'function') continue;
      const proto = (value as { prototype?: Record<string, unknown> }).prototype;
      if (proto && typeof proto.complete === 'function') found.push(name);
    }
  }
  return found.sort();
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Drives one client against one fault and hands back what it said. */
async function sentenceFor(client: LlmClient): Promise<string> {
  const error = await client.complete(REQUEST).then(() => null, (e: unknown) => e);
  expect(error, 'the fault produced no error at all').not.toBeNull();
  expect(error).toBeInstanceOf(LlmError);
  return messageOf(error);
}

describe('the set of clients this rule covers is derived, not listed', () => {
  it('every exported LlmClient is either driven here or exempt with a reason', async () => {
    const all = await exportedClients();
    // A floor, measured: four adapters that dial plus the two that do not.
    // Without it, a walk that found nothing would agree with everything.
    expect(all.length).toBeGreaterThanOrEqual(6);
    const covered = new Set([...DRIVEN.map((d) => d.name), ...Object.keys(NO_SOCKET)]);
    expect(all.filter((n) => !covered.has(n))).toEqual([]);
  });

  it('no exemption outlives the class it names', async () => {
    const all = new Set(await exportedClients());
    expect(Object.keys(NO_SOCKET).filter((n) => !all.has(n))).toEqual([]);
    // And an exemption may not quietly become the whole list.
    expect(DRIVEN.length).toBeGreaterThan(Object.keys(NO_SOCKET).length);
  });
});

describe('five transport faults, five different things to go and fix', () => {
  for (const { name, make } of DRIVEN) {
    it(`${name}: no two of them read the same`, async () => {
      const said = [
        await sentenceFor(make(await refusedPort())),
        await sentenceFor(make('http://vulnpipe-nothing-resolves-here.invalid')),
        await sentenceFor(make(await listen((req) => req.socket.destroy()))),
        await sentenceFor(make(await silentListener(), 120)),
        await sentenceFor(make((await silentListener()).replace('http://', 'https://'))),
      ];
      // The defect, stated as the operator met it: one sentence for five
      // faults with five different remedies.
      expect(new Set(said).size, said.join('\n')).toBe(said.length);
    });

    it(`${name}: a refused connection says nothing is listening`, async () => {
      const said = await sentenceFor(make(await refusedPort()));
      expect(said).toMatch(/nothing is listening/i);
      expect(said).toContain('ECONNREFUSED');
    });

    it(`${name}: a name that does not resolve says so, and not "fetch failed"`, async () => {
      const said = await sentenceFor(make('http://vulnpipe-nothing-resolves-here.invalid'));
      expect(said).toMatch(/host cannot be found/i);
      expect(said).not.toMatch(/fetch failed/i);
    });

    it(`${name}: a peer that hangs up says the other end closed`, async () => {
      const said = await sentenceFor(make(await listen((req) => req.socket.destroy())));
      expect(said).toMatch(/closed the connection before answering/i);
    });

    it(`${name}: TLS asked of a plain listener names the TLS fault`, async () => {
      const plain = (await silentListener()).replace('http://', 'https://');
      const said = await sentenceFor(make(plain));
      // The code is what an operator searches for. The OpenSSL message behind
      // it is 150 characters of C file paths and is deliberately not quoted.
      expect(said).toContain('ERR_SSL_WRONG_VERSION_NUMBER');
      expect(said).not.toMatch(/openssl|\.c:\d+/i);
    });

    it(`${name}: the deadline expiring is not a host that could not be reached`, async () => {
      const said = await sentenceFor(make(await silentListener(), 120));
      expect(said).toMatch(/did not answer before the deadline/i);
      // The host accepted the connection. Nothing here may send somebody to
      // check an address, a firewall or whether a service is running.
      expect(said).not.toMatch(/nothing is listening|cannot be found|ollama serve/i);
    });
  }
});

describe('a question is asked only in the state that makes it worth asking', () => {
  it('Ollama offers `ollama serve` when nothing is listening', async () => {
    const said = await sentenceFor(new OllamaClient({
      model: 'm', baseUrl: await refusedPort(), retry: ONCE,
    }));
    expect(said).toContain('ollama serve');
  });

  for (const [fault, baseUrl, deadlineMs] of [
    ['the name does not resolve', async () => 'http://vulnpipe-nothing-resolves-here.invalid', undefined],
    ['the peer hangs up', async () => listen((req) => req.socket.destroy()), undefined],
    ['the deadline expires', async () => silentListener(), 120],
  ] as const) {
    it(`and not when ${fault}`, async () => {
      const said = await sentenceFor(new OllamaClient({
        model: 'm', baseUrl: await baseUrl(), retry: ONCE, timeoutMs: deadlineMs,
      }));
      expect(said).not.toContain('ollama serve');
    });
  }
});

describe('the paid adapter does not lose what the SDK wrapped', () => {
  it('recovers the coded reason out of APIConnectionError.cause', async () => {
    process.env.ANTHROPIC_BASE_URL = await refusedPort();
    const said = await sentenceFor(
      new AnthropicClient({ apiKey: 'k', model: 'm', retry: ONCE, maxRetries: 0 }),
    );
    expect(said).toContain('ECONNREFUSED');
    // `"Connection error."` is the SDK's own sentence for every one of these.
    // Forwarding it, or replacing it with one of ours that names nothing, is
    // the same loss.
    expect(said).not.toMatch(/^Connection error\.$/);
  });

  it('and tells its own deadline from a host it could not reach', async () => {
    process.env.ANTHROPIC_BASE_URL = await silentListener();
    const said = await sentenceFor(
      new AnthropicClient({ apiKey: 'k', model: 'm', retry: ONCE, maxRetries: 0, timeoutMs: 120 }),
    );
    expect(said).toMatch(/did not answer before the deadline/i);
  });
});

describe('what this change must NOT have moved', () => {
  /**
   * Both pass BEFORE the fix as well, on purpose. They are not the change,
   * they are what stops it being widened into "re-word every error".
   */
  it('an error that already explains itself passes through untouched', async () => {
    // A refused redirect is an ANSWER, not a call that could not be made —
    // the boundary `redirect.test.ts` states and this catch must keep.
    const elsewhere = await listen((_req, res) => {
      res.writeHead(302, { location: 'http://127.0.0.1:9/elsewhere' });
      res.end();
    });
    const said = await sentenceFor(new OpenAiCompatibleClient({
      providerName: 'openrouter', apiKey: 'k', model: 'm', baseUrl: elsewhere, retry: ONCE,
    }));
    expect(said).toContain('redirected this call');
    expect(said).not.toMatch(/could not be made/i);
  });

  it('a straight 200 still yields a verdict', async () => {
    const url = await listen((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
        }));
      });
    });
    const answer = await new OpenAiCompatibleClient({
      providerName: 'openrouter', apiKey: 'k', model: 'm', baseUrl: url, retry: ONCE,
    }).complete<{ ok: boolean }>(REQUEST);
    expect(answer.parsed.ok).toBe(true);
  });
});

/**
 * The console reached this conclusion first, and its table is the one an
 * operator has already read on the Health tab, the Ingestion tab, Settings →
 * MCP and the Lookup tab. Two halves describing ONE refusal in two different
 * wordings is the thing `describeFetchError` exists to prevent, so where both
 * tables word a code they must word it identically.
 *
 * Coverage may differ — this half measured `ERR_SSL_WRONG_VERSION_NUMBER`,
 * which an operator pointing a base URL at a local model server will meet, and
 * the console has not. That is a code one half has not met, not a
 * disagreement.
 *
 * Read as TEXT and never imported: `dashboard/` is a separate package with its
 * own tsconfig, and pulling a console module into this type graph to compare
 * two string tables would be a coupling nobody asked for.
 * `src/lockfile.test.ts` already reads across the halves the same way.
 */
const CODE_SENTENCE = /^\s{2,}([A-Z][A-Z0-9_]+):\s*'((?:[^'\\]|\\.)*)',?\s*$/gm;

function wordedCodes(path: string): Map<string, string> {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
    // A comment naming a code is not a sentence this product prints.
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^[ \t]*\/\/.*$/gm, ' ');
  return new Map([...source.matchAll(CODE_SENTENCE)].map((m) => [m[1]!, m[2]!]));
}

describe('one vocabulary for one refusal, across both halves', () => {
  it('every code both halves word, they word the same', () => {
    const here = wordedCodes('./types.ts');
    const console_ = wordedCodes('../../../../../dashboard/server/http.ts');

    // Vacuity guards: a regex that matched nothing would agree with
    // everything, and so would a table that shared no code with the other.
    expect(here.size, 'this half words no transport code').toBeGreaterThanOrEqual(10);
    expect(console_.size, 'the console half words no transport code').toBeGreaterThanOrEqual(10);
    const shared = [...here.keys()].filter((c) => console_.has(c));
    expect(shared.length, 'the two tables share no code').toBeGreaterThanOrEqual(10);
    expect(here.get('ECONNREFUSED')).toBeDefined();

    const disagree = shared.filter((c) => here.get(c) !== console_.get(c));
    expect(disagree.map((c) => `${c}: ${here.get(c)} / ${console_.get(c)}`)).toEqual([]);
  });
});

describe('the primitive itself', () => {
  it('names the code even when it has no sentence for it', () => {
    const said = describeFetchError(Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error('something nobody has met'), { code: 'EWEIRD' }),
    }));
    expect(said).toContain('EWEIRD');
  });

  it('reads a cause that carries words and no code', () => {
    // Measured: `fetch` to a port the specification blocks rejects with
    // `cause.message: "bad port"` and NO code at all. Falling through to
    // "fetch failed" for it would rebuild the defect inside its own fix.
    const said = describeFetchError(Object.assign(new TypeError('fetch failed'), {
      cause: new Error('bad port'),
    }));
    expect(said).toBe('bad port');
  });

  it('never hands back the two words it exists to replace', () => {
    expect(describeFetchError(new TypeError('fetch failed'))).not.toMatch(/^fetch failed$/);
    expect(describeFetchError(undefined)).toMatch(/no reason given/i);
  });
});
