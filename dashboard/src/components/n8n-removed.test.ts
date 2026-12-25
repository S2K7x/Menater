/**
 * No screen names a product this console no longer runs.
 *
 * ============================================================================
 * WHY THIS IS A TEST AND NOT A NOTE IN THE CHANGELOG
 *
 * n8n was removed when the built-in engine landed, and the code followed. The
 * WORDS did not, in four places that all read as working software:
 *
 *   · the Health tab titled its engine card `n8n` — a hardcoded literal, the
 *     only user-facing string on that screen outside the catalogue, so the
 *     typed catalogue could not refuse it: it was never asked anything;
 *   · Settings announced "needs an n8n restart" over pipeline variables the
 *     engine re-reads on every run, and offered a docker-compose snippet the
 *     server had stopped sending — a change that HAD applied, reported as one
 *     that had not;
 *   · the Guide documented a third ingestion mode, "Observation", that relays
 *     to n8n. There are two;
 *   · the Tracking tab rendered "open in n8n" links whose href was always the
 *     empty string, under an external-link icon.
 *
 * None of it broke anything, which is exactly why it survived. A stale name is
 * cheapest to carry and most expensive to believe: it sends someone looking for
 * a container that is not in the compose file, and the screens concerned are
 * the ones whose whole job is to say what is true right now.
 *
 * Two claims, failing for different reasons: the Health title comes from the
 * catalogue (so it cannot drift back into a literal), and NO string the
 * catalogue hands to a screen names n8n at all.
 *
 * ============================================================================
 * AND THE HALF THIS FILE DID NOT COVER
 *
 * That sweep walked ONE of the two catalogues. `server/i18n.ts` writes the
 * diagnostic, the chain notes and every route answer, and it kept the
 * VOCABULARY of the thing that left even though it never kept the name:
 *
 *   · `api.webhookUnreachable` told an operator to "check that 01-Ingestion is
 *     published and the instance answers" — a publish step that does not
 *     exist, on the screen whose whole job is to name what is wrong;
 *   · `api.approvalUnreachable` / `api.approvalRefused` described relaying a
 *     decision to another product over HTTP. The engine runs in this process;
 *   · `api.urlMissing` / `api.keyMissing` / `api.keyRefused` / `api.connected`
 *     / `api.answered` / `health.noApiKey` asked for an instance address and an
 *     API key nothing dials any more;
 *   · `health.findingNothingPublished` is a finding that can never fire.
 *
 * None of them contains the string "n8n", which is why the test above passed
 * over them, and NOTHING referenced them — a typed catalogue refuses a key
 * added on one side only, it cannot refuse a string that never asked it
 * anything. Ten of them were in the server catalogue and four more in the
 * console one. So the two rules below are: no publish vocabulary in either
 * catalogue, and no message either catalogue declares that no code mentions.
 * ============================================================================
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { consoleDictionary } from '../i18n/console.ts';
import { dictionary } from '../i18n/dictionary.ts';
import { guideCatalogue } from '../i18n/guide.ts';
import { messages } from '../../server/i18n.ts';
import { explainTerm, severityLabel, translateStep } from '../vulnpipe/lib/step_translations.ts';

const healthSource = readFileSync(
  join(process.cwd(), 'src/components/HealthPanel.tsx'), 'utf8');

/** Strip comments: the project's history is allowed to say the name. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** Every string the catalogue can put on a screen, functions included. */
function strings(node: unknown, path = ''): Array<[string, string]> {
  if (typeof node === 'string') return [[path, node]];
  if (typeof node === 'function') {
    // Call it with arguments that render: a label built from a count still
    // has to be checked, and several take numbers.
    try {
      const out = (node as (...a: unknown[]) => unknown)(1, 2, 3);
      return typeof out === 'string' ? [[path + '()', out]] : [];
    } catch {
      return [];
    }
  }
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  }
  return [];
}

describe('n8n is gone from the interface, not only from the code', () => {
  it('takes the Health engine card title from the catalogue', () => {
    expect(healthSource).toContain('{h.engineTitle}');
  });

  it('renders no hardcoded n8n label on the Health tab', () => {
    expect(code(healthSource)).not.toMatch(/\bn8n\b/i);
  });

  it('names the built-in engine', () => {
    expect(consoleDictionary('en').health.engineTitle).toBe('Built-in engine');
  });

  it('has no user-facing string naming n8n, in any of the four catalogues', () => {
    const offenders = everyCatalogue()
      .filter(([, value]) => /\bn8n\b/i.test(value))
      .map(([path, value]) => `${path}: ${value.slice(0, 80)}`);
    expect(offenders).toEqual([]);
  });
});

/**
 * Every leaf KEY of a catalogue, whatever the leaf turned out to be.
 *
 * `strings()` above answers "what could appear on a screen"; this answers
 * "what does this catalogue declare", which is the question a dead entry hides
 * from. A function leaf has to count: `webhookUnreachable` was one.
 */
function leafKeys(node: unknown, path = ''): string[] {
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([k, v]) => leafKeys(v, path ? `${path}.${k}` : k));
  }
  return path ? [path] : [];
}

/**
 * Every line of PRODUCT code that could name a message.
 *
 * Read as ONE string and searched for the bare key name, so a key reached by
 * destructuring (`const { approvalSent } = m.api`) counts as used. That makes
 * the check one-directional ON PURPOSE: a key whose name collides with an
 * ordinary word is reported as used even if it is not, and nothing is ever
 * flagged that is actually referenced. It under-reports; it does not lie.
 *
 * TESTS AND COMMENTS ARE EXCLUDED, and that is not tidiness. The first draft
 * of this file listed the dead keys in its own header to explain them —
 * and the rule below went green on prose describing the defect it exists to
 * catch. A string only a test asserts on, or only a comment mourns, is a
 * string no operator will ever read.
 *
 * EVERY CATALOGUE IS EXCLUDED for the same reason one notch in: a catalogue
 * declares its own keys, so leaving its file in here makes every key vouch for
 * itself. The second draft did exactly that, and the console-catalogue rule
 * below passed on a catalogue that still held four dead entries.
 *
 * THERE ARE FOUR OF THEM. `i18n/guide.ts` holds the seventeen sections — the
 * largest body of prose this product ships to a browser — and it was moved out
 * of `i18n/console.ts` to take it off the first paint. A sweep that walks the
 * catalogues by NAME stops covering whatever moves out of one, silently and on
 * the day of the move: that is the defect the block above this one was written
 * for, so the third name was added rather than discovered later.
 *
 * AND THE FOURTH WAS MISSING FOR THE WHOLE LIFE OF THAT PARAGRAPH.
 * `i18n/dictionary.ts` is the code-analysis vocabulary — 536 leaf keys, 31,675
 * bytes of the eager chunk, the third-largest module in it behind `react-dom`
 * and `console.ts`. It was in no rule here, and because it was not in this
 * array it was in the CORPUS, which is strictly worse than being absent: a
 * catalogue in the corpus vouches for key names, and `settings.console
 * .languageHelp` of the console catalogue was reported by nothing for exactly
 * that reason — `languageHelp` is also a key of the analysis catalogue, and
 * one catalogue was testifying for another. That is the sentence two
 * paragraphs up, come true on the one catalogue it did not name.
 */
const CATALOGUES = [
  join('server', 'i18n.ts'),
  join('src', 'i18n', 'console.ts'),
  join('src', 'i18n', 'guide.ts'),
  join('src', 'i18n', 'dictionary.ts'),
];

/**
 * The four catalogues, each under the prefix its paths are reported with.
 *
 * `guide.` is a PREFIX and not a frozen path on purpose: see the carve-out
 * below, which used to spell `docs.` and now names a whole catalogue.
 */
const everyCatalogue = (): Array<[string, string]> => [
  ...strings(consoleDictionary('en')),
  ...strings(guideCatalogue('en')).map(([path, value]): [string, string] => [`guide.${path}`, value]),
  ...strings(messages('en')).map(([path, value]): [string, string] => [`server.${path}`, value]),
  ...strings(dictionary('en')).map(([path, value]): [string, string] => [`analysis.${path}`, value]),
];

const sourceFiles = (() => {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)
        && !CATALOGUES.some((c) => full.endsWith(c))) files.push(full);
    }
  };
  walk(join(process.cwd(), 'server'));
  walk(join(process.cwd(), 'src'));
  return files;
})();

const sourceText = code(sourceFiles.map((f) => readFileSync(f, 'utf8')).join('\n'));

/**
 * "Publication" is in there too: the Health fold was titled with it, and a
 * word this product does not have should not survive because it was spelt as
 * a noun.
 */
const PUBLISH_VOCABULARY = /publish|publicat/i;

/**
 * The one entry where the verb is about somebody else.
 *
 * `analysis.glossary.OWASP` reads *« An organisation that publishes the
 * reference list … »*, which is a fact about OWASP and not a claim that
 * anything in this product has a publish step. Carved out by its exact key,
 * which is stable — unlike an array index — and asserted in the other
 * direction below, so a glossary that stopped saying it would make the
 * carve-out fail rather than quietly widen the rule.
 */
const PUBLISHING_ORGANISATION = 'analysis.glossary.OWASP';

describe('no screen describes a publish step this product does not have', () => {
  it('has no user-facing string, in any catalogue, claiming a workflow is published', () => {
    const offenders = everyCatalogue()
      // The Guide is the one place the word belongs, because it is where the
      // product explains what it no longer has. Carved out by PREFIX rather
      // than by a frozen path: `sections.7.points.1` moves the day a section
      // is inserted above it, and a test that has to be renumbered is a test
      // somebody eventually renumbers wrongly. Since the Guide became a
      // catalogue of its own the prefix IS that catalogue, which is narrower
      // than the old `docs.` — nothing else can now fall inside it.
      .filter(([path]) => !path.startsWith('guide.'))
      .filter(([path]) => path !== PUBLISHING_ORGANISATION)
      .filter(([, value]) => PUBLISH_VOCABULARY.test(value))
      .map(([path, value]) => `${path}: ${value.slice(0, 80)}`);
    expect(offenders).toEqual([]);
  });

  it('keeps the Guide entry that explains the absence, so the carve-out cannot go stale', () => {
    // Without this, deleting the explanation would silently widen the rule
    // above into "the Guide may say anything".
    const explains = strings(guideCatalogue('en'))
      .filter(([, value]) => /no publish step/i.test(value));
    expect(explains.length).toBeGreaterThan(0);
  });

  it('keeps the glossary entry its carve-out names, and keeps it about OWASP', () => {
    const entry = everyCatalogue().find(([path]) => path === PUBLISHING_ORGANISATION);
    expect(entry).toBeDefined();
    expect(PUBLISH_VOCABULARY.test(entry![1])).toBe(true);
  });
});

/**
 * The sections reached by KEY rather than by name, and therefore exempt.
 *
 * ============================================================================
 * WHY AN EXEMPTION EXISTS AT ALL, AND WHY IT IS A SECTION AND NOT A KEY
 *
 * The rule below asks whether a key's NAME appears in product code. Three
 * sections of the analysis catalogue are never named there, because they are
 * indexed with a value computed at runtime:
 *
 *   · `steps[step]`       — `translateStep`, over `STEP_ORDER`
 *   · `severity[severity]` — `severityLabel`, over a finding's own severity
 *   · `glossary[term]`     — `explainTerm`, over a vulnerability name or an
 *                            OWASP category read off a finding
 *
 * Every key in all three is live and none of them is mentioned by name.
 * Delete a key the rule reports inside one of them and a screen loses a
 * sentence, which is the opposite of what this file is for.
 *
 * MEASURED before the list was written (the whole point of `NIGHTLY.md`'s
 * « do not widen an exemption list without measuring »): the analysis
 * catalogue is read through a computed key in exactly those three places, and
 * `src/vulnpipe/lib/step_translations.ts` is the only module that indexes it
 * at all.
 *
 * AND THE LIST HOLDS TWO OF THE THREE, which is the part worth reading.
 * `severity` needs no row today: its five member names are `critical`,
 * `high`, `medium`, `low` and `info`, and every one of them appears in product
 * code for unrelated reasons, so the rule has nothing to say about it —
 * measured, not assumed. An exemption covering nothing is how an exemption
 * becomes a hole, so it stays out until the day the rule reports it, and the
 * last claim below is what forces that choice rather than letting a row be
 * inherited. The same accident is why `glossary.OWASP` is not reported while
 * its six siblings are: the acronym appears in a component.
 *
 * ASSERTED IN THE OTHER DIRECTION, through the real readers: if a section
 * stops being reached by key, the claim goes red and the exemption has to be
 * re-argued.
 * ============================================================================
 */
const REACHED_BY_KEY = ['steps', 'glossary'];

describe('no catalogue carries a message nothing asks for', () => {
  /**
   * A key nothing mentions is a string that cannot reach a screen — and the
   * twelve this caught were all describing a product that left. The typed
   * catalogue cannot see them: it refuses a key added on ONE side, and both
   * sides of a dead key agree with each other perfectly.
   *
   * EVERY NAMED SEGMENT HAS TO BE MENTIONED, not only the last one, and that
   * is what the first version of this rule got wrong. `landing.faq.0.a` ends
   * in `a`; `landing.costPoints.2.title` ends in `title`. Both read as used
   * for ever, because the corpus is one concatenated string and those two
   * letters are in it a thousand times — while `faq` and `costPoints`, the
   * names a component would actually have to write to reach them, are in it
   * nowhere. Measured: the last-segment form reports 48 keys of the analysis
   * catalogue, the every-segment form 83, and the 35 it adds are 21 keys of
   * dead landing-page prose (`costPoints`, `coverageColumns`, `faq`) plus the
   * 14 of `steps` the exemption above covers. On the other three catalogues
   * the two forms answer identically, so this is strictly a sharpening.
   */
  const orphans = (catalogue: unknown, exempt: string[] = []): string[] =>
    leafKeys(catalogue)
      .filter((path) => !exempt.includes(path.split('.')[0] as string))
      .filter((path) =>
        path.split('.').some((key) =>
          // Array indices are positions, not names: `docs.sections.3` is
          // reached by iterating, and no source file will ever contain the
          // digit as a key.
          !/^\d+$/.test(key) && !sourceText.includes(key)));

  it('examined the whole corpus and every catalogue', () => {
    // A sweep that finds nothing must not pass for the wrong reason: a corpus
    // that failed to load, or a catalogue that came back empty, would make
    // every claim below green over nothing at all.
    expect(sourceText.length).toBeGreaterThan(400_000);
    expect(leafKeys(messages('en')).length).toBeGreaterThan(100);
    expect(leafKeys(consoleDictionary('en')).length).toBeGreaterThan(800);
    expect(leafKeys(guideCatalogue('en')).length).toBeGreaterThan(250);
    expect(leafKeys(dictionary('en')).length).toBeGreaterThan(400);
  });

  it('mentions every key the server catalogue declares', () => {
    expect(orphans(messages('en'))).toEqual([]);
  });

  it('mentions every key the console catalogue declares', () => {
    expect(orphans(consoleDictionary('en'))).toEqual([]);
  });

  it('mentions every key the Guide catalogue declares', () => {
    expect(orphans(guideCatalogue('en'))).toEqual([]);
  });

  it('mentions every key the analysis catalogue declares', () => {
    expect(orphans(dictionary('en'), REACHED_BY_KEY)).toEqual([]);
  });

  it('reaches the computed sections by key, through their real readers', () => {
    // `steps`: the two members no component names — the sweep reports them
    // without the exemption, and `STEP_ORDER` is what renders them.
    expect(translateStep('context_server', 'running', 'en'))
      .toBe(dictionary('en').steps.context_server.running);
    expect(translateStep('aggregation', 'done', 'en'))
      .toBe(dictionary('en').steps.aggregation.done);
    // `glossary`: indexed by a vulnerability name and by an OWASP category.
    expect(explainTerm('IDOR', 'en')).toBe(dictionary('en').glossary.IDOR);
    // `severity`: indexed by a finding's own level. Carries no exemption row;
    // the claim is here so the third computed reader is written down too.
    expect(severityLabel('critical', 'en').label).toBe(dictionary('en').severity.critical!.label);
  });

  it('exempts no section the rule would have nothing to say about', () => {
    // A row that covers nothing is how an exemption becomes a hole: if a
    // section stops carrying a key reached only by computation, the row has to
    // be removed rather than left standing over live, named keys. This is also
    // what keeps `severity` OUT of the list while its names keep colliding.
    const unnecessary = REACHED_BY_KEY.filter(
      (section) => orphans(dictionary('en'), REACHED_BY_KEY.filter((s) => s !== section)).length === 0);
    expect(unnecessary).toEqual([]);
  });
});

/**
 * ============================================================================
 * AND THE MEMBER THE SUBSTRING RULE CANNOT SEE: ONE SECTION VOUCHING FOR
 * ANOTHER, INSIDE ONE CATALOGUE
 *
 * The rule above asks whether a key's NAME appears anywhere in the corpus,
 * which is one concatenated string. That is deliberately one-directional — it
 * under-reports rather than flagging a live key — and the price is written in
 * this file's own header. What was never written down is WHERE the price falls
 * hardest: on a section's DIRECT members, whose names are the shortest and
 * most ordinary words a catalogue holds.
 *
 * `analysis.landing` is the measured case. It declares fifteen members and two
 * components read six of them; the other nine — `kicker`, `title`, `lede`,
 * `stats`, `problems`, `costTitle`, `coverage`, `statusLive`, `rules` — are
 * prose from a landing page that went away with the merge, and every one of
 * them reads as used for ever because those nine are words. `console.common`
 * is the same defect one notch worse: `cancel`, `close`, `show` and `hide` are
 * vouched for by `rules.cancel`, `intel.show` and `intel.hide` — keys of
 * OTHER SECTIONS OF THE SAME CATALOGUE. No amount of naming the catalogues
 * correctly can reach that, because the corpus is not where the collision is.
 *
 * SO THIS RULE ASKS A DIFFERENT QUESTION: not *is this name written anywhere*,
 * but *is this member REACHED*. It reads the source as a syntax tree rather
 * than as text, and follows the one hop that defeats a substring match — the
 * alias. `DocsPanel` writes `const l = t.landing` and then `l.diagram`, so the
 * member a component actually names is `diagram` on an identifier called `l`,
 * and the word `landing` appears nowhere near it.
 *
 * WHY THIS IS NOT THE THING 2026-09-13 RULED OUT. That night wrote *« do not
 * try to make the dead-key rule exact by parsing `am.x` / `t.x` accessors:
 * destructuring defeats it, and a rule that flags a live string is a rule
 * somebody deletes »*. Both halves of that are answered rather than ignored.
 * Destructuring defeats a REGEX; a syntax tree reads `const { zones } =
 * t.landing` as a read of `zones`, and this reader does. And the second half
 * is the design constraint: a reader that cannot account for a read must
 * REFUSE TO JUDGE the section rather than call the member dead. Every anchor
 * it finds is classified, and anything it does not model — the section indexed
 * by a computed value, spread, passed whole, bound to an array pattern — goes
 * into `unaccounted`, and one entry there takes the whole section out of the
 * sweep. A failure of the instrument is not allowed to look like a dead key,
 * which is this project's first trap family turned on the test itself.
 *
 * It is CONSERVATIVE in the other direction too, and that is what makes it
 * safe rather than clever: it keys on the member name alone, so an unrelated
 * `node.header` somewhere in the engine counts as a read of the catalogue's
 * `header` section — or, more often, lands in `unaccounted` and withdraws the
 * section. Measured: of the 50 object sections the four catalogues declare, it
 * accounts for every read of **15** and withdraws from 35. It is the subtraction
 * on those 15 that is a claim; the 35 keep exactly the cover the substring rule
 * above already gives them, which is why this rule is ADDED to that one and
 * does not replace it.
 *
 * FOUR OF ITS BRANCHES ARE MASKED TODAY, AND THE MUTATION PASS IS WHAT SAYS SO
 * — written down so the next night does not read them as dead code and delete
 * them. Breaking any one of these leaves the suite GREEN: the indexed-access
 * TYPE form (`Dictionary['landing']['diagram']` in `Diagrams.tsx` IS read that
 * way, but the same three members are also read off the alias, so the path is
 * doubly covered); the string-literal element access (`t['landing']`, which
 * nothing writes today); the destructure branch (five object destructures of a
 * property access exist in this corpus, and none of them lands on a section
 * this rule judges); and the withdrawal when an alias travels whole. The first
 * two guard against reporting a LIVE member, which is the failure 2026-09-13
 * named as fatal to a rule like this; the last two guard against judging a
 * section whose reads are elsewhere. Each is cheap and each fails SAFE, so all
 * four stay — and `tsc --noEmit` is the backstop under them: the interface and
 * the object are edited together, so a member deleted while something still
 * names it cannot reach a commit.
 *
 * A section NOTHING names at all is not judged here (`?? 1` below withdraws
 * it); it is the substring rule above that reports it, because the section's
 * own name is a path segment of every leaf under it.
 * ============================================================================
 */

/** What one section's members are reached by, across the whole corpus. */
interface SectionReads {
  /** Member names reached by a literal: `l.diagram`, `t['landing'].zones`. */
  read: Set<string>;
  /** Reads this reader does not model. One entry withdraws the section. */
  unaccounted: string[];
}

/**
 * Every read of every section name, from the syntax tree of the same corpus.
 *
 * ONE pass per file for all sections at once: a pass per section would be 50
 * walks of 140 files, and the whole point of reading the tree instead of the
 * text is that it is affordable exactly once.
 *
 * The parse is SYNTACTIC — `createSourceFile`, no program and no type checker.
 * A checker would answer "is this expression the catalogue's `landing`" exactly
 * instead of by name, and it costs a full type-check of the project inside a
 * unit test. The name-keyed form is weaker in the safe direction only: a
 * collision adds a read or an `unaccounted` entry, never removes one.
 */
/**
 * The corpus, parsed ONCE.
 *
 * Two rules below read the same 140 files as syntax trees, and the parse is
 * what they cost: measured on this machine, the second parse was **370 ms** of
 * this file's import, with `tests` unchanged. `createSourceFile` is pure — it
 * takes text and hands back a tree, with no program and no checker — so one
 * array serves both, and a third reader costs nothing to add.
 */
const parsedSources: ReadonlyArray<{ file: string; sf: ts.SourceFile }> = sourceFiles.map((file) => ({
  file,
  sf: ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ESNext, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS),
}));

const sectionReads = (() => {
  const reads = new Map<string, SectionReads>();
  const of = (name: string): SectionReads => {
    let s = reads.get(name);
    if (!s) { s = { read: new Set<string>(), unaccounted: [] }; reads.set(name, s); }
    return s;
  };

  for (const { file, sf } of parsedSources) {
    const at = (n: ts.Node): string =>
      `${relative(process.cwd(), file)}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;

    /**
     * The name a node reaches by a LITERAL, or null if it is computed.
     *
     * Three spellings reach a member by name and all three occur here:
     * `x.landing`, `x['landing']` and — in `Diagrams.tsx` — the type query
     * `Dictionary['landing']['diagram']`, which is a type node and not an
     * expression. Missing the type form would have made three live members of
     * `landing` read as dead.
     */
    const named = (n: ts.Node): string | null => {
      if (ts.isPropertyAccessExpression(n)) return n.name.text;
      if (ts.isElementAccessExpression(n) && n.argumentExpression
        && ts.isStringLiteral(n.argumentExpression)) return n.argumentExpression.text;
      if (ts.isIndexedAccessTypeNode(n) && ts.isLiteralTypeNode(n.indexType)
        && ts.isStringLiteral(n.indexType.literal)) return n.indexType.literal.text;
      return null;
    };
    /** Is `node` the OBJECT that `parent` reaches into, rather than its key? */
    const reachesInto = (parent: ts.Node, node: ts.Node): boolean =>
      (ts.isPropertyAccessExpression(parent) && parent.expression === node)
      || (ts.isElementAccessExpression(parent) && parent.expression === node)
      || (ts.isIndexedAccessTypeNode(parent) && parent.objectType === node);

    const aliasOf = new Map<string, string>();
    const anchors: Array<[string, ts.Node]> = [];
    const collect = (n: ts.Node): void => {
      const name = named(n);
      if (name !== null) anchors.push([name, n]);
      ts.forEachChild(n, collect);
    };
    collect(sf);

    for (const [name, anchor] of anchors) {
      const s = of(name);
      const parent = anchor.parent;
      if (!parent) { s.unaccounted.push(`${at(anchor)} reached outside any expression`); continue; }
      if (reachesInto(parent, anchor)) {
        const member = named(parent);
        if (member !== null) s.read.add(member);
        else s.unaccounted.push(`${at(anchor)} indexed by a computed value`);
        continue;
      }
      if (ts.isVariableDeclaration(parent) && parent.initializer === anchor) {
        if (ts.isIdentifier(parent.name)) { aliasOf.set(parent.name.text, name); continue; }
        if (ts.isObjectBindingPattern(parent.name)) {
          // `const { zones } = t.landing` — the half a regex cannot read.
          for (const element of parent.name.elements) {
            if (element.dotDotDotToken) { s.unaccounted.push(`${at(element)} rest in a destructure`); continue; }
            const key = element.propertyName ?? element.name;
            if (ts.isIdentifier(key) || ts.isStringLiteral(key)) s.read.add(key.text);
            else s.unaccounted.push(`${at(element)} computed key in a destructure`);
          }
          continue;
        }
        s.unaccounted.push(`${at(anchor)} bound to ${ts.SyntaxKind[parent.name.kind]}`);
        continue;
      }
      // Passed to a component, spread, returned, compared: the members read
      // downstream are not visible from here, so the section withdraws.
      s.unaccounted.push(`${at(anchor)} ${ts.SyntaxKind[parent.kind]}`);
    }

    if (aliasOf.size > 0) {
      const followAliases = (n: ts.Node): void => {
        if (ts.isIdentifier(n) && aliasOf.has(n.text)) {
          const s = of(aliasOf.get(n.text) as string);
          const parent = n.parent;
          if (parent && reachesInto(parent, n)) {
            const member = named(parent);
            if (member !== null) s.read.add(member);
            else s.unaccounted.push(`${at(n)} the alias is indexed by a computed value`);
          } else if (parent && ts.isVariableDeclaration(parent) && parent.name === n) {
            // The binding itself, already counted where it was bound.
          } else if (parent) {
            s.unaccounted.push(`${at(n)} the alias travels whole (${ts.SyntaxKind[parent.kind]})`);
          }
        }
        ts.forEachChild(n, followAliases);
      };
      followAliases(sf);
    }
  }
  return reads;
})();

/** The sections this reader accounts for every read of, and may judge. */
const judgeable = (catalogue: unknown): Array<[string, string[]]> =>
  Object.entries(catalogue as Record<string, unknown>)
    .filter(([, value]) => !!value && typeof value === 'object' && !Array.isArray(value))
    .filter(([name]) => (sectionReads.get(name)?.unaccounted.length ?? 1) === 0)
    .map(([name, value]): [string, string[]] =>
      [name, Object.keys(value as object).filter((k) => !/^\d+$/.test(k))]);

/** Members a judgeable section declares and nothing reaches. */
const unreached = (catalogue: unknown, prefix: string): string[] =>
  judgeable(catalogue).flatMap(([name, declared]) => {
    const read = sectionReads.get(name)?.read ?? new Set<string>();
    return declared.filter((m) => !read.has(m)).map((m) => `${prefix}${name}.${m}`);
  });

const EVERY_CATALOGUE: Array<[string, unknown]> = [
  ['', consoleDictionary('en')],
  ['guide.', guideCatalogue('en')],
  ['server.', messages('en')],
  ['analysis.', dictionary('en')],
];

describe('no catalogue section carries a member nothing reaches', () => {
  it('read the corpus as a syntax tree, and judges a real share of it', () => {
    // A sweep that finds nothing must not pass for the wrong reason. Two ways
    // this one could: no file parsed, or every section withdrawn.
    expect(sourceFiles.length).toBeGreaterThan(100);
    const judged = EVERY_CATALOGUE.flatMap(([, catalogue]) => judgeable(catalogue));
    expect(judged.length).toBeGreaterThanOrEqual(12);
    expect(judged.flatMap(([, declared]) => declared).length).toBeGreaterThan(80);
  });

  it('follows an alias, which is the hop a substring match cannot', () => {
    // `DocsPanel` writes `const l = t.landing` and then reads six members off
    // `l`. Without the alias hop every one of them reads as unreached, and
    // this rule would report six live members of a rendered figure.
    const read = sectionReads.get('landing')?.read ?? new Set<string>();
    expect([...read].sort()).toEqual(
      ['costLede', 'diagram', 'flowCaption', 'funnel', 'zones', 'zonesLede']);
  });

  it('withdraws from a section whose reads it cannot account for', () => {
    // The guard that makes the rule safe: `status` is handed around whole, so
    // the reader says so instead of calling its members dead. An exemption
    // that covered nothing would be a hole, so this asserts it covers
    // something real, by name.
    expect(sectionReads.get('status')?.unaccounted.length ?? 0).toBeGreaterThan(0);
    expect(judgeable(dictionary('en')).map(([name]) => name)).not.toContain('status');
  });

  it('reaches every member of every section it judges', () => {
    const offenders = EVERY_CATALOGUE.flatMap(([prefix, catalogue]) => unreached(catalogue, prefix));
    expect(offenders).toEqual([]);
  });
});

/**
 * ============================================================================
 * AND THE MEMBER UNDER A MEMBER THAT IS READ: A SLICE THAT TRAVELS INTO A
 * COMPONENT, AND THE TYPE ANNOTATION THAT SAYS WHICH SLICE IT IS
 *
 * The rule above judges a section's DIRECT members, and withdraws the moment a
 * value travels somewhere it cannot follow. `analysis.landing` is exactly that
 * case one level down: `DocsPanel` writes `<ArchitectureDiagram labels={
 * l.diagram} />` and `<ConfidenceZones zones={l.zones} />`, so `diagram` and
 * `zones` are READ — the section is clean — while the members UNDER them are
 * judged by nothing at all. `diagram.free` and `zones[].body` are prose from
 * the landing page that went away with the merge, and they survive both rules:
 * the substring rule because `free` and `body` are ordinary words, the section
 * rule because it stops at the member that travels.
 *
 * ============================================================================
 * THE LINK A TYPE CHECKER WOULD COMPUTE IS ALREADY SPELT IN THE SOURCE
 *
 * `D26` refuses a `ts.Program` and a type checker: it would answer *is this
 * expression the catalogue's `landing`* exactly, and it costs a full type-check
 * of the project inside a unit test. That refusal is what made this hole look
 * like it needed one — 2026-12-25 recorded it as needing *« a TYPE-AWARE
 * reader »*.
 *
 * It does not. A component that receives a slice of a catalogue ANNOTATES the
 * prop with the catalogue's own indexed-access type:
 *
 *     type DiagramLabels = Dictionary['landing']['diagram'];
 *     function ArchitectureDiagram({ labels }: { labels: DiagramLabels }) { … }
 *     function ConfidenceZones({ zones }: { zones: Dictionary['landing']['zones'] }) { … }
 *
 * The path is written out, in the file that does the reading, in a node
 * `createSourceFile` already hands over. So the reader stays SYNTACTIC and
 * name-keyed, exactly as `D26` requires, and gains one fact it did not have:
 * which catalogue path a parameter holds.
 *
 * ============================================================================
 * WHY THE BINDING ALONE WOULD NOT BE SAFE, AND WHAT THE CENSUS IS FOR
 *
 * Reading the members off `labels` and `zones` answers *what does this
 * component render*. It does NOT answer *what does anything else render*, and
 * something else does: `vulnpipe/components/SettingsPage.tsx` writes
 * `t.landing.zones[0]!.title`, three times, nowhere near the annotation. A
 * reader that judged a path from its typed binding alone would have called
 * `title` dead and deleted a label off the Settings screen.
 *
 * So every path is judged twice over. The BINDING says which members the
 * annotated parameter reaches; the CENSUS requires that every site in the whole
 * corpus naming that path's last segment is one of exactly three shapes:
 *
 *   · the annotation itself (a type alias, a parameter, a property signature);
 *   · a JSX attribute whose component declares THAT prop with THAT path —
 *     resolved by component name and attribute name, so a prop that merely
 *     shares a name does not account for the travel;
 *   · a numeric element access into an array path, whose member access is then
 *     a read of the element.
 *
 * Anything else is `unaccounted`, and one entry withdraws the path — the same
 * structural safety as the section rule, one level down. The census is
 * name-keyed like everything else here: an unrelated `node.zones` in the engine
 * would have to be classified or the path withdraws, which is the safe
 * direction in both cases.
 *
 * ============================================================================
 * MEASURED, BEFORE A LINE WAS DELETED
 *
 * The four catalogue interfaces are reached by an indexed-access type in
 * exactly five places: three in `Diagrams.tsx`, which are the three paths this
 * rule judges, and twice as `keyof ConsoleDictionary['glossary']` in
 * `Guidance.tsx` — a read of the KEYS, which withdraws `glossary` and is
 * asserted below so the withdrawal is known to cover something real.
 * `landing.funnel` is judged through its element and reaches all three of its
 * members, which is the control: this rule reports two of the three paths it
 * sees and not the third.
 *
 * ============================================================================
 * ONE BRANCH IS MASKED TODAY, AND ONE IS A PAIR — written down so the next
 * night does not read either as dead code
 *
 * Matching a prop to ITS COMPONENT rather than to any prop of that name is
 * masked: no two components in this corpus declare a prop of the same name with
 * different paths, so matching by name alone answers identically. It stays
 * because it is the branch that would otherwise account for travel into the
 * WRONG component — the one direction that could report a live member — and
 * matching the component costs one map key.
 *
 * Travelling the withdrawal DOWN to a path's element is green on its own and
 * red in a pair: nothing is unaccounted on an ancestor today, so deleting the
 * ancestor loop changes no answer, while deleting the numeric-index hop with
 * the loop in place withdraws `landing.zones[]` and goes red. That pairing is
 * the whole reason the loop exists — the mutation pass is what found it. The
 * first draft of this rule had no loop, and dropping the numeric-index hop left
 * the suite GREEN while `title` became reachable by nothing: an unaccounted
 * site on the ARRAY sat in a record only the array's own judgement consulted,
 * and the array is never judged, because its element is.
 * ============================================================================
 */

/** A catalogue path: the interface it starts at, then the keys. */
interface CataloguePath { root: string; keys: string[] }

const pathKey = (p: CataloguePath): string => `${p.root}:${p.keys.join('.')}`;

/** The four catalogue interfaces, each under the name its paths are reported with. */
const CATALOGUE_BY_INTERFACE: Record<string, [string, unknown]> = {
  Dictionary: ['analysis.', dictionary('en')],
  ConsoleDictionary: ['', consoleDictionary('en')],
  GuideDictionary: ['guide.', guideCatalogue('en')],
  ServerMessages: ['server.', messages('en')],
};

/** Array methods that hand each element to a function. */
const ITERATORS = new Set(['map', 'forEach', 'filter', 'flatMap', 'some', 'every', 'find']);

/** The element of an array path, written as a segment so a report reads `zones[].body`. */
const ELEMENT = '[]';

/** The value a path names, or `undefined` if the path does not exist. */
function valueAtPath(p: CataloguePath): unknown {
  let value = CATALOGUE_BY_INTERFACE[p.root]?.[1];
  for (const key of p.keys) {
    if (key === ELEMENT) {
      if (!Array.isArray(value)) return undefined;
      value = value[0];
      continue;
    }
    if (!value || typeof value !== 'object') return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

/**
 * `Dictionary['landing']['diagram']` → that path; anything else → null.
 *
 * Recursive on the object type, so the chain is read however deep it goes, and
 * null the moment a link is not a string literal: a computed index names no
 * path this rule can judge.
 */
function pathOfTypeNode(node: ts.TypeNode): CataloguePath | null {
  if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
    return node.typeName.text in CATALOGUE_BY_INTERFACE
      ? { root: node.typeName.text, keys: [] } : null;
  }
  if (ts.isIndexedAccessTypeNode(node)) {
    const base = pathOfTypeNode(node.objectType);
    if (!base) return null;
    if (ts.isLiteralTypeNode(node.indexType) && ts.isStringLiteral(node.indexType.literal)) {
      return { root: base.root, keys: [...base.keys, node.indexType.literal.text] };
    }
    return null;
  }
  return null;
}

interface PathReads {
  /** Members reached by a literal access, from anywhere. */
  read: Set<string>;
  /** Reads this reader does not model. One entry withdraws the path. */
  unaccounted: string[];
}

/**
 * What every annotated catalogue path is reached by, across the whole corpus.
 *
 * TWO PASSES over the same parsed files. The first finds the annotations —
 * every `Catalogue['a']['b']` and every alias of one — because a census cannot
 * start before it knows which member names to be strict about. The second does
 * the census and the reads together.
 */
const typedPaths = (() => {
  const reads = new Map<string, PathReads>();
  const of = (p: CataloguePath): PathReads => {
    let r = reads.get(pathKey(p));
    if (!r) { r = { read: new Set<string>(), unaccounted: [] }; reads.set(pathKey(p), r); }
    return r;
  };

  /** Every path an annotation names, and every path a component prop declares. */
  const declared: CataloguePath[] = [];
  /** `ArchitectureDiagram` + `labels` → the path that prop is declared with. */
  const componentProp = new Map<string, CataloguePath>();
  /** Per file, the aliases a `type X = Catalogue['a']` introduces. */
  const aliasesIn = new Map<string, Map<string, CataloguePath>>();

  for (const { file, sf } of parsedSources) {
    const aliases = new Map<string, CataloguePath>();
    aliasesIn.set(file, aliases);
    const findAliases = (n: ts.Node): void => {
      if (ts.isTypeAliasDeclaration(n)) {
        const p = pathOfTypeNode(n.type);
        if (p && p.keys.length > 0) aliases.set(n.name.text, p);
      }
      ts.forEachChild(n, findAliases);
    };
    findAliases(sf);
  }

  /** A type node resolved through this file's aliases. */
  const resolveType = (file: string, t: ts.TypeNode | undefined): CataloguePath | null => {
    if (!t) return null;
    const direct = pathOfTypeNode(t);
    if (direct) return direct;
    if (ts.isTypeReferenceNode(t) && ts.isIdentifier(t.typeName)) {
      return aliasesIn.get(file)?.get(t.typeName.text) ?? null;
    }
    return null;
  };

  /** The function a component name resolves to, so a prop is matched to ITS component. */
  const componentNameOf = (n: ts.Node): string | null => {
    for (let p: ts.Node | undefined = n; p; p = p.parent) {
      if (ts.isFunctionDeclaration(p) && p.name) return p.name.text;
      if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
    }
    return null;
  };

  for (const { file, sf } of parsedSources) {
    const findDeclared = (n: ts.Node): void => {
      if ((ts.isPropertySignature(n) || ts.isParameter(n) || ts.isPropertyDeclaration(n))
        && ts.isIdentifier(n.name)) {
        const p = resolveType(file, n.type);
        if (p && p.keys.length > 0) {
          declared.push(p);
          const component = componentNameOf(n);
          if (component) componentProp.set(`${component}.${n.name.text}`, p);
        }
      }
      // `keyof Catalogue['glossary']` reads the KEYS, which this reader cannot
      // turn into a member list: the path withdraws.
      if (ts.isTypeOperatorNode(n) && n.operator === ts.SyntaxKind.KeyOfKeyword) {
        const p = pathOfTypeNode(n.type);
        if (p && p.keys.length > 0) {
          declared.push(p);
          of(p).unaccounted.push(`${relative(process.cwd(), file)} keyof`);
        }
      }
      ts.forEachChild(n, findDeclared);
    };
    findDeclared(sf);
  }

  /** The member names the census has to be strict about. */
  const censusNames = new Set(declared.map((p) => p.keys[p.keys.length - 1] as string));
  /** Every judged path that ends in a given member name. */
  const pathsEndingIn = (name: string): CataloguePath[] =>
    declared.filter((p) => p.keys[p.keys.length - 1] === name);

  for (const { file, sf } of parsedSources) {
    const where = (n: ts.Node): string =>
      `${relative(process.cwd(), file)}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;

    /** The name a node reaches by a literal, or null if it is computed. */
    const named = (n: ts.Node): string | null => {
      if (ts.isPropertyAccessExpression(n)) return n.name.text;
      if (ts.isElementAccessExpression(n) && n.argumentExpression
        && ts.isStringLiteral(n.argumentExpression)) return n.argumentExpression.text;
      if (ts.isIndexedAccessTypeNode(n) && ts.isLiteralTypeNode(n.indexType)
        && ts.isStringLiteral(n.indexType.literal)) return n.indexType.literal.text;
      return null;
    };

    /** Step past the wrappers that change nothing: `{…}`, `(…)`, `!`, `as T`. */
    const through = (n: ts.Node): ts.Node => {
      let node = n;
      while (node.parent && (ts.isJsxExpression(node.parent) || ts.isParenthesizedExpression(node.parent)
        || ts.isNonNullExpression(node.parent) || ts.isAsExpression(node.parent))) node = node.parent;
      return node;
    };

    // ---- the census: every site naming a judged path's last segment ---------
    const census = (n: ts.Node): void => {
      const name = named(n);
      if (name !== null && censusNames.has(name)) {
        for (const path of pathsEndingIn(name)) {
          const s = of(path);
          // The annotation itself is a declaration, not a read: it is what
          // tells this rule the path exists, so there is nothing to account for.
          if (ts.isIndexedAccessTypeNode(n)) continue;
          const outer = through(n);
          const parent = outer.parent;
          if (parent && ts.isJsxAttribute(parent)) {
            const tag = parent.parent?.parent;
            const component = tag && (ts.isJsxSelfClosingElement(tag) || ts.isJsxOpeningElement(tag))
              ? tag.tagName.getText(sf) : null;
            const declaredFor = component
              ? componentProp.get(`${component}.${parent.name.getText(sf)}`) : undefined;
            if (declaredFor && pathKey(declaredFor) === pathKey(path)) continue;
            s.unaccounted.push(`${where(n)} prop ${parent.name.getText(sf)} of ${component ?? '?'}`);
            continue;
          }
          if (parent && ts.isElementAccessExpression(parent) && parent.expression === outer) {
            // `t.landing.zones[0]!.title` — a position in an array path, then a
            // member of the element. A non-numeric index is a computed read.
            const index = parent.argumentExpression;
            if (!index || !ts.isNumericLiteral(index) || !Array.isArray(valueAtPath(path))) {
              s.unaccounted.push(`${where(n)} indexed by a computed value`);
              continue;
            }
            const after = through(parent).parent;
            const member = after ? named(after) : null;
            if (after && member !== null
              && ((ts.isPropertyAccessExpression(after) && after.expression === through(parent))
                || (ts.isElementAccessExpression(after) && after.expression === through(parent)))) {
              of({ root: path.root, keys: [...path.keys, ELEMENT] }).read.add(member);
              continue;
            }
            s.unaccounted.push(`${where(n)} element ${index.text} travels whole`);
            continue;
          }
          s.unaccounted.push(`${where(n)} ${parent ? ts.SyntaxKind[parent.kind] : 'no parent'}`);
        }
      }
      ts.forEachChild(n, census);
    };
    census(sf);

    // ---- the reads: what the annotated parameters reach ---------------------
    const bound = new Map<string, CataloguePath>();
    const findBindings = (n: ts.Node): void => {
      if ((ts.isPropertySignature(n) || ts.isParameter(n) || ts.isPropertyDeclaration(n))
        && ts.isIdentifier(n.name)) {
        const p = resolveType(file, n.type);
        if (p && p.keys.length > 0) bound.set(n.name.text, p);
      }
      ts.forEachChild(n, findBindings);
    };
    findBindings(sf);
    if (bound.size === 0) continue;

    // TWO ROUNDS, because the first discovers the callback parameter an
    // iteration binds to the ELEMENT, and the second reads the members off it.
    for (let round = 0; round < 2; round += 1) {
      const discovered: Array<[string, CataloguePath]> = [];
      const local = new Map<string, PathReads>();
      const localOf = (p: CataloguePath): PathReads => {
        let r = local.get(pathKey(p));
        if (!r) { r = { read: new Set<string>(), unaccounted: [] }; local.set(pathKey(p), r); }
        return r;
      };
      const useOf = (n: ts.Node): void => {
        if (ts.isIdentifier(n) && bound.has(n.text)) {
          const path = bound.get(n.text) as CataloguePath;
          const s = localOf(path);
          const parent = n.parent;
          const declaresIt = parent && (
            ((ts.isPropertySignature(parent) || ts.isParameter(parent)
              || ts.isPropertyDeclaration(parent)) && parent.name === n)
            || (ts.isBindingElement(parent) && (parent.name === n || parent.propertyName === n))
            || ts.isTypeReferenceNode(parent) || ts.isImportSpecifier(parent)
            || ts.isExportSpecifier(parent));
          if (declaresIt) { /* the binding itself */ }
          else if (!parent) s.unaccounted.push(`${where(n)} outside any expression`);
          else if (ts.isPropertyAccessExpression(parent) && parent.expression === n) {
            const member = parent.name.text;
            const value = valueAtPath(path);
            const call = parent.parent;
            if (Array.isArray(value)) {
              const fn = call && ts.isCallExpression(call) && call.expression === parent
                ? call.arguments[0] : undefined;
              if (fn && ITERATORS.has(member) && ts.isFunctionLike(fn)
                && (fn as ts.SignatureDeclaration).parameters[0]) {
                const first = (fn as ts.SignatureDeclaration).parameters[0] as ts.ParameterDeclaration;
                if (ts.isIdentifier(first.name)) {
                  discovered.push([first.name.text, { root: path.root, keys: [...path.keys, ELEMENT] }]);
                } else {
                  s.unaccounted.push(`${where(first)} callback parameter is ${ts.SyntaxKind[first.name.kind]}`);
                }
              } else if (member === 'length') {
                // `steps.length - 1` in `CostFunnel`. The only member of an
                // array that reveals nothing about an element, so it is
                // accounted for and contributes no read. Every other one —
                // `at`, `slice`, `join` — could hand an element onward, and
                // withdraws the path.
              } else {
                s.unaccounted.push(`${where(n)} array reached by .${member}`);
              }
            } else {
              s.read.add(member);
            }
          } else if (ts.isElementAccessExpression(parent) && parent.expression === n) {
            const index = parent.argumentExpression;
            if (index && ts.isStringLiteral(index)) s.read.add(index.text);
            else s.unaccounted.push(`${where(n)} indexed by a computed value`);
          } else {
            s.unaccounted.push(`${where(n)} ${ts.SyntaxKind[parent.kind]}`);
          }
        }
        ts.forEachChild(n, useOf);
      };
      useOf(sf);
      for (const [name, p] of discovered) bound.set(name, p);
      if (round === 1) {
        for (const [key, r] of local) {
          const target = reads.get(key) ?? { read: new Set<string>(), unaccounted: [] };
          for (const m of r.read) target.read.add(m);
          target.unaccounted.push(...r.unaccounted);
          reads.set(key, target);
        }
      }
    }
  }

  return { reads, declared, componentProp };
})();

/** Every path the annotations name, plus the element of each array among them. */
const annotatedPaths = (): CataloguePath[] => {
  const out = new Map<string, CataloguePath>();
  for (const p of typedPaths.declared) {
    out.set(pathKey(p), p);
    if (Array.isArray(valueAtPath(p))) {
      const element = { root: p.root, keys: [...p.keys, ELEMENT] };
      out.set(pathKey(element), element);
    }
  }
  return [...out.values()];
};

/**
 * A path whose every read this reader accounts for, and whose value is an object.
 *
 * WITHDRAWAL TRAVELS DOWN, and the mutation pass is what found that it has to.
 * `landing.zones` is an array, so it is not judged itself — its ELEMENT is —
 * and an unaccounted site on the array would otherwise sit in a record nothing
 * consults. It is exactly the site that may reach any member of the element:
 * `t.landing.zones[0]!.title` names no element, it names the array. So a path
 * is judged only if every path it hangs under is accounted for as well.
 */
const judgedPaths = (): CataloguePath[] =>
  annotatedPaths().filter((p) => {
    const value = valueAtPath(p);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    for (let depth = p.keys.length - 1; depth > 0; depth -= 1) {
      const ancestor = { root: p.root, keys: p.keys.slice(0, depth) };
      if ((typedPaths.reads.get(pathKey(ancestor))?.unaccounted.length ?? 0) > 0) return false;
    }
    return (typedPaths.reads.get(pathKey(p))?.unaccounted.length ?? 1) === 0;
  });

/** How a judged path is reported: `analysis.landing.zones[].body`. */
const report = (p: CataloguePath, member: string): string =>
  `${CATALOGUE_BY_INTERFACE[p.root]?.[0] ?? ''}${
    p.keys.map((k) => (k === ELEMENT ? '[]' : `.${k}`)).join('').replace(/^\./, '')}.${member}`;

/** Members a judged path declares and nothing reaches. */
const unreachedUnder = (p: CataloguePath): string[] => {
  const value = valueAtPath(p) as Record<string, unknown>;
  const read = typedPaths.reads.get(pathKey(p))?.read ?? new Set<string>();
  return Object.keys(value).filter((m) => !read.has(m)).map((m) => report(p, m));
};

describe('no catalogue slice handed to a component carries a member nothing reaches', () => {
  it('found the annotations, and judges a real share of what they name', () => {
    // A sweep that finds nothing must not pass for the wrong reason. Three ways
    // this one could: no annotation found, every path withdrawn, or a path
    // whose value came back empty.
    expect(typedPaths.declared.length).toBeGreaterThanOrEqual(5);
    const judged = judgedPaths();
    expect(judged.length).toBeGreaterThanOrEqual(3);
    expect(judged.flatMap((p) => Object.keys(valueAtPath(p) as object)).length)
      .toBeGreaterThanOrEqual(20);
  });

  it('names the three paths a component is handed, and the element of the two arrays', () => {
    // By name, so an instrument that stops seeing one of the three hops goes
    // red here instead of quietly withdrawing — a withdrawal reports nothing,
    // and nothing is what a blinded reader also reports.
    expect(judgedPaths().map((p) => pathKey(p)).sort()).toEqual([
      'Dictionary:landing.diagram',
      'Dictionary:landing.funnel.[]',
      'Dictionary:landing.zones.[]',
    ]);
  });

  it('matches a prop to ITS component, not to any prop of that name', () => {
    // The hop that accounts for `<ArchitectureDiagram labels={l.diagram} />`.
    // Resolved by component AND attribute: a prop that merely shares a name
    // must not vouch for the travel.
    expect(typedPaths.componentProp.get('ArchitectureDiagram.labels'))
      .toEqual({ root: 'Dictionary', keys: ['landing', 'diagram'] });
    expect(typedPaths.componentProp.get('ConfidenceZones.zones'))
      .toEqual({ root: 'Dictionary', keys: ['landing', 'zones'] });
  });

  it('counts a member read through a numeric index, far from the annotation', () => {
    // `vulnpipe/components/SettingsPage.tsx` writes `t.landing.zones[0]!.title`
    // three times. Without this hop the reader would call `title` dead and
    // delete a label off the Settings screen.
    const element = typedPaths.reads.get('Dictionary:landing.zones.[]');
    expect(element?.read.has('title')).toBe(true);
  });

  it('withdraws a path whose keys are read rather than its members', () => {
    // `keyof ConsoleDictionary['glossary']` in `Guidance.tsx`. Asserted so the
    // withdrawal is known to cover something real: one that covered nothing
    // would be a hole, exactly like an exemption that covers nothing.
    // Asserted by its REASON and not by a count: the census withdraws that path
    // anyway, for sites elsewhere that name `glossary`, so a claim on the
    // count alone would be green with the `keyof` branch deleted.
    expect(typedPaths.reads.get('ConsoleDictionary:glossary')?.unaccounted
      .filter((u) => u.endsWith('keyof')).length ?? 0).toBeGreaterThan(0);
    expect(judgedPaths().map((p) => pathKey(p))).not.toContain('ConsoleDictionary:glossary');
  });

  it('reaches every member of every path it judges', () => {
    const offenders = judgedPaths().flatMap((p) => unreachedUnder(p));
    expect(offenders).toEqual([]);
  });
});

/**
 * ============================================================================
 * AND THE THIRD CORPUS: THE DOCUMENTS AN OPERATOR FOLLOWS
 *
 * Everything above walks the catalogues and the product source — what the
 * console SHOWS. The name survived somewhere neither of them can see: the
 * READMEs and `.env` templates somebody reads before the console is running.
 *
 * `dashboard/README.md` — the file the root `CLAUDE.md` names as the console's
 * own reference — still told an operator to copy
 *
 *     MENATER_N8N_URL=http://10.100.102.100:5678
 *
 * into their `.env`, and explained the DEMO banner as "without
 * `MENATER_N8N_API_KEY`". Neither variable is read by a line of this product;
 * the demonstration set is chosen by four other things entirely. A stale name
 * in a screen is a word somebody disbelieves. A stale name in an install
 * snippet is a line somebody RUNS, and then debugs.
 *
 * TWO THINGS THE RULE ABOVE COULD NOT HAVE CAUGHT, and the second is the
 * transferable one.
 *
 *  1. The corpus. These files are not catalogues and not `.ts`, so no sweep in
 *     this repository had ever opened them.
 *  2. THE PATTERN. The rules above match `/\bn8n\b/i` — written for prose, and
 *     right there, because a catalogue string says "open in n8n". The residue
 *     does not survive as prose: it survives inside IDENTIFIERS, and `\b` does
 *     not fire between `N8N` and the `_` of `MENATER_N8N_URL`. Measured on the
 *     unfixed file: `grep -c '\bn8n\b'` answers 0 and `grep -o 'n8n'` answers
 *     2. The word form is the one that is already gone; the token form is the
 *     one that lasts, because nobody reads a variable name as a sentence.
 *
 * So this rule matches the TOKEN, and carves out the single legitimate one by
 * name: `n8n_soc` is the application role this stack really creates — the
 * compose file sets `MENATER_DB_USER: n8n_soc`, `sql/01-role-and-dedup.sql`
 * creates it, and renaming it would lock every existing install out of its own
 * database. The carve-out is asserted in BOTH directions: a corpus that no
 * longer contains the role would mean the exemption is covering nothing, which
 * is how an exemption quietly becomes a hole.
 *
 * THE ARCHIVE IS DELIBERATELY NOT IN HERE. `ROADMAP.md`, `NIGHTLY_LOG.md`,
 * `CLAUDE.md` and `NIGHTLY.md` name n8n constantly and must: they are where
 * this product records what it used to be. The corpus is the documents that
 * tell somebody what to DO.
 * ============================================================================
 */

/** The repository root. `process.cwd()` under vitest is `dashboard/`. */
const REPO = join(process.cwd(), '..');

/**
 * The documents an operator follows, rather than every Markdown file there is.
 *
 * Listed rather than swept, and that is the one place this file accepts a
 * list: the opposite of this corpus is the archive, and a sweep would have to
 * carve four history files out by name anyway — which is the same list written
 * inside out, with the failure mode reversed. A new operator-facing document
 * joins this array; a new history file needs nothing. The `exists` claim below
 * is what stops an entry going stale when a file is renamed.
 */
const OPERATOR_DOCS = [
  'README.md',
  'dashboard/README.md',
  'VulnPipe/README.md',
  'integrations/wazuh/README.md',
  '.env.example',
  'dashboard/.env.example',
  'VulnPipe/.env.example',
  'docker-compose.yml',
];

/**
 * The application role, which is a real identifier and not a stale name.
 *
 * Matched case-INSENSITIVELY, so the carve-out and the rule agree about case:
 * Postgres folds an unquoted identifier, so `N8N_SOC` in a connection string
 * names the same role, and flagging it would be a false positive about a line
 * that works. A FUNCTION rather than a shared `/g` regex, because `.test()` on
 * one advances its own `lastIndex` and would then answer differently for the
 * second document it is asked about.
 */
const APPLICATION_ROLE = 'n8n_soc';
const hasRole = (text: string): boolean => new RegExp(APPLICATION_ROLE, 'i').test(text);
const withoutRole = (text: string): string =>
  text.replace(new RegExp(APPLICATION_ROLE, 'gi'), '');

const docText = (file: string): string => readFileSync(join(REPO, file), 'utf8');

describe('no document an operator follows names a product this stack does not run', () => {
  it('reads every document in the corpus', () => {
    // A renamed file must fail here rather than leave the sweep silently.
    expect(OPERATOR_DOCS.filter((f) => existsSync(join(REPO, f)))).toEqual(OPERATOR_DOCS);
  });

  it('names n8n nowhere, in prose or inside an identifier', () => {
    const offenders = OPERATOR_DOCS.flatMap((file) =>
      docText(file)
        .split('\n')
        .map((line, i): [string, number, string] => [file, i + 1, line])
        // The application role is the one legitimate occurrence; removing it
        // first is what lets the rule match the bare token everywhere else.
        .filter(([, , line]) => /n8n/i.test(withoutRole(line)))
        .map(([f, n, line]) => `${f}:${n}: ${line.trim().slice(0, 80)}`));
    expect(offenders).toEqual([]);
  });

  it('still carries the application role, so the carve-out covers something', () => {
    const carrying = OPERATOR_DOCS.filter((f) => hasRole(docText(f)));
    expect(carrying.length).toBeGreaterThan(0);
  });
});
