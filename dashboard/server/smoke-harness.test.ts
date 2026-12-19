/**
 * The browser smoke is a claim about an environment. This file checks the
 * claim is met.
 *
 * ============================================================================
 * WHY IT IS NEEDED
 *
 * `e2e/smoke.ts` loads every screen of the BUILT console in Chromium — which no
 * test in this suite can, because every one of them runs under jsdom and mounts
 * a component rather than a build. It is deliberately outside `npm test` — a vitest file needing a browser binary
 * would skip on a laptop that has none, and this repository has already paid
 * for a skip nobody noticed: 33 assertions in `store-contract.test.ts` ran
 * nowhere for months, under green checks, because their gate was never
 * provided (`server/ci-environment.test.ts`).
 *
 * A harness outside the suite has the same failure mode in a worse form: it is
 * not skipped, it is simply never run, and nothing anywhere goes red. So the
 * four facts that make it a net rather than a file are asserted HERE, where
 * they cost nothing and run everywhere:
 *
 *   1. `npm run smoke` exists and names a file that exists.
 *   2. A job of `ci.yml` runs it. Without this, deleting the job is silent.
 *   3. It applies every isolation lock `vitest.config.ts` applies, read OUT of
 *      that file rather than listed here. The smoke BOOTS THE REAL SERVER, so
 *      without the locks it dials `localhost:5432`, database `menater` — which
 *      is what `docker compose up` publishes, i.e. the operator's own journal.
 *      `server/suite-isolation.test.ts` measured what that costs: audit rows
 *      that cannot be taken back out, and dedup rows with no expiry.
 *   4. It derives its screen list from `src/lib/route.ts` and carries no copy
 *      of a single slug — the "sweep whose scope is the list of screens that
 *      existed when it was written" this repository has recorded twice.
 *
 * ============================================================================
 * WHAT THIS CANNOT CLAIM
 *
 * It reads text. It proves the smoke is wired, not that it passes — what
 * proves that is the job itself, which exits non-zero and takes the CI run,
 * and therefore the auto-merge, with it.
 * ============================================================================
 */

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { TAB_SLUGS } from '../src/lib/route.ts';

/** `dashboard/`, then the repository root above it. */
const CONSOLE = resolve(import.meta.dirname, '..');
const REPO = resolve(CONSOLE, '..');
const read = (path: string) => readFileSync(join(REPO, path), 'utf8');

/**
 * Comments go first, and that is load-bearing rather than tidiness: the header
 * above this one NAMES every variable and every path it is about, and so does
 * `e2e/smoke.ts`'s own prose. A search over raw text would be satisfied by the
 * explanation instead of by the wiring — the `n8n-removed.test.ts` lesson,
 * which `ci-environment.test.ts` has already paid for in a mutation.
 */
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

const withoutYamlComments = (yaml: string) =>
  yaml.replace(/^[ \t]*#.*$/gm, '').replace(/[ \t]{2,}#.*$/gm, '');

const smokeSource = () => {
  const stripped = withoutComments(read('dashboard/e2e/smoke.ts'));
  // A strip that removed everything would make every claim below vacuous.
  expect(stripped.trim().length, 'nothing left of e2e/smoke.ts once comments go')
    .toBeGreaterThan(2000);
  return stripped;
};

/** The variables `vitest.config.ts` sets for the whole suite: the locks. */
function suiteLocks(): string[] {
  const source = withoutComments(read('dashboard/vitest.config.ts'));
  const block = /env:\s*\{([\s\S]*?)\n\s*\},/.exec(source);
  expect(block, 'vitest.config.ts: no env block — this reader has gone stale').not.toBeNull();
  const names = [...block![1].matchAll(/([A-Z][A-Z0-9_]*)\s*:/g)].map((m) => m[1]!);
  expect(names.length, 'parsed no variable out of the env block').toBeGreaterThan(0);
  return names;
}

describe('the browser smoke is wired to something that runs it', () => {
  it('is a script of this package, naming a file that exists', () => {
    const pkg = JSON.parse(read('dashboard/package.json')) as {
      scripts?: Record<string, string>;
    };
    const command = pkg.scripts?.smoke;
    expect(command, 'package.json has no "smoke" script').toBeTruthy();
    const file = /([\w./-]+\.ts)\b/.exec(command!)?.[1];
    expect(file, `the smoke script runs no .ts file: ${command}`).toBeTruthy();
    expect(
      existsSync(join(CONSOLE, file!)),
      `npm run smoke names ${file}, which does not exist`,
    ).toBe(true);
  });

  it('is run by a job of ci.yml', () => {
    // THE CLAIM THAT WOULD OTHERWISE BE MISSING. A harness nothing runs is a
    // file, and this repository's whole subject is a failure that shows green.
    const ci = withoutYamlComments(read('.github/workflows/ci.yml'));
    expect(ci.trim().length, 'ci.yml is empty once comments go').toBeGreaterThan(200);
    expect(
      ci,
      'no job of ci.yml runs `npm run smoke`: the browser harness would sit in '
      + 'the repository checking nothing, and deleting it would be silent',
    ).toContain('npm run smoke');
  });
});

describe('the smoke cannot reach an installation somebody owns', () => {
  it.each(suiteLocks())('sets %s, as the suite does', (variable) => {
    // The smoke SPAWNS `server/api.ts`. `getConfig()` falls back to
    // `dashboard/config.json`, whose defaults are the coordinates
    // `docker compose up` publishes — so the locks the suite needs, this
    // needs, for the same measured reason.
    expect(
      smokeSource(),
      `e2e/smoke.ts does not set ${variable}: it boots the real server, so it `
      + 'would read the configuration of whatever MENATER is installed here',
    ).toContain(variable);
  });

  it('does not hand the server the developer\'s .env', () => {
    // `scripts/start.ts` passes `--env-file-if-exists=.env` on purpose: it is
    // how somebody runs their own console. A harness must not — that file
    // holds real keys and real coordinates.
    expect(smokeSource()).not.toContain('--env-file');
  });
});

describe('the smoke covers every screen, by construction', () => {
  it('takes the screen list from the console instead of copying it', () => {
    const source = smokeSource();
    expect(source).toMatch(/import\s*\{[^}]*TAB_SLUGS[^}]*\}\s*from\s*'\.\.\/src\/lib\/route\.ts'/);
  });

  it.each(Object.values(TAB_SLUGS))('does not carry %s as a literal of its own', (slug) => {
    // Asserted in the other direction too: a copied list is a list that stops
    // growing with the product, and an eleventh tab would then be smoked by
    // nothing. There are ten slugs, so the claim is not vacuous.
    const source = smokeSource();
    expect(source).not.toContain(`'${slug}'`);
    expect(source).not.toContain(`"${slug}"`);
  });

  it('knows how many screens that is', () => {
    expect(Object.keys(TAB_SLUGS).length).toBeGreaterThanOrEqual(10);
  });
});

describe('the smoke measures a screen in the state it is read in', () => {
  /**
   * `B-26`. The reflow claim used to be made once per screen, with every
   * disclosure CLOSED — and a closed `<details>` contributes nothing to the
   * document's layout overflow, so that claim could not see the Guide going
   * from 320 px to 749 px on one click. The step that opens them is why the
   * defect is now catchable anywhere in the console rather than on the one
   * screen somebody thought to look at, which is exactly the kind of step that
   * disappears in a cleanup with nothing going red.
   *
   * These read TEXT, like every claim above: what proves the step WORKS is the
   * job, which exits non-zero and takes the auto-merge with it.
   */
  it('opens the disclosures of every screen it loads', () => {
    const source = smokeSource();
    expect(source, 'the smoke no longer looks for a disclosure at all').toContain('details');
    expect(
      source,
      'the smoke no longer clicks anything open: the reflow claim is back to '
      + 'measuring one state of each screen, and not the state it is read in',
    ).toMatch(/summary[\s\S]{0,400}\.click\(\)/);
  });

  it('measures the opened state against the width it asked for', () => {
    // The ruler before the reading, the same pairing the closed state has:
    // a viewport that is not the width requested makes an overflow number
    // meaningless, and CDP has reported 349 px for a requested 320 before.
    const source = smokeSource();
    expect(source).toMatch(/innerWidth[\s\S]{0,600}with the folds open/);
    expect(source).toMatch(/scrolls sideways once opened/);
  });

  it('carries a floor on how many it opened', () => {
    // A step that clicked nothing agrees with every screen that scrolls
    // sideways once it is read. The numbers are the measured ones (124 found,
    // 118 open over the two widths), not a comfortable `> 0`.
    const source = smokeSource();
    expect(source).toMatch(/disclosures\s*<\s*\d{2,}/);
    expect(source).toMatch(/opened\s*<\s*\d{2,}/);
  });
});
