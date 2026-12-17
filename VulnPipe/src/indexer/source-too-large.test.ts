/**
 * A source file the reader could not open is counted among the files it read.
 * ============================================================================
 *
 * `Parser.prototype.parse` in the tree-sitter Node binding refuses a source
 * past a fixed size, `buildRepoIndex` catches per file and `continue`s, and
 * `index.files` keeps listing the file it never read. Everything downstream
 * then counts that file as read:
 *
 *   - `estimateScan` publishes `target.files_indexed = index.files.length`,
 *     a field whose NAME claims indexing, shown to an operator before they
 *     pay;
 *   - the pipeline's `indexing done` event says *« We read N file(s) »* with
 *     the same number;
 *   - the only thing that said otherwise was a French string reading
 *     `Fichier ignoré (<path>) : Invalid argument`, which names neither the
 *     size nor the cause, and which `estimator.ts` carries at most THREE of.
 *
 * A route in a skipped file is never listed, never resolved and never
 * analysed — and `list_routes`' own summary is happy to say *« No HTTP route
 * was found in the indexed code »* about a project whose only controller was
 * too big to open. That is *a failure that looks like a success* on the half
 * of the product whose whole claim is that it read your code.
 *
 * THE LIMIT IS IN UTF-16 CODE UNITS, NOT IN BYTES. Measured here rather than
 * assumed, because the obvious fix — reading `statSync(file).size` — is wrong
 * for every file that is not pure ASCII: a 98,301-byte source of three-byte
 * characters parses, and a 32,768-character ASCII one does not.
 *
 * This file drives the producer and all four of its readers, because the
 * defect is not that the gap was unrecorded: it is that every reader shown
 * the NOTES was never shown the GAP.
 */

import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import {
  indexSource,
  PARSE_LIMIT_CHARS,
  SourceTooLargeError,
  type FileIndex,
} from './indexer.ts';
import { buildRepoIndex, describeSkippedFile } from '../mcp-server/repo-index.ts';
import { createServerFromDirectory } from '../mcp-server/server.ts';
import { estimateScan, prepareTarget } from '../orchestration/estimator.ts';
import { resolveTarget } from '../orchestration/scan-target.ts';
import { runScan } from '../orchestration/pipeline.ts';
import { StepEmitter } from '../orchestration/step-events.ts';
import { FakeLlmClient } from '../nodes/shared/llm/fake.ts';

const here = dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = join(here, '..');

/** A controller the indexer finds, as a route it would list. */
const controller = (name: string, prefix: string, route: string): string => `
@Controller('${prefix}')
export class ${name} {
  constructor(private readonly svc: OrderService) {}
  @Get('${route}')
  findOne(@Param('id') id: string) { return this.svc.findById(id); }
}
`;

/**
 * Pads a real controller past the limit with a single comment line, so the
 * file is over-size for a reason a reader can see and is otherwise valid
 * TypeScript carrying a real route.
 */
const oversizeController = (name: string, prefix: string, route: string): string => {
  const body = controller(name, prefix, route);
  const pad = `// ${'x'.repeat(PARSE_LIMIT_CHARS)}\n`;
  return pad + body;
};

function makeRepo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'vulnpipe-oversize-'));
  for (const [name, content] of Object.entries(files)) {
    const target = join(root, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content, 'utf8');
  }
  return root;
}

/** One small controller that IS indexed, one over-size controller that is not. */
function mixedRepo(): string {
  return makeRepo({
    'src/order.controller.ts': controller('OrderController', 'orders', ':id'),
    'src/admin.controller.ts': oversizeController('AdminController', 'admin', 'users/:id'),
  });
}

// ===========================================================================
// 1. The ruler: where the limit is, and in what unit
// ===========================================================================

describe('the parser size limit', () => {
  it('is 32,768 UTF-16 code units, and one unit under it still parses', () => {
    // The boundary itself, bisected rather than quoted: this is the claim that
    // goes red the day the binding moves, instead of a skip nobody explains.
    const justUnder = `// ${'a'.repeat(PARSE_LIMIT_CHARS - 5)}\n`;
    expect(justUnder).toHaveLength(PARSE_LIMIT_CHARS - 1);
    expect(() => indexSource(justUnder, 'just-under.ts')).not.toThrow();

    const atLimit = `// ${'a'.repeat(PARSE_LIMIT_CHARS - 4)}\n`;
    expect(atLimit).toHaveLength(PARSE_LIMIT_CHARS);
    expect(() => indexSource(atLimit, 'at-limit.ts')).toThrow(SourceTooLargeError);
  });

  it('is not a byte count: a 98 kB source of three-byte characters is read', () => {
    // The fix that reads `statSync(file).size` passes every other claim in
    // this file and is wrong HERE. 32,767 Han characters are 98,301 bytes on
    // disk and the parser takes them; 32,768 ASCII ones are 32,768 bytes and
    // it does not.
    const wide = '漢'.repeat(PARSE_LIMIT_CHARS - 1);
    expect(Buffer.byteLength(wide, 'utf8')).toBeGreaterThan(98_000);
    expect(() => indexSource(wide, 'wide.ts')).not.toThrow();

    const narrow = 'a'.repeat(PARSE_LIMIT_CHARS);
    expect(Buffer.byteLength(narrow, 'utf8')).toBeLessThan(33_000);
    expect(() => indexSource(narrow, 'narrow.ts')).toThrow(SourceTooLargeError);
  });

  it('refuses by name, with the measurement and not with « Invalid argument »', () => {
    // The native side answers `Invalid argument`, which names neither the file
    // nor the size nor the limit. The refusal is ours, before the call.
    let caught: unknown;
    try {
      indexSource('a'.repeat(40_000), 'src/admin.controller.ts');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(SourceTooLargeError);
    const error = caught as SourceTooLargeError;
    expect(error.chars).toBe(40_000);
    expect(error.limit).toBe(PARSE_LIMIT_CHARS);
    expect(error.message).toContain('src/admin.controller.ts');
    expect(error.message).toContain('40,000');
    expect(error.message).toContain('32,768');
    expect(error.message).not.toContain('Invalid argument');
  });
});

// ===========================================================================
// 2. The producer: a file that was not read is not a file that was read
// ===========================================================================

describe('buildRepoIndex', () => {
  it('records the file it could not read, with the count that decided it', () => {
    const root = mixedRepo();
    try {
      const index = buildRepoIndex(root);

      // Listing is unchanged: the file IS a source file of this project.
      expect(index.files).toHaveLength(2);

      // What it contributed is nothing, and that is now said.
      expect(index.skipped).toHaveLength(1);
      expect(index.skipped[0]!.file).toBe('src/admin.controller.ts');
      expect(index.skipped[0]!.chars).toBeGreaterThanOrEqual(PARSE_LIMIT_CHARS);
      expect(index.skipped[0]!.limit).toBe(PARSE_LIMIT_CHARS);

      // And the route in it is absent, which is the cost being named.
      expect([...index.classes.keys()]).toEqual(['OrderController']);
      expect(index.endpoints.map((e) => e.endpoint.route)).toEqual(['/orders/:id']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps the coverage gap out of the notes, so no cap can drop it', () => {
    // `warnings` is a list of NOTES about what was indexed — an ambiguous
    // class name, a partial parse — and `estimator.ts` shows at most three of
    // them. A file that was never opened is not a note about the index: it is
    // a hole in it, and it travels in its own field for that reason.
    const root = makeRepo({
      'a.controller.ts': oversizeController('AController', 'a', ':id'),
      'b.controller.ts': oversizeController('BController', 'b', ':id'),
      'c.controller.ts': oversizeController('CController', 'c', ':id'),
      'd.controller.ts': oversizeController('DController', 'd', ':id'),
    });
    try {
      const index = buildRepoIndex(root);
      expect(index.skipped.map((s) => s.file)).toEqual([
        'a.controller.ts',
        'b.controller.ts',
        'c.controller.ts',
        'd.controller.ts',
      ]);
      expect(index.warnings.join(' ')).not.toContain('a.controller.ts');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ===========================================================================
// 3. The sentence: it names the size, and it only names the limit when the
//    size is what refused the file
// ===========================================================================

describe('describeSkippedFile', () => {
  it('names the file, its length and the limit, in English', () => {
    const sentence = describeSkippedFile({
      file: 'src/admin.controller.ts',
      chars: 40_149,
      limit: PARSE_LIMIT_CHARS,
      reason: 'Invalid argument',
    });
    expect(sentence).toContain('src/admin.controller.ts');
    expect(sentence).toContain('40,149');
    expect(sentence).toContain('32,768');
    expect(sentence).not.toContain('Fichier');
    expect(sentence).not.toContain('Invalid argument');
  });

  it('does not claim the size limit for a file the size did not refuse', () => {
    // The other direction of the subtraction. A read that failed for its own
    // reason keeps that reason; borrowing the size sentence here would be the
    // same defect rebuilt — a sentence reachable from a state it does not
    // describe.
    const sentence = describeSkippedFile({
      file: 'src/locked.controller.ts',
      chars: null,
      limit: PARSE_LIMIT_CHARS,
      reason: "EACCES: permission denied, open 'src/locked.controller.ts'",
    });
    expect(sentence).toContain('src/locked.controller.ts');
    expect(sentence).toContain('EACCES');
    expect(sentence).not.toContain('32,768');
  });
});

// ===========================================================================
// 4. The readers. Every one of them was shown the notes and not the gap.
// ===========================================================================

describe('the estimate an operator reads before paying', () => {
  it('counts the files it indexed, not the files it listed', async () => {
    const root = mixedRepo();
    const target = await resolveTarget(root);
    const ready = await prepareTarget(target);
    try {
      const estimate = await estimateScan({
        target,
        mode: 'full_scan',
        routes: ready.routes,
        index: ready.index,
        provider: ready.provider,
        detection: { provider: 'gemini', model: 'gemini-3.5-flash' },
        arbitration: { provider: 'anthropic', model: 'claude-opus-5' },
        env: {},
      });

      // Two source files, one of them never opened.
      expect(ready.index.files).toHaveLength(2);
      expect(estimate.target.files_indexed).toBe(1);
      expect(estimate.warnings.join(' ')).toContain('src/admin.controller.ts');
    } finally {
      await ready.close();
      await target.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('names every file it could not read, not the first three', async () => {
    const root = makeRepo({
      'a.controller.ts': oversizeController('AController', 'a', ':id'),
      'b.controller.ts': oversizeController('BController', 'b', ':id'),
      'c.controller.ts': oversizeController('CController', 'c', ':id'),
      'd.controller.ts': oversizeController('DController', 'd', ':id'),
      'ok.controller.ts': controller('OkController', 'ok', ':id'),
    });
    const target = await resolveTarget(root);
    const ready = await prepareTarget(target);
    try {
      const estimate = await estimateScan({
        target,
        mode: 'full_scan',
        routes: ready.routes,
        index: ready.index,
        provider: ready.provider,
        detection: { provider: 'gemini', model: 'gemini-3.5-flash' },
        arbitration: { provider: 'anthropic', model: 'claude-opus-5' },
        env: {},
      });

      expect(estimate.target.files_indexed).toBe(1);
      const text = estimate.warnings.join(' ');
      for (const file of ['a.controller.ts', 'b.controller.ts', 'c.controller.ts', 'd.controller.ts']) {
        expect(text).toContain(file);
      }
    } finally {
      await ready.close();
      await target.cleanup();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("the scan's own progress stream", () => {
  it('says what it did not read in the sentence, not behind the technical detail', async () => {
    // `ScanTimeline` renders `event.detail` only when the operator opens
    // « technical detail ». A coverage gap behind a disclosure is a coverage
    // gap nobody sees, so the count is in `plain_language` and the per-file
    // sentences are in the detail beside it.
    const root = mixedRepo();
    const emitter = new StepEmitter('run-oversize');
    try {
      await runScan(
        { repo_path: root, mode: 'full_scan' },
        {
          nodeLlm: new FakeLlmClient([
            {
              parsed: {
                vulnerability: 'IDOR',
                confidence_score: 0.1,
                reason: null,
                plain_language_summary: 'nothing',
                technical_detail: {},
              },
            },
          ]),
          masterLlm: new FakeLlmClient([{ parsed: { findings: [] } }]),
          emitter,
        }
      );

      const indexing = emitter.getHistory().find((e) => e.step === 'indexing' && e.status === 'done');
      expect(indexing).toBeDefined();
      const sentence = indexing!.plain_language;

      // Two claims, read out of the sentence SEPARATELY. The first version of
      // this test asserted `toContain('1 file')` and a mutation putting the
      // listed count back survived it: « We read 2 file(s) … 1 file(s) could
      // not be read » contains « 1 file » perfectly well. The count of what was
      // read and the count of what was not are two numbers, so they are two
      // assertions.
      expect(/read (\d+) file/.exec(sentence)?.[1]).toBe('1');
      expect(/(\d+) file\(s\) could not be read/.exec(sentence)?.[1]).toBe('1');

      // And the file itself in the detail beside it.
      expect(indexing!.detail ?? '').toContain('src/admin.controller.ts');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the MCP answer the detection nodes read', () => {
  it('carries the files that were not indexed beside the routes that were', async () => {
    const root = makeRepo({
      'src/admin.controller.ts': oversizeController('AdminController', 'admin', 'users/:id'),
    });
    const { server } = createServerFromDirectory(root);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'oversize-test-client', version: '0.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const result = await client.callTool({ name: 'list_routes', arguments: {} });
      const payload = result.structuredContent as {
        total: number;
        skipped_files: Array<{ file: string }>;
        plain_language_summary: string;
      };

      // The project's only controller was never opened. « No HTTP route was
      // found in the indexed code » is true of the index and false of the
      // project, so the answer has to carry the difference.
      expect(payload.total).toBe(0);
      expect(payload.skipped_files.map((s) => s.file)).toEqual(['src/admin.controller.ts']);
      expect(payload.plain_language_summary).toContain('src/admin.controller.ts');
    } finally {
      await client.close();
      await server.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// ===========================================================================
// 5. The subtraction: no future reader of the notes is shown them alone
// ===========================================================================

describe('every reader of the index notes', () => {
  it('also reads the coverage gap', () => {
    // Written as a subtraction rather than as a list: the defect was four
    // readers of `index.warnings`, none of which knew a file could be missing.
    // A fifth must not be addable without the same question being asked.
    const offenders: string[] = [];
    let examined = 0;

    const walk = (directory: string): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const full = join(directory, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && entry.name !== '__fixtures__') walk(full);
          continue;
        }
        if (!entry.name.endsWith('.ts') || entry.name.includes('.test.')) continue;
        const source = readFileSync(full, 'utf8');
        // Comments stripped: a mention of the field in prose is not a read.
        const code = source
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/(^|[^:])\/\/.*$/gm, '$1');
        if (!/\bindex\.warnings\b/.test(code)) continue;
        examined += 1;
        if (!/\.skipped\b/.test(code)) offenders.push(full.slice(SRC_ROOT.length + 1));
      }
    };
    walk(SRC_ROOT);

    // A sweep that finds nothing must not pass.
    expect(examined).toBeGreaterThanOrEqual(2);
    expect(offenders).toEqual([]);
  });
});

// A compile-time anchor: `FileIndex` is what `indexSource` returns, and the
// refusal happens before any of it exists.
const _shape: (s: string) => FileIndex = indexSource;
void _shape;
