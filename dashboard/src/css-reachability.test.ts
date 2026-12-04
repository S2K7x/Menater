/**
 * WHICH SHEET A RULE BELONGS IN, AND WHETHER ANYTHING CAN REACH IT AT ALL.
 *
 * ============================================================================
 * THE ONE ARTIFACT NO SWEEP READ
 *
 * This repository turns a found defect into a subtraction. `n8n-removed.test.ts`
 * refuses a user-facing string naming a thing that left; `dead-exports.test.ts`
 * refuses a top-level export nothing imports; `i18n/guide-boundary.test.ts`
 * refuses the Guide's prose on the eager path. Every one of them reads
 * TypeScript. **Nothing read the stylesheets**, and the render-blocking one is
 * where a byte is most expensive: the browser paints nothing until it has
 * arrived.
 *
 * Two kinds of rule were sitting in it, and they have two different remedies.
 *
 * 1. RULES NOTHING CAN RENDER — delete them. W-final bis removed the
 *    shadow-mode comparison screen: its catalogue, its route and
 *    `engine/shadow.ts` all went, and that entry's own conclusion is *"the rule
 *    is now a test"* — a test that walks the CATALOGUE. The eighteen
 *    `.soc-shadow-*` rules were in no corpus, and across every commit in this
 *    repository's history those class names have only ever appeared in
 *    `styles.css`: nothing has rendered one, ever. Four more came from C0.24's
 *    column regrouping (`.soc-row-id`, and `.soc-queue-lede`, whose sentence
 *    now renders inside an `Explain` popover) and from a statbar modifier
 *    nobody wrote (`.soc-stat-ok`); three more in the analysis sheet are the
 *    removed landing page's (`.vp-hero-lede`, `.vp-landing-steps`,
 *    `.vp-card-range`).
 *
 * 2. RULES ONLY A DEFERRED CHUNK CAN REACH — move them beside what renders
 *    them. C0.39 put the Guide behind `React.lazy` and its own prose in its own
 *    catalogue; `vulnpipe/diagrams.css` had already been split out with a
 *    header saying its rules would follow whoever renders them. The Guide's
 *    OWN twenty-five selectors stayed in the sheet the first paint waits for.
 *
 * Neither fails. They are bills, and a bill shows up only if somebody looks.
 *
 * ============================================================================
 * THE GRANULARITY IS NOT THE SAME FOR THE TWO CLAIMS, AND THAT IS THE DESIGN
 *
 * *Unreachable* is a property of a CLASS: a descendant selector needs every one
 * of its classes to exist, so `.soc-shadow-count .soc-faint` is dead because
 * its left half is, although `.soc-faint` is live.
 *
 * *In the wrong sheet* is a property of a SELECTOR, and it has to be, or the
 * rule would demand a move it must not demand. `.soc-app > main > .vp-embed`
 * and `.soc-panel .vp-embed` are the CONSOLE's statement about where the
 * merged analysis section sits in the console's own layout — `vp-embed` is
 * rendered only by the deferred chunk, but those two selectors also name
 * `soc-app` and `soc-panel`, which the eager tree renders. Per class they look
 * like violations; per selector they are what they are, and they stay. No
 * exemption list: the granularity does the work.
 *
 * ============================================================================
 * THE INSTRUMENT, AND THE TWO WAYS IT READS THE REASSURING ANSWER
 *
 * A SHEET IS NEVER IN ITS OWN CORPUS. `styles.css` contains `.soc-doc` in its
 * own text; with the sheets in the haystack every class vouches for itself and
 * the sweep is vacuously clean. That is the defect `n8n-removed.test.ts` paid
 * for — *"a catalogue left in its own search corpus makes every key vouch for
 * itself"* — and it is why `cssFiles` and `renderers` are disjoint.
 *
 * COMMENTS ARE STRIPPED. Four components quote a selector in a comment
 * explaining a specificity decision (`ReportView.tsx` names
 * `.vp-embed h3.vp-finding-route`, `SettingsPage.tsx` names
 * `.vp-settings-fold-title`), and a comment is not a render. Measured: with
 * comments kept, `vp-embed` is credited to two files that only discuss it.
 *
 * AND A CLASS IS MATCHED AS A WHOLE TOKEN. `source.includes('soc-shadow-bad')`
 * is true of a file that writes `soc-shadow-badge`, so a substring rule called
 * one of the eighteen dead classes live. The tokeniser takes maximal
 * `[A-Za-z][A-Za-z0-9_-]*` runs and compares them exactly.
 *
 * ============================================================================
 * COMPOSED CLASS NAMES, WHICH IS THE PART THAT IS ACTUALLY HARD
 *
 * `soc-check-${c.status}` renders `.soc-check-ok` and no literal says so. The
 * rule is conservative on purpose — it must never call a live class dead — so
 * a template prefix shields every class that starts with it AND whose
 * remaining suffix carries no hyphen. Measured against all thirty-four
 * composed sites in `src/`: every interpolated value is a single enum token
 * (`status`, `tone`, `effect`, `verdict`, `weight`, `role`, `severity`), so the
 * suffix rule is sound and the sheets are clean under it. Without the hyphen
 * condition `vp-${state.status}` would shield all 183 analysis classes, and
 * the three dead landing-page rules would have gone unreported.
 *
 * WHAT IT CANNOT SEE, stated rather than implied. A class written as two
 * fragments (`'soc-' + 'thing'`), and a class whose composed value really does
 * contain a hyphen: neither occurs today, and both would surface as a false
 * RED, which is the safe direction. And it reasons about CLASS NAMES only — an
 * element selector for an element nothing renders, a state that cannot occur
 * (`:focus-within` on a container holding nothing focusable), a `@supports`
 * block for a feature now universal are all invisible to it. Those need a
 * rendered tree, not a sweep.
 * ============================================================================
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = process.cwd();
const rel = (p: string) => relative(root, p).split('\\').join('/');

const walk = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
};

const everything = walk(join(root, 'src'));
const cssFiles = everything.filter((f) => f.endsWith('.css'));
const renderers = [
  ...everything.filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)),
  join(root, 'index.html'),
];

/** A comment naming a selector is not a render. */
const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^[ \t]*\/\/.*$/gm, ' ');

const STATIC_IMPORT = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+'([^']+)'|(?:^|\n)\s*import\s+'([^']+)'/g;
const DYNAMIC_IMPORT = /\bimport\(\s*'([^']+)'\s*\)/g;

const localPath = (from: string, spec: string): string | null =>
  spec.startsWith('.') ? resolve(dirname(from), spec) : null;

/**
 * What the browser must have before it can paint, DERIVED rather than listed:
 * the static-import closure of `main.tsx`, which is also how the bundler
 * decides what goes in the eager chunk. A list of file names is the exact-match
 * set that has already cost this project every ingestion endpoint.
 */
const eager = (() => {
  const modules = new Set<string>();
  const sheets = new Set<string>();
  const queue = [join(root, 'src', 'main.tsx')];
  while (queue.length) {
    const file = queue.pop()!;
    if (modules.has(file)) continue;
    modules.add(file);
    const text = code(readFileSync(file, 'utf8'));
    for (const m of text.matchAll(STATIC_IMPORT)) {
      const target = localPath(file, m[1] ?? m[2]);
      if (target === null) continue;
      if (target.endsWith('.css')) sheets.add(target);
      else if (/\.tsx?$/.test(target)) queue.push(target);
    }
  }
  // `@import` pulls a sheet onto the same render-blocking request.
  for (const sheet of [...sheets]) {
    for (const m of readFileSync(sheet, 'utf8').matchAll(/@import\s+'([^']+)'/g)) {
      const target = localPath(sheet, m[1]);
      if (target !== null) sheets.add(target);
    }
  }
  return { modules, sheets };
})();

const lazyEntryPoints = [...new Set([...eager.modules]
  .flatMap((f) => [...code(readFileSync(f, 'utf8')).matchAll(DYNAMIC_IMPORT)].map((m) => m[1])))]
  .sort();

interface Renderer { file: string; deferred: boolean; tokens: Set<string>; prefixes: Set<string> }

const rendererInfo: Renderer[] = renderers.map((file) => {
  const text = code(readFileSync(file, 'utf8'));
  return {
    file,
    deferred: !eager.modules.has(file),
    tokens: new Set(text.match(/[A-Za-z][A-Za-z0-9_-]*/g) ?? []),
    prefixes: new Set([...text.matchAll(/([A-Za-z][A-Za-z0-9_-]*-)\$\{/g)].map((m) => m[1])),
  };
});

const canRender = (r: Renderer, cls: string): boolean => {
  if (r.tokens.has(cls)) return true;
  for (const prefix of r.prefixes) {
    if (cls.startsWith(prefix) && !cls.slice(prefix.length).includes('-')) return true;
  }
  return false;
};

const renderedBy = (cls: string) => rendererInfo.filter((r) => canRender(r, cls));

/** Every comma-separated selector of a sheet, with the classes it names. */
function selectors(css: string): { sel: string; classes: string[] }[] {
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: { sel: string; classes: string[] }[] = [];
  let i = 0;
  while (i < flat.length) {
    const open = flat.indexOf('{', i);
    if (open < 0) break;
    let depth = 1;
    let k = open + 1;
    while (k < flat.length && depth > 0) {
      if (flat[k] === '{') depth += 1;
      else if (flat[k] === '}') depth -= 1;
      k += 1;
    }
    const head = flat.slice(i, open).trim();
    if (head.startsWith('@')) out.push(...selectors(flat.slice(open + 1, k - 1)));
    else if (head !== '') {
      for (const one of head.split(',')) {
        const sel = one.trim();
        if (sel === '') continue;
        const classes = [...new Set([...sel.matchAll(/\.(-?[A-Za-z_][A-Za-z0-9_-]*)/g)].map((m) => m[1]))];
        out.push({ sel, classes });
      }
    }
    i = k;
  }
  return out;
}

const classesOf = (css: string): Set<string> =>
  new Set(selectors(css).flatMap((s) => s.classes));

/**
 * The two findings, as two functions over one sheet.
 *
 * They are separate because their REMEDIES are: a class nothing can render is
 * deleted, a rule only a deferred chunk can reach is moved. Reporting one
 * finding under both names would send a reviewer looking for a move that is
 * really a deletion, so `wrongSheet` skips a selector that names an
 * unreachable class and leaves it to `unreachable`. A synthetic sheet below
 * claims that split, because on a clean sheet both answers are empty and the
 * filter is then indistinguishable from no filter.
 */
const unreachable = (css: string): string[] =>
  [...classesOf(css)].filter((cls) => renderedBy(cls).length === 0).sort();

const wrongSheet = (css: string): string[] =>
  selectors(css)
    .filter((s) => s.classes.length > 0)
    .filter((s) => s.classes.every((c) => renderedBy(c).length > 0))
    .filter((s) => !s.classes.some((c) => renderedBy(c).some((r) => !r.deferred)))
    .map((s) => s.sel);

describe('the sweep has something to sweep', () => {
  it('reads every sheet, and no sheet reads itself', () => {
    // A floor on the corpus: a walk that stops recursing, or a renderer list
    // that comes back empty, makes every claim below vacuously true.
    expect(cssFiles.map(rel).sort()).toEqual([
      'src/components/docs.css',
      'src/styles.css',
      'src/theme/themes.css',
      'src/vulnpipe/diagrams.css',
      'src/vulnpipe/styles.css',
    ]);
    expect(renderers.length).toBeGreaterThan(40);
    // THE VACUITY THAT MATTERS. With a sheet in its own haystack every class
    // it declares vouches for itself.
    expect(renderers.filter((f) => f.endsWith('.css'))).toEqual([]);
  });

  it('knows which modules the first paint waits for, and which it does not', () => {
    expect(eager.modules.size).toBeGreaterThan(25);
    expect(rendererInfo.filter((r) => r.deferred).length).toBeGreaterThan(15);
    // Derived from `App.tsx`, not listed here: the two tabs this product defers.
    expect(lazyEntryPoints).toEqual([
      './components/DocsPanel.tsx',
      './vulnpipe/VulnPipeSection.tsx',
    ]);
    expect([...eager.sheets].map(rel).sort()).toEqual(['src/styles.css', 'src/theme/themes.css']);
  });

  it('matches a class as a whole token and not as a substring', () => {
    // `soc-shadow-bad` is a substring of `soc-shadow-badge`, which IS rendered.
    // A `includes()` rule called that dead class live; this is the assertion
    // that keeps the tokeniser honest.
    const badge: Renderer = {
      file: 'synthetic', deferred: false,
      tokens: new Set(['soc-shadow-badge']), prefixes: new Set(),
    };
    expect(canRender(badge, 'soc-shadow-badge')).toBe(true);
    expect(canRender(badge, 'soc-shadow-bad')).toBe(false);
  });

  it('credits a composed class to its prefix, and only one segment of it', () => {
    const composed: Renderer = {
      file: 'synthetic', deferred: false, tokens: new Set(), prefixes: new Set(['vp-']),
    };
    // `vp-${state.status}` renders `vp-running`; it cannot render
    // `vp-finding-route`, and a rule that let it would shield a whole sheet.
    expect(canRender(composed, 'vp-running')).toBe(true);
    expect(canRender(composed, 'vp-finding-route')).toBe(false);
  });

  it('reports a dead rule and a misplaced one under one name each', () => {
    // `.soc-shadow-diff` is renderable by nothing; `.soc-doc-body` only by the
    // deferred Guide; `.soc-panel` by the eager tree. Each defect must appear
    // in exactly ONE list, or a reviewer is sent looking for a move that is
    // really a deletion. On the real sheets both lists are empty, so without
    // this the split is a line no mutation can fail on.
    //
    // The sample also carries the two shapes a careless reader of a stylesheet
    // misses, and each owns a mutation here. A COMMA'D selector: merged into
    // one, `.soc-panel, .soc-doc-lede` names an eager class and the misplaced
    // half disappears. And a rule inside an `@media` block: the two overrides
    // this change moved were in one, so a sweep that does not descend would
    // pass over exactly the shape it exists to find.
    const sample = `
      .soc-shadow-diff { border-left: 3px solid var(--red); }
      .soc-doc-body { padding: 16px; }
      .soc-panel, .soc-doc-lede { padding: 20px; }
      .soc-panel .vp-embed { padding-bottom: 0; }
      @media (max-width: 760px) {
        .soc-doc-num { font-size: 0.66rem; }
      }
    `;
    expect(unreachable(sample)).toEqual(['soc-shadow-diff']);
    expect(wrongSheet(sample)).toEqual(['.soc-doc-body', '.soc-doc-lede', '.soc-doc-num']);
  });

  it('does not take a comment for a render', () => {
    expect(code('/* .vp-embed h3 */ const a = 1;')).not.toContain('vp-embed');
    expect(code('// .soc-doc-title\nconst b = 2;')).not.toContain('soc-doc-title');
  });
});

describe('no stylesheet carries a rule nothing can render', () => {
  for (const sheet of cssFiles) {
    it(`${rel(sheet)} declares only classes something renders`, () => {
      expect(unreachable(readFileSync(sheet, 'utf8'))).toEqual([]);
    });
  }
});

describe('the sheet the first paint waits for carries nothing only a deferred tab can reach', () => {
  for (const sheet of [...eager.sheets]) {
    it(`${rel(sheet)} has no selector a deferred chunk alone can match`, () => {
      expect(wrongSheet(readFileSync(sheet, 'utf8'))).toEqual([]);
    });
  }
});

describe("the Guide's own rules travel with the Guide's chunk", () => {
  const docsCss = join(root, 'src', 'components', 'docs.css');

  it('is imported by DocsPanel.tsx and by no other module', () => {
    // The plausible regression is the kind one: putting it back beside
    // `styles.css` in `main.tsx` reads as tidiness and undoes the whole saving
    // in one line. Any specifier that RESOLVES to the file, because the next
    // import would be written `'./docs.css'` from the same directory —
    // `guide-boundary.test.ts` paid for that exact miss.
    const importers = renderers
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => {
        const text = code(readFileSync(f, 'utf8'));
        return [...text.matchAll(STATIC_IMPORT)].some((m) => localPath(f, m[1] ?? m[2]) === docsCss);
      })
      .map(rel);
    expect(importers).toEqual(['src/components/DocsPanel.tsx']);
  });

  it('holds the Guide rules and the eager sheet holds none of them', () => {
    const guide = classesOf(readFileSync(docsCss, 'utf8'));
    expect(guide.has('soc-doc')).toBe(true);
    expect(guide.has('soc-doc-title')).toBe(true);
    expect(guide.has('soc-hit')).toBe(true);
    const eagerSheet = classesOf(readFileSync(join(root, 'src', 'styles.css'), 'utf8'));
    expect([...eagerSheet].filter((c) => c.startsWith('soc-doc') || c === 'soc-hit')).toEqual([]);
  });

  it('keeps its narrow-viewport overrides after the rules they override', () => {
    // A sheet with a media query in the middle has no "end": an override that
    // lands before the rule it modifies is a rule that silently does nothing.
    // That trap is in `CLAUDE.md`, and splitting a sheet is exactly when it
    // bites.
    const text = readFileSync(docsCss, 'utf8');
    expect(text.indexOf('@media')).toBeGreaterThan(text.indexOf('.soc-doc summary {'));
    expect(text.indexOf('@media')).toBeGreaterThan(text.indexOf('.soc-doc-body {'));
  });
});
