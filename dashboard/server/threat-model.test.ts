/**
 * The threat model, kept honest against the code it describes.
 *
 * ============================================================================
 * WHY A DOCUMENT GETS A TEST
 *
 * `docs/DEVELOPMENT-PLAN.md`'s Phase 4 gate is not « a threat model exists ».
 * It is *« threat model written, each threat linked to the control and the test
 * that enforces it »* — and a link is exactly the kind of claim that rots in
 * silence. A control gets renamed, a test file moves, and the document goes on
 * naming them: the reader is then worse off than with no document at all, which
 * is the rule `.claude/rules/docs.md` already states (*documentation describing
 * an unimplemented intention is worse than none*).
 *
 * So the document is parsed, and every reference in it is resolved against the
 * tree. Four kinds of claim, and each one fails on a different mistake:
 *
 *   1. A control file it names does not exist.         (the file moved)
 *   2. A control symbol is not DECLARED in that file.  (the symbol was renamed)
 *   3. A test file it names does not exist.            (the test moved)
 *   4. A test file it names is not COLLECTED by its half's vitest
 *      configuration.                                  (the test is not run)
 *
 * The fourth is the one with the sharpest edge, and it is `smoke-harness.test.ts`'s
 * shape: a test nothing runs proves nothing, so a threat whose control is
 * enforced by an uncollected file is an unguarded threat wearing a guard's name.
 *
 * ============================================================================
 * AND THE SUBTRACTION, WHICH IS THE HALF A LIST CANNOT DO
 *
 * The threats are a list, and a list is only ever as complete as the day it was
 * written. One part of this document is not a list, and that part is asserted
 * in BOTH directions: the entry points.
 *
 * `auth.ts` decides, in three lines, what may be reached with no console
 * session — the `PUBLIC_ROUTES` set, the `/api/ingest/:source` data plane, and
 * everything outside the `/api/` namespace. That is a closed catalogue living
 * in code, so:
 *
 *   forward  — every path `auth.ts` exempts is in the document's entry-point
 *              table, marked as outside the lock;
 *   backward — every entry point the table marks as outside the lock is one
 *              `auth.ts` really exempts, by one of its own three rules.
 *
 * A sixth public route therefore cannot be added without this file asking what
 * guards it. The three rules are re-derived from `auth.ts`'s own source rather
 * than from `requiresAuth()`, because `requiresAuth` short-circuits to `false`
 * when no console password is set — which is this suite's state, and would make
 * every claim here pass over any table at all.
 *
 * Floors throughout: a parse that finds nothing must fail rather than pass.
 * ============================================================================
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** vitest runs from `dashboard/`; the document and both halves sit above it. */
const REPO = join(process.cwd(), '..');
const DOC = 'docs/threat-model.md';

const read = (file: string): string => readFileSync(join(REPO, file), 'utf8');

/**
 * Comments are stripped before any declaration is looked for. `types.ts` says
 * « voir `NODE_EFFECTS` » in a doc comment one declaration above the real one,
 * and a sweep that counts a mention as a declaration is a sweep that passes
 * over a deleted symbol.
 */
const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

// ---------------------------------------------------------------------------
// The document, parsed.
// ---------------------------------------------------------------------------

const docText = existsSync(join(REPO, DOC)) ? read(DOC) : '';

/** The cells of a markdown table row, outer pipes dropped. */
function cells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

const backticked = (cell: string): string[] =>
  [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);

const isPath = (token: string): boolean => /\.(ts|tsx|sql)$/.test(token);
const isTestPath = (token: string): boolean => /\.test\.(ts|tsx)$/.test(token);

interface ThreatRow {
  id: string;
  threat: string;
  controlFiles: string[];
  controlSymbols: string[];
  tests: string[];
}

const threats: ThreatRow[] = docText
  .split('\n')
  .filter((line) => /^\|\s*T-\d{2}\s*\|/.test(line))
  .map((line) => {
    const c = cells(line);
    const tokens = backticked(c[2] ?? '');
    return {
      id: c[0]!,
      threat: c[1] ?? '',
      // A control cell is `file.ts` → `symbol`, `symbol`: the paths are the
      // files, everything else backticked in that cell is a symbol they must
      // declare between them.
      controlFiles: tokens.filter(isPath),
      controlSymbols: tokens.filter((t) => !isPath(t)),
      tests: backticked(c[3] ?? '').filter(isTestPath),
    };
  });

interface EntryRow {
  path: string;
  locked: boolean;
}

/** `| `/api/mcp` | … | no |` — the last cell is the human lock. */
const entryPoints: EntryRow[] = docText
  .split('\n')
  .filter((line) => /^\|\s*`\/[^`]*`\s*\|/.test(line))
  .map((line) => {
    const c = cells(line);
    return { path: backticked(c[0]!)[0]!, locked: /^yes$/i.test(c[c.length - 1]!) };
  });

// ---------------------------------------------------------------------------
// `auth.ts`'s three rules, re-derived from its own source.
// ---------------------------------------------------------------------------

const authSource = code(read('dashboard/server/auth.ts'));

const publicRoutes: string[] = (() => {
  const block = /const PUBLIC_ROUTES = new Set\(\[([\s\S]*?)\]\)/.exec(authSource);
  if (!block) return [];
  return [...block[1]!.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
})();

function literalRegex(name: string): RegExp | null {
  const m = new RegExp(`const ${name} = (/.*/)[a-z]*;`).exec(authSource);
  if (!m) return null;
  const body = m[1]!.slice(1, -1);
  return new RegExp(body);
}

const ingestPath = literalRegex('INGEST_PATH');
const apiNamespace = literalRegex('API_NAMESPACE');

/**
 * The document writes the data plane as the pattern an operator reads
 * (`/api/ingest/:source`); `auth.ts` matches concrete paths. One substitution,
 * and it is deliberately a real source name rather than `:source` — the regex
 * carries a `(?!sources$)` exclusion that only a concrete path can exercise.
 */
const concrete = (path: string): string => path.replace(':source', 'wazuh');

/** Exactly `requiresAuth`'s body, with the password-disabled short-circuit out. */
function exemptByCode(path: string): boolean {
  const p = concrete(path);
  if (!apiNamespace!.test(p)) return true;
  if (ingestPath!.test(p)) return true;
  return publicRoutes.includes(p);
}

// ---------------------------------------------------------------------------
// Which patterns each half's vitest configuration actually collects.
// ---------------------------------------------------------------------------

const HALVES = [
  { dir: 'dashboard', config: 'dashboard/vitest.config.ts',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'server/**/*.test.ts'] },
  { dir: 'VulnPipe', config: 'VulnPipe/vitest.config.ts',
    include: ['src/**/*.test.ts'] },
] as const;

/** `src/**\/*.test.ts` -> a regex over the path relative to the half's root. */
function globToRegex(glob: string): RegExp {
  const body = glob
    .split('**/').map((part) => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'))
    .join('(?:.*/)?');
  return new RegExp(`^${body}$`);
}

function collectedBy(file: string): boolean {
  for (const half of HALVES) {
    if (!file.startsWith(half.dir + '/')) continue;
    const rel = file.slice(half.dir.length + 1);
    if (half.include.some((g) => globToRegex(g).test(rel))) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Is a symbol DECLARED in this file, rather than merely mentioned in it?
// ---------------------------------------------------------------------------

const TS_DECL = (symbol: string) =>
  new RegExp(`(?:^|[^\\w.$])(?:export\\s+)?(?:async\\s+)?`
    + `(?:function|const|let|var|class|interface|type|enum)\\s+${symbol}\\b`);

const SQL_DECL = (symbol: string) =>
  new RegExp(`(?:FUNCTION|TRIGGER|TABLE|VIEW|INDEX|ROLE)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${symbol}\\b`, 'i');

function declaresSymbol(file: string, symbol: string): boolean {
  if (!existsSync(join(REPO, file))) return false;
  const text = code(read(file));
  return (file.endsWith('.sql') ? SQL_DECL(symbol) : TS_DECL(symbol)).test(text);
}

// ---------------------------------------------------------------------------

describe('the threat model is a document this repository can still vouch for', () => {
  it('is where the plan says it is', () => {
    expect(existsSync(join(REPO, DOC)) ? DOC : 'absent').toBe(DOC);
  });

  it('carries a threat table, and the parse is not reading an empty one', () => {
    // The floor: a document whose table this file can no longer read must fail
    // here rather than let every claim below pass over nothing.
    expect(threats.length).toBeGreaterThanOrEqual(20);
    expect(new Set(threats.map((t) => t.id)).size).toBe(threats.length);
  });

  it('gives every threat a control, a symbol and a test — no row half filled', () => {
    const thin = threats
      .filter((t) => t.controlFiles.length === 0 || t.controlSymbols.length === 0 || t.tests.length === 0)
      .map((t) => `${t.id}: ${t.controlFiles.length} files, ${t.controlSymbols.length} symbols, ${t.tests.length} tests`);
    expect(thin).toEqual([]);
  });
});

describe('every control it names is still there', () => {
  it('names no file that has moved or gone', () => {
    const missing = threats.flatMap((t) =>
      t.controlFiles.filter((f) => !existsSync(join(REPO, f))).map((f) => `${t.id}: ${f}`));
    expect(missing).toEqual([]);
  });

  it('names no symbol that is not DECLARED in one of its row’s files', () => {
    const unresolved = threats.flatMap((t) =>
      t.controlSymbols
        .filter((s) => !t.controlFiles.some((f) => declaresSymbol(f, s)))
        .map((s) => `${t.id}: ${s} in none of [${t.controlFiles.join(', ')}]`));
    expect(unresolved).toEqual([]);
  });

  it('examined a real number of controls, so an empty answer means something', () => {
    const files = new Set(threats.flatMap((t) => t.controlFiles));
    const symbols = threats.flatMap((t) => t.controlSymbols);
    expect(files.size).toBeGreaterThanOrEqual(20);
    expect(symbols.length).toBeGreaterThanOrEqual(30);
  });
});

describe('every test it names is a test that actually runs', () => {
  it('names no test file that has moved or gone', () => {
    const missing = threats.flatMap((t) =>
      t.tests.filter((f) => !existsSync(join(REPO, f))).map((f) => `${t.id}: ${f}`));
    expect(missing).toEqual([]);
  });

  it('names no test file outside its half’s collected patterns', () => {
    // A test nothing runs proves nothing — `smoke-harness.test.ts`'s claim,
    // applied to every file this document leans on.
    const uncollected = threats.flatMap((t) =>
      t.tests.filter((f) => !collectedBy(f)).map((f) => `${t.id}: ${f}`));
    expect(uncollected).toEqual([]);
  });

  it('reads the include patterns off the two configurations, not off memory', () => {
    for (const half of HALVES) {
      const source = read(half.config);
      for (const pattern of half.include) expect(source, half.config).toContain(`'${pattern}'`);
    }
  });

  it('examined a real number of tests', () => {
    expect(new Set(threats.flatMap((t) => t.tests)).size).toBeGreaterThanOrEqual(20);
  });
});

describe('the entry points are a subtraction over `auth.ts`, in both directions', () => {
  it('read the three rules out of `auth.ts` rather than restating them', () => {
    // The floor on the parse: a renamed catalogue must fail here, not silently
    // make both directions below vacuous.
    expect(publicRoutes.length).toBeGreaterThanOrEqual(5);
    expect(ingestPath).not.toBeNull();
    expect(apiNamespace).not.toBeNull();
    expect(entryPoints.length).toBeGreaterThanOrEqual(7);
  });

  it('names every path the console lets through with no session', () => {
    const unlocked = new Set(entryPoints.filter((e) => !e.locked).map((e) => concrete(e.path)));
    const undocumented = publicRoutes.filter((p) => !unlocked.has(p));
    expect(undocumented).toEqual([]);
  });

  it('puts nothing outside the lock that `auth.ts` keeps behind it', () => {
    const overclaimed = entryPoints
      .filter((e) => !e.locked && !exemptByCode(e.path))
      .map((e) => e.path);
    expect(overclaimed).toEqual([]);
  });

  it('puts nothing behind the lock that `auth.ts` lets through', () => {
    // The other side of the same subtraction: a row claiming a door is guarded
    // when it is not is the worse of the two mistakes.
    const understated = entryPoints
      .filter((e) => e.locked && exemptByCode(e.path))
      .map((e) => e.path);
    expect(understated).toEqual([]);
  });
});
