/**
 * The indexer compiles each tree-sitter pattern once, not once per call.
 *
 * ============================================================================
 * WHY THIS FILE COUNTS WORK AND NOT MILLISECONDS
 *
 * `runQuery` used to read `new Query(TypeScript.typescript, source).matches(root)`
 * — a fresh compilation of a module constant on every call. Nothing is wrong
 * per call, and no assertion about the INDEX can see it: the matcher compiled
 * the second time is identical to the first, so the output was already right.
 * Measured over this repository's own `src` plus a synthetic NestJS corpus,
 * 792,796 bytes of index JSON are byte-identical before and after.
 *
 * So what is claimed here is the WORK: how many times the constructor runs.
 * A timing assertion would be the flaky kind this project removed once, and it
 * would pass on a machine fast enough. The instrument is the constructor
 * itself, wrapped before the indexer is imported — `indexer.ts` destructures
 * `Query` off the native module at import time, so the patch has to be
 * installed first and the import has to be dynamic.
 *
 * The numbers these claims replace, measured on tree-sitter 0.21.1 /
 * tree-sitter-typescript 0.23.2, Node 22.23.5 (`new Query` is 2.3-5.7 ms,
 * `matches()` on a file this size is 29-42 us):
 *
 *   the 474 B fixture controller, once          17 compilations  ->  <= 5
 *   buildRepoIndex over VulnPipe/src (57)      413 compilations  ->     5
 *   synthetic 100 files x 6 handlers         3,700 compilations  ->     5
 *   that last corpus, wall clock             16,549 ms           ->   162 ms
 * ============================================================================
 */

import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';

import {
  CLASS_QUERY,
  METHOD_QUERY,
  INJECTED_PARAM_QUERY,
  MEMBER_CALL_QUERY,
  FREE_CALL_QUERY,
} from './queries.ts';

/** Every pattern this indexer owns. The cache's keys may be these and nothing else. */
const PATTERNS = [
  CLASS_QUERY,
  METHOD_QUERY,
  INJECTED_PARAM_QUERY,
  MEMBER_CALL_QUERY,
  FREE_CALL_QUERY,
];

const require = createRequire(import.meta.url);
const Parser = require('tree-sitter');
const RealQuery = Parser.Query;

/** Every pattern source handed to the constructor, in order. */
const compiled: string[] = [];

class CountingQuery extends RealQuery {
  constructor(language: unknown, source: string) {
    compiled.push(source);
    super(language, source);
  }
}

// Installed before the import, restored immediately after it: the indexer's
// own binding is now the counting subclass, and no other test file in this
// worker sees a patched constructor.
Parser.Query = CountingQuery;
const { indexSource, indexFile } = await import('./indexer.ts');
Parser.Query = RealQuery;

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(here, '__fixtures__', 'order.controller.ts');

/** A second and a third controller, so the corpus is more than one file. */
function controller(name: string, handlers: number): string {
  const methods = Array.from({ length: handlers }, (_, h) => `
  @Get('/:id/${h}')
  async read${h}(@Param('id') id: string) {
    const row = await this.${name}Service.findById(id);
    format(row);
    return row;
  }`).join('\n');
  return `@Controller('${name}')
export class ${name}Controller {
  constructor(private ${name}Service: ${name}Service) {}
${methods}
}
export class ${name}Service {
  async findById(id: string) { return db.one(id); }
}
`;
}

const CORPUS: Array<[string, string]> = [
  ['order.controller.ts', readFileSync(FIXTURE, 'utf8')],
  ['billing.controller.ts', controller('billing', 3)],
  ['invoice.controller.ts', controller('invoice', 2)],
];

function indexCorpus() {
  return CORPUS.map(([file, source]) => indexSource(source, file));
}

/**
 * ONE cold pass, here, at module scope — and that is a property of the thing
 * under test rather than a convenience. The cache lives for the life of the
 * process, so only the FIRST indexing in it can compile anything; a cold-cache
 * claim written inside the second `it()` would read zero and pass over
 * everything. Snapshot what the cold pass did, and claim over the snapshot.
 */
const COLD_INDEXES = indexCorpus();
const COLD_COMPILED = [...compiled];

describe('the indexer compiles each pattern once', () => {
  it('indexes a three-file corpus without compiling any pattern twice', () => {
    // THE FLOOR FIRST. Without it the claim below is a claim about a corpus
    // that produced nothing: an indexer that parsed no class at all compiles
    // one pattern per file and would pass.
    const endpoints = COLD_INDEXES.reduce(
      (n, i) => n + i.controllers.reduce((m, c) => m + c.endpoints.length, 0),
      0,
    );
    expect(COLD_INDEXES).toHaveLength(3);
    expect(endpoints).toBe(7);
    expect(COLD_INDEXES.reduce((n, i) => n + i.classes.length, 0)).toBeGreaterThanOrEqual(5);
    // And it has to exercise more than ONE pattern, or a cache holding a
    // single compiled query would satisfy everything below by compiling once.
    // Measured: no mutation of the cache needs this line — a single-slot cache
    // is killed fifteen times over by the boundary claims, because it cannot
    // be correct. It is kept because it is a claim about the CORPUS, which the
    // next person to edit the three files above can break on its own.
    expect(new Set(COLD_COMPILED).size).toBeGreaterThan(1);

    // The claim. Before the cache this corpus compiled dozens of times: the
    // fixture controller alone bought 17, and `buildRepoIndex` over this
    // repository's own `src` bought 413.
    expect(COLD_COMPILED.length).toBe(new Set(COLD_COMPILED).size);
    expect(COLD_COMPILED.length).toBeLessThanOrEqual(PATTERNS.length);
  });

  it('compiles nothing at all once the patterns are in hand', () => {
    // No "something was compiled first" line here: that would be a second
    // guard where one suffices, since an indexer that compiled nothing ever
    // fails the floor above and both boundary claims below. Measured — the
    // mutation removing such a line survived.
    compiled.length = 0;
    indexCorpus();
    indexSource(CORPUS[0][1], 'order.controller.ts');
    expect(compiled).toEqual([]);
  });

  it('compiles only the patterns this module owns, so the map cannot grow with input', () => {
    // The invariant the comment in `indexer.ts` rests on. A pattern built out
    // of the analysed code would make this map unbounded — and the analysed
    // code is the one thing here an attacker chooses. No mutation of the cache
    // kills this one, which is why it is stated rather than implied: it is a
    // claim about what `runQuery` is ever HANDED, and today every call site
    // passes a constant.
    for (const source of COLD_COMPILED) expect(PATTERNS).toContain(source);
  });

  it('keys the cache on the pattern TEXT, not on a digest of it', () => {
    /**
     * THE ONE CLAIM THAT IS READ OFF THE SOURCE, AND WHY IT HAS TO BE.
     *
     * A mutation that keys the map on `source.length` SURVIVES every
     * behavioural claim in this file, and it is not an equivalent mutant: it
     * is correct only because the five patterns happen to measure 104, 125,
     * 153, 111 and 68 characters. The day a sixth is written the same length
     * as one of those, `runQuery` would serve it the OTHER pattern's matcher —
     * a silently wrong index, i.e. routes and guards the detector never sees,
     * which is `CLAUDE.md`'s "cache key that does not carry the code" on the
     * half of the product that reads code.
     *
     * It cannot be claimed behaviourally from outside: `runQuery` is private,
     * and the only two patterns of equal length are the ones that do not exist
     * yet. So the key expression is read instead.
     *
     * The FLOOR is load-bearing and the comment strip is not, and both were
     * measured rather than reasoned: blinding the reader with the floor kept
     * fails this test, removing the floor alone does not, and `indexer.ts`
     * currently holds ZERO comment blocks naming `COMPILED_QUERIES.get(` — so
     * the strip changes nothing today. It stays because the next paragraph
     * written above that line could quote it, and then the prose would vouch
     * for the code. The note is here so nobody believes a test stands behind
     * it.
     */
    const source = readFileSync(join(here, 'indexer.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    const keys = [...source.matchAll(/COMPILED_QUERIES\.(get|set)\(\s*([^,)]+)/g)]
      .map((m) => m[2].trim());
    expect(keys.length).toBeGreaterThanOrEqual(2); // a walk that finds nothing agrees with everything
    for (const key of keys) expect(key).toBe('source');
  });
});

describe('what the cache must not change', () => {
  // Both claims pass BEFORE the cache as well as after, on purpose: a shared
  // compiled query that leaked state between files, or between two runs over
  // one file, would be a correctness defect and not an optimisation.

  it('gives each file of a corpus its own index', () => {
    const [order, billing, invoice] = COLD_INDEXES;
    expect(order.controllers[0].controller).toBe('OrderController');
    expect(order.controllers[0].endpoints.map((e) => e.route)).toEqual([
      '/orders/:id',
      '/orders/public/:id',
    ]);
    expect(billing.controllers[0].controller).toBe('billingController');
    expect(billing.controllers[0].endpoints).toHaveLength(3);
    expect(invoice.controllers[0].controller).toBe('invoiceController');
    expect(invoice.controllers[0].endpoints).toHaveLength(2);
    // The symbol table is read through METHOD_QUERY and INJECTED_PARAM_QUERY,
    // i.e. through the two patterns this corpus reuses most.
    expect(order.controllers[0].injection_map).toEqual({
      orderService: 'OrderService',
      logger: 'LoggerService',
    });
    expect(billing.controllers[0].injection_map).toEqual({ billingService: 'billingService' });
  });

  it('gives the same answer the fifth time as the first', () => {
    const first = JSON.stringify(indexFile(FIXTURE));
    for (let pass = 0; pass < 4; pass += 1) {
      expect(JSON.stringify(indexFile(FIXTURE))).toBe(first);
    }
  });
});
