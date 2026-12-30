/**
 * Every relative link in this repository's documents resolves to something.
 *
 * ============================================================================
 * WHY THIS FILE EXISTS
 *
 * Nothing in this repository resolved a markdown link, and the 12-15 split —
 * which moved `architecture.md` into `docs/` — left four pointing at the
 * repository root from inside `docs/`: `[dashboard/README.md](dashboard/README.md)`,
 * `[CLARITY.md](CLARITY.md)`, `[DESIGN.md](DESIGN.md)` and `[ROADMAP.md](ROADMAP.md)`,
 * all four resolving under `docs/`, where none of those files is. They shipped
 * fixed on 2026-12-27; what was missing was this — the guard, backlog `B-38`.
 *
 * A broken link is the quietest defect a document can have. It renders as a
 * link, it is the right colour, and it is wrong only for the reader who
 * follows it — which is the next maintainer, looking for the file the sentence
 * just promised them. `.claude/rules/docs.md` already states the general form
 * (*documentation describing an unimplemented intention is worse than none*);
 * a citation of a document that is not there is that sentence about a path.
 *
 * Unlike 2026-12-13's abandoned sweep over backticked tokens, `[text](path)`
 * is an EXACT instrument: the author wrote a destination, in a syntax that has
 * exactly one meaning, so there is nothing here to tune and no heuristic to
 * calibrate.
 *
 * ============================================================================
 * THE ONE REQUIREMENT NOBODY WOULD GUESS UNTIL THEY HIT IT
 *
 * Inline code and fenced blocks must be stripped before matching. A document
 * that QUOTES a broken link does not have one — and two documents here quote
 * these very four: `docs/BACKLOG.md`'s `B-38` row (which also spells the
 * literal `[text](path)`) and the 2026-12-27 nightly entry. Measured tonight:
 * an unstripped resolver reports **10 offenders over this corpus, every one of
 * them inside a code span, and not one of them a link**. That is
 * `.claude/rules/tests.md`'s *strip comments before searching*, on a document
 * that quotes what it is about, and it is asserted here in both directions.
 *
 * ============================================================================
 * WHAT THE CORPUS IS, AND THE ONE DOCUMENT IT LEAVES OUT
 *
 * Every markdown document in the tree, found by WALKING it rather than by a
 * list — a list of documents is a list that rots, and the thing this file
 * exists to catch is rot. `docs/nightly-log/` is in: 146 files whose 145
 * relative links all point inside that same directory, which is how the
 * routine navigates its own memory, and every night hand-writes one more row
 * in its index.
 *
 * `docs/archive/` is the exception, and it is excluded BY NAME rather than
 * skipped quietly: `NIGHTLY.md` forbids editing `ROADMAP-detail.md`, so a red
 * inside it would have no permitted remedy. It holds exactly one broken link
 * (`[VulnPipe/ROADMAP.md](VulnPipe/ROADMAP.md)`, line 19 — the same 12-15
 * split, a fifth time, resolving under `docs/archive/` where that file is
 * not), and that link is this file's CONTROL: a search reporting nothing is
 * evidence only once it has been pointed at something that is really there.
 * The lesson is 2026-12-29's, one instrument over — *do not write a
 * secret-search claim without pointing the search at a secret first*.
 * ============================================================================
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/** vitest runs from `dashboard/`; the documents sit above it. */
const REPO = join(process.cwd(), '..');

/** Directories that hold no document of ours. */
const NOT_OURS = new Set(['node_modules', 'dist', 'coverage', '.git']);

/**
 * Documents read but never resolved, each with the reason it cannot be fixed.
 * Asserted to EXIST below, so an exemption cannot rot into a silent no-op.
 */
const FROZEN = ['docs/archive'] as const;

/** Documents that prove the walk reached each area of the tree. */
const ANCHORS = [
  'CLAUDE.md',
  'README.md',
  'docs/BACKLOG.md',
  'docs/nightly-log/README.md',
  '.claude/rules/tests.md',
  'dashboard/README.md',
  'VulnPipe/README.md',
  'VulnPipe/Prompts/PHASE_1_INDEXER.md',
  'integrations/wazuh/README.md',
] as const;

/* ==========================================================================
 * THE INSTRUMENT
 * ========================================================================== */

/** Every markdown document in the tree, repository-relative, sorted. */
function documents(): string[] {
  const out: string[] = [];
  const walk = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (NOT_OURS.has(entry.name)) continue;
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.md')) out.push(relative(REPO, path).split(sep).join('/'));
    }
  };
  walk(REPO);
  return out.sort();
}

/**
 * The prose of a document: code spans and fenced blocks blanked out.
 *
 * Replaced character for character rather than deleted, so a line number
 * reported below is the line number in the file.
 *
 * TWO THINGS MEASURED RATHER THAN GUESSED, each of which this file got wrong
 * on its first draft:
 *
 *  1. THE FENCE PATTERN ALLOWS LEADING WHITESPACE. Six fences in this
 *     repository are indented inside a list item, and one of them is
 *     `NIGHTLY.md`'s own nightly-entry template: the day it gains a link
 *     example, a pattern anchored at column 0 reads that link as a live one.
 *
 *  2. A CODE SPAN MAY WRAP OVER A LINE, AND 253 OF THEM DO. These documents
 *     wrap at 80 columns, so a span refusing `\n` leaves every wrapped one
 *     unstripped — and worse, it then PAIRS THE BACKTICKS WRONG on the line
 *     where the span ends, which is how the first draft of this file read
 *     a quotation in the 2026-12-30 entry as a broken link. It is also what
 *     CommonMark says: a line ending inside a code span is a space.
 *
 *     A blank line is where that stops. A lone backtick otherwise pairs with
 *     one paragraphs away and blanks everything between them — including, one
 *     day, a real link. Measured over this corpus: pairing across a blank line
 *     blanks **3,272 characters more** than refusing to (369,221 against
 *     365,949, of 2,708,315) for an **identical link census**, so the stricter
 *     rule costs nothing and keeps three thousand characters of prose
 *     examinable. On the single-backtick rule of (3) the same comparison was
 *     10,917 characters, which is how much of the over-blanking was really
 *     mispairing.
 *
 *  3. A SPAN IS DELIMITED BY A RUN OF BACKTICKS, AND THE RUN'S LENGTH IS THE
 *     POINT OF IT. Two backticks are how a span carries a backtick inside it,
 *     which is what you need to quote a pattern — `docs/traps.md`'s own row
 *     about this trap does exactly that, seven spans in this corpus do, and a
 *     single-backtick rule mispairs straight through them. It is the same
 *     failure as (2) and it is strictly worse to get wrong: measured, the
 *     run-aware rule blanks **1,652 characters FEWER** (365,949 against
 *     367,601) *and* leaves no link-shaped site unaccounted, where the
 *     single-backtick rule left one and read a quotation as a broken link.
 *     A stripper that mispairs over-strips and under-strips at the same time,
 *     which is why neither ruler alone can choose between two of them.
 */
function prose(text: string): string {
  const blank = (m: string): string => m.replace(/[^\n]/g, ' ');
  return text
    .replace(/^[ \t]*```[\s\S]*?^[ \t]*```[ \t]*$/gm, blank)
    .replace(/(`+)(?:[\s\S]*?[^`])?\1(?!`)/g, (m) => (/\n[ \t]*\n/.test(m) ? m : blank(m)));
}

/** `[text](target)` and `![alt](target)`, with the line they sit on. */
const LINK = /!?\[[^\]\n]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

/** Where a link-shaped site begins. Used to prove none is skipped. */
const SITE = /\]\(/g;

/** A target that names its own scheme is somebody else's to resolve. */
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

interface Link {
  readonly file: string;
  readonly line: number;
  readonly target: string;
  readonly kind: 'relative' | 'absolute' | 'anchor';
}

function linksOf(file: string, text: string, options: { strip?: boolean } = {}): Link[] {
  const body = options.strip ?? true ? prose(text) : text;
  const out: Link[] = [];
  for (const m of body.matchAll(LINK)) {
    const target = m[1];
    const kind = target.startsWith('#') ? 'anchor' : SCHEME.test(target) ? 'absolute' : 'relative';
    out.push({ file, line: body.slice(0, m.index).split('\n').length, target, kind });
  }
  return out;
}

/** Where a relative target lands, repository-relative. */
function destinationOf(link: Link): string {
  const path = link.target.replace(/#.*$/, '');
  return relative(REPO, resolve(REPO, dirname(link.file), path)).split(sep).join('/');
}

/**
 * The offenders among a set of documents, each sentence naming the RESOLVED
 * path — because `[CLARITY.md](CLARITY.md)` is not wrong, `docs/CLARITY.md` is,
 * and the second is the one the reader has to see to understand the fix.
 */
function offendersIn(files: string[], options: { strip?: boolean } = {}): string[] {
  const strip = options.strip ?? true;
  const out: string[] = [];
  for (const file of files) {
    for (const link of linksOf(file, readFileSync(join(REPO, file), 'utf8'), { strip })) {
      if (link.kind !== 'relative') continue;
      const destination = destinationOf(link);
      if (!existsSync(join(REPO, destination))) {
        out.push(`${file}:${link.line} — (${link.target}) resolves to ${destination}, which does not exist`);
      }
    }
  }
  return out;
}

/* ==========================================================================
 * THE CORPUS, READ ONCE
 * ========================================================================== */

const ALL = documents();
const frozen = ALL.filter((f) => FROZEN.some((dir) => f.startsWith(`${dir}/`)));
const corpus = ALL.filter((f) => !frozen.includes(f));
const links = corpus.flatMap((f) => linksOf(f, readFileSync(join(REPO, f), 'utf8')));
const relativeLinks = links.filter((l) => l.kind === 'relative');

describe('the documents of this repository', () => {
  /* ------------------------------------------------------------------ *
   * THE WALK. A sweep that read nothing must not pass.
   * ------------------------------------------------------------------ */

  it('reads every area of the tree, and enough of it to mean something', () => {
    expect(ALL.length).toBeGreaterThanOrEqual(170);
    expect(ALL.filter((f) => !f.includes('/')).length).toBeGreaterThanOrEqual(8);
    expect(ALL.filter((f) => f.startsWith('docs/nightly-log/')).length).toBeGreaterThanOrEqual(140);
    for (const anchor of ANCHORS) {
      expect(ALL, `the walk did not reach ${anchor}`).toContain(anchor);
    }
  });

  it('leaves out exactly what it declares, and what it declares is really there', () => {
    // Backward: no document is in a third category. Every `.md` the walk found
    // is either resolved or named in FROZEN — never quietly dropped.
    expect([...corpus, ...frozen].sort()).toEqual(ALL);
    expect(corpus.some((f) => frozen.includes(f))).toBe(false);

    // And the exemption cannot rot: a directory that has been renamed away
    // would exclude nothing and would stop being read, in silence.
    for (const dir of FROZEN) {
      expect(existsSync(join(REPO, dir)), `${dir} is exempted and does not exist`).toBe(true);
      expect(statSync(join(REPO, dir)).isDirectory()).toBe(true);
      expect(frozen.filter((f) => f.startsWith(`${dir}/`)).length).toBeGreaterThanOrEqual(1);
    }
  });

  /* ------------------------------------------------------------------ *
   * THE LINKS.
   * ------------------------------------------------------------------ */

  it('accounts for every link-shaped site, so none is examined by nobody', () => {
    // A target carrying a space, or a link text wrapped over two lines, does
    // not match `LINK` — and an unmatched site is a link this file never
    // looked at. The count of `](` is what says whether that happened.
    let sites = 0;
    for (const file of corpus) {
      sites += [...prose(readFileSync(join(REPO, file), 'utf8')).matchAll(SITE)].length;
    }
    expect(sites).toBeGreaterThanOrEqual(200);
    expect(links.length).toBe(sites);
  });

  it('carries enough relative links, and some absolute ones left alone', () => {
    expect(relativeLinks.length).toBeGreaterThanOrEqual(190);
    expect(links.filter((l) => l.kind === 'absolute').length).toBeGreaterThanOrEqual(30);
  });

  it('resolves every relative link it carries', () => {
    expect(offendersIn(corpus)).toEqual([]);
  });

  /* ------------------------------------------------------------------ *
   * THE CONTROL. Nothing above means anything until the instrument has
   * been shown to SEE a broken link.
   * ------------------------------------------------------------------ */

  it('reports the broken link that is really in this tree', () => {
    const found = offendersIn(frozen);
    expect(
      found,
      'the frozen archive holds one broken link and it is this file\'s control: '
        + 'if it has been fixed, point the control at a document of its own rather than deleting it',
    ).toHaveLength(1);
    expect(found[0]).toContain('docs/archive/ROADMAP-detail.md');
    expect(found[0]).toContain('docs/archive/VulnPipe/ROADMAP.md');
  });

  it('answers in both directions on a document of its own', () => {
    const here = 'docs/BACKLOG.md'; // only its directory is used
    const missing: Link = { file: here, line: 1, target: 'nowhere-at-all.md', kind: 'relative' };
    const present: Link = { file: here, line: 1, target: 'BACKLOG.md', kind: 'relative' };
    expect(existsSync(join(REPO, destinationOf(missing)))).toBe(false);
    expect(existsSync(join(REPO, destinationOf(present)))).toBe(true);
    expect(destinationOf(present)).toBe('docs/BACKLOG.md');
  });

  /* ------------------------------------------------------------------ *
   * THE REQUIREMENT, in both directions.
   * ------------------------------------------------------------------ */

  it('does not read a QUOTED link as a link', () => {
    const quoted = 'The row said `[CLARITY.md](CLARITY.md)` and it was wrong.\n';
    const plain = 'The row said [CLARITY.md](CLARITY.md) and it was wrong.\n';
    expect(linksOf('docs/architecture.md', quoted)).toEqual([]);
    expect(linksOf('docs/architecture.md', plain)).toHaveLength(1);
  });

  it('strips a code span that wraps over a line, and pairs what follows it', () => {
    // The real sentence that caught this, from the 2026-12-30 entry: a span
    // wrapped at the 80th column, then a quoted link on the line it ends on.
    // With the span unstripped, the backticks re-pair around the quotation and
    // the link is read as live.
    const wrapped = 'The failure says\n'
      + '`docs/architecture.md:3 — (CLARITY.md) resolves to docs/CLARITY.md, which\n'
      + 'does not exist`. `[CLARITY.md](CLARITY.md)` is not wrong.\n';
    expect(linksOf('docs/nightly-log/2026-12-30.md', wrapped)).toEqual([]);
  });

  it('strips a span delimited by a RUN of backticks, which is how a pattern is quoted', () => {
    // `docs/traps.md`'s row about this trap quotes a pattern that contains a
    // backtick, which is what a two-backtick delimiter is for. A rule that
    // knows only single backticks mispairs from there to the end of the line.
    const run = 'The obvious pattern is ``the span `[^`\\n]*` form`` and it is wrong.\n'
      + 'It must account for every ``](`` it did not match, and `[CLARITY.md](CLARITY.md)` is quoted.\n';
    expect(linksOf('docs/traps.md', run)).toEqual([]);
  });

  it('refuses to pair a code span across a blank line, so prose stays examinable', () => {
    // A lone backtick must not blank everything up to the next one paragraphs
    // away: a link inside that region would be hidden, and a sweep that cannot
    // see is the failure this file is about.
    const straddling = 'A sentence with one ` backtick.\n\nSee [the plan](DEVELOPMENT-PLAN.md) ` here.\n';
    const links = linksOf('docs/architecture.md', straddling);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('DEVELOPMENT-PLAN.md');
  });

  it('does not read a link inside a fenced block, indented or not', () => {
    const fenced = '```markdown\n[CLARITY.md](CLARITY.md)\n```\n';
    // Shaped on `NIGHTLY.md`'s real template block: indented inside a list
    // item AND holding a blank line. The blank line is the point — the code
    // span rule above refuses to pair across one, so it cannot stand in for
    // the fence rule here, and only the fence pattern's indent tolerance
    // covers it. A synthetic without the blank line is covered by both and
    // therefore tests neither: measured, it left the mutation that removes
    // the indent tolerance GREEN.
    const indented = '1. A list item:\n\n   ```markdown\n   # A heading\n\n   [CLARITY.md](CLARITY.md)\n   ```\n';
    expect(linksOf('docs/architecture.md', fenced)).toEqual([]);
    expect(linksOf('docs/architecture.md', indented)).toEqual([]);
  });

  it('is only green because the quoting is stripped, which this corpus proves', () => {
    // Measured 2026-12-30: 10 offenders over this corpus with the stripping
    // off — 5 in `docs/BACKLOG.md`'s own `B-38` row (the four links it quotes,
    // plus the literal `[text](path)`) and 5 in the 2026-12-27 entry — and not
    // one of them is a link. The floor is 1 rather than 10 because those are
    // prose and prose gets reworded; what must stay true is that the stripping
    // is load-bearing, not cosmetic.
    const unstripped = offendersIn(corpus, { strip: false });
    expect(unstripped.length).toBeGreaterThanOrEqual(1);
    expect(offendersIn(corpus)).toEqual([]);
  });

  /* ------------------------------------------------------------------ *
   * TWO SHAPES THE RESOLVER MUST NOT GET WRONG IN EITHER DIRECTION.
   * ------------------------------------------------------------------ */

  it('resolves a link that carries a fragment on its file half', () => {
    const ok: Link = { file: 'docs/architecture.md', line: 1, target: '../DESIGN.md#tokens', kind: 'relative' };
    const bad: Link = { file: 'docs/architecture.md', line: 1, target: '../NOPE.md#tokens', kind: 'relative' };
    expect(destinationOf(ok)).toBe('DESIGN.md');
    expect(existsSync(join(REPO, destinationOf(ok)))).toBe(true);
    expect(existsSync(join(REPO, destinationOf(bad)))).toBe(false);
  });

  it('accepts a link to a directory, which this corpus really carries', () => {
    const directories = relativeLinks.filter((l) => {
      const at = join(REPO, destinationOf(l));
      return existsSync(at) && statSync(at).isDirectory();
    });
    expect(directories.length).toBeGreaterThanOrEqual(1);
  });
});
