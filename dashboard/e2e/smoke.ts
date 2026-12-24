/**
 * B-QA1 — the browser smoke: every screen of the built console, in a real
 * browser, on every run of CI.
 *
 * ============================================================================
 * WHY A BROWSER, WHEN THE SUITE ALREADY PASSES
 *
 * Every test in it runs under jsdom, and every one of them MOUNTS A COMPONENT. Three
 * things that break a console are invisible from there, by construction:
 *
 *   1. A lazily-loaded chunk that does not arrive. `App.tsx` defers the Code
 *      tab and the Guide; `SectionBoundary` catches the failure, writes
 *      `[menater] section failed to load —` to the browser console and renders
 *      a reload button. Nothing mounts a BUILD, so nothing has ever checked
 *      that those chunks are served and parse.
 *   2. Horizontal overflow (WCAG 1.4.10). jsdom has no layout: every element
 *      is 0 x 0 and `scrollWidth` is always 0, so a reflow claim written there
 *      passes over everything. The nights that measured 320 px did it by hand,
 *      in a browser, screen by screen — which is a measurement, not a net.
 *   3. The built assets as `server/static.ts` really serves them: the
 *      fingerprinted names, the gzip stream, the `index.html` that is never
 *      cached.
 *
 * So this harness drives the BUILD, served by the real API, in Chromium. It is
 * a smoke test and says so: it asks whether each screen came up, not whether
 * it is right. What is right is the suite's job.
 *
 * ============================================================================
 * WHY IT IS NOT A `.test.ts`, AND NOT IN `npm test`
 *
 * `npm test` must run on a laptop with nothing installed but this repository's
 * lockfile. A vitest file that needs a browser binary would either fail there
 * or — far worse — skip, and a skip is how 33 assertions in this repository
 * went years without running (`server/ci-environment.test.ts`). It is a
 * separate command with a separate CI job, and `server/smoke-harness.test.ts`
 * is what fails if that job stops running it.
 *
 * ============================================================================
 * PLAYWRIGHT IS NOT A DEPENDENCY OF THIS HALF, DELIBERATELY
 *
 * `npm ci` must install what the lockfile says and nothing else — the console
 * has ONE production dependency (`pg`, D3) and its devDependencies are what
 * every contributor and every other CI job pays for. The `playwright` package
 * downloads ~150 MB of browsers in a postinstall hook; putting it in
 * `package.json` would charge that to the typecheck job, the test job and
 * every clone, for a harness they do not run.
 *
 * So it is resolved through `createRequire`, which consults `NODE_PATH` — the
 * way this repository's other browser check already works (`site/check.cjs`
 * says "needs playwright on NODE_PATH"). The smoke job installs it into a
 * directory of its own and points `NODE_PATH` there. If it is not resolvable
 * the harness REFUSES BY NAME and exits non-zero: a smoke that cannot find a
 * browser has not found a clean console, and must never read as one.
 *
 * This directory is outside `tsconfig.json`'s `include` for the same reason —
 * `tsc --noEmit` would ask for type declarations of a package that is not
 * installed. It is run by CI instead, which is the check that matters.
 *
 * ============================================================================
 * THE SCREEN LIST IS THE PRODUCT'S OWN
 *
 * `TAB_SLUGS` and `routeHash` are imported from `src/lib/route.ts`, so an
 * eleventh tab is smoked the day it is added and the URL spelling cannot drift
 * from the one the console writes. A hand-written list here would be the
 * "sweep whose scope is the list of screens that existed when it was written"
 * this repository has already paid for twice.
 *
 * ============================================================================
 * WHAT MAY FAIL, AND WHY IT IS MEASURED RATHER THAN LISTED
 *
 * This run has no database and does not start the code-analysis service, which
 * is the state of a fresh clone and of the CI job. Two screens therefore get a
 * 503 from the API, and Chromium writes "Failed to load resource" for each —
 * so "no console error" cannot mean zero without lying about the install.
 *
 * The allowance is not a list of strings. Every backend below is DIALLED
 * DIRECTLY before the browser starts, and only a backend that actually refused
 * earns an allowance — for its own URL prefix, and only for the exact status
 * it answered on the socket. A backend that answers is allowed nothing. So the
 * claim is: what the console reports in a browser is what the API said on a
 * socket, and anything else is a failure that names itself.
 *
 * A browser console error carrying ARGUMENTS is never allowed: measured
 * (Chromium 1243, Playwright 1.63), a resource failure Chromium reports itself
 * arrives with `args().length === 0` and its `location().url` naming the
 * resource, while `console.error('…', err)` from the page's own JavaScript
 * arrives with one argument or more. That is the discriminator, and it is a
 * property of the message rather than of its wording.
 * ============================================================================
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { TAB_SLUGS, routeHash } from '../src/lib/route.ts';
import type { Tab } from '../src/lib/route.ts';

/** `dashboard/`, one level up from this file. */
const CONSOLE = resolve(import.meta.dirname, '..');

/** The widths every screen is loaded at. 320 px is WCAG 1.4.10's floor. */
const WIDTHS = [320, 1280];

/**
 * Every service the console relays to, the route that asks it directly, and
 * the prefix an allowance would cover.
 */
const BACKENDS = [
  {
    name: 'the run journal (PostgreSQL)',
    probe: '/api/rules',
    prefix: '/api/rules',
    why: 'the tuning rules are rows in Postgres, and this run has no database — the state of a fresh clone',
  },
  {
    name: 'the code-analysis service',
    probe: '/api/vulnpipe/providers',
    prefix: '/api/vulnpipe/',
    why: 'VulnPipe is a separate service on its own port, and this run does not start it',
  },
] as const;

const failures: string[] = [];
const fail = (where: string, what: string) => failures.push(`${where}: ${what}`);

/* ==========================================================================
 * REFUSALS THAT NAME THEMSELVES
 * ========================================================================== */

function refuse(reason: string): never {
  console.error(`\n[smoke] ${reason}\n`);
  process.exit(1);
}

/**
 * Playwright, or a refusal. Never a skip: see the header.
 */
function playwright(): { chromium: { launch: (o?: unknown) => Promise<any> } } {
  const require_ = createRequire(import.meta.url);
  try {
    return require_('playwright');
  } catch {
    refuse(
      'playwright is not resolvable from here, and it is deliberately not a '
      + 'dependency of this half (see this file\'s header). Install it '
      + 'somewhere and put that node_modules on NODE_PATH, as the smoke job '
      + 'of .github/workflows/ci.yml does. Nothing was checked.',
    );
  }
}

/* ==========================================================================
 * THE SERVER THIS HARNESS OWNS
 * ========================================================================== */

/** A port nothing is listening on, asked of the kernel rather than guessed. */
function freePort(): Promise<number> {
  return new Promise((ok, no) => {
    const probe = createServer();
    probe.once('error', no);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      if (address === null || typeof address === 'string') {
        probe.close(() => no(new Error('the kernel named no port')));
        return;
      }
      const port = address.port;
      probe.close(() => ok(port));
    });
  });
}

/**
 * The API, started on a port of its own and pointed AWAY FROM THE DEVELOPER'S
 * INSTALLATION.
 *
 * The four variables are the ones `vitest.config.ts` sets for the suite, for
 * the reason `server/suite-isolation.test.ts` measured: `getConfig()` falls
 * back to `dashboard/config.json`, whose defaults are `localhost:5432`,
 * database `menater` — exactly what `docker compose up` publishes. A harness
 * that boots the real server without these locks would dial, and the
 * ingestion-dedup and audit tables cannot be cleaned up afterwards.
 *
 * `--env-file-if-exists=.env` is what `scripts/start.ts` passes and this does
 * NOT: a developer's `.env` holds real keys and real coordinates, and the
 * smoke has no business reading them.
 */
function startServer(port: number): ChildProcess {
  return spawn(
    process.execPath,
    ['--experimental-strip-types', join(CONSOLE, 'server', 'api.ts')],
    {
      cwd: CONSOLE,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        MENATER_API_PORT: String(port),
        MENATER_CONFIG: '/nonexistent/menater-smoke-config.json',
        MENATER_CREDENTIALS: '/nonexistent/menater-smoke-credentials.json',
        MENATER_CURSORS: '/nonexistent/menater-smoke-cursors.json',
        MENATER_DB_NAME: 'menater-no-such-database-in-the-smoke',
      },
    },
  );
}

/**
 * Wait for the API to answer, counting POLLS rather than milliseconds, and
 * recognising it by the field `scripts/start.ts` calls the service's
 * signature: an open port does not prove the right server is behind it.
 */
async function waitForApi(base: string, exited: () => string | null): Promise<number> {
  for (let poll = 1; poll <= 300; poll++) {
    const dead = exited();
    if (dead !== null) refuse(`the API exited before it answered — ${dead}`);
    try {
      const res = await fetch(`${base}/api/auth/status`);
      const body = (await res.json()) as Record<string, unknown>;
      if ('password_set' in body) return poll;
      refuse(`something that is not this console answered ${base}/api/auth/status`);
    } catch {
      await new Promise((ok) => setTimeout(ok, 100));
    }
  }
  refuse('the API did not answer within 300 polls');
}

/* ==========================================================================
 * THE RUN
 * ========================================================================== */

async function main(): Promise<void> {
  const { chromium } = playwright();

  const index = join(CONSOLE, 'dist', 'index.html');
  if (!existsSync(index)) {
    refuse(`there is no build to smoke (${index} does not exist). Run \`npm run build\` first.`);
  }

  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = startServer(port);
  let serverLog = '';
  server.stdout?.on('data', (c) => { serverLog += String(c); });
  server.stderr?.on('data', (c) => { serverLog += String(c); });
  let serverExit: string | null = null;
  server.on('exit', (code, signal) => {
    serverExit ??= `code ${code}, signal ${signal}\n${serverLog.trim()}`;
  });

  try {
    const polls = await waitForApi(base, () => serverExit);
    console.log(`[smoke] build    ${index}`);
    console.log(`[smoke] server   ${base} (answered after ${polls} poll${polls === 1 ? '' : 's'})`);

    /* ------------------------------------------------------------------
     * The premise, measured. An allowance is earned on a socket or not at
     * all — see the header.
     * ------------------------------------------------------------------ */
    const allowed = new Map<string, number>();
    for (const backend of BACKENDS) {
      const res = await fetch(`${base}${backend.probe}`);
      if (res.status >= 400) {
        allowed.set(backend.prefix, res.status);
        console.log(
          `[smoke] backend  ${backend.name}: ${res.status} on ${backend.probe}`
          + ` — ${res.status} under ${backend.prefix} is allowed (${backend.why})`,
        );
      } else {
        console.log(
          `[smoke] backend  ${backend.name}: ${res.status} on ${backend.probe}`
          + ' — it answers, so nothing under its routes may fail',
        );
      }
      await res.arrayBuffer();
    }

    const allowance = (url: string, status: number): boolean => {
      // Fails CLOSED on anything that is not an address this harness can
      // read: a `data:` or `blob:` URL throwing here would end the run with a
      // stack trace instead of a named failure, which is the wrong shape for
      // a harness whose whole subject is a failure that reads as success.
      let pathname: string;
      try {
        pathname = new URL(url).pathname;
      } catch {
        return false;
      }
      for (const [prefix, expected] of allowed) {
        if (pathname.startsWith(prefix)) return status === expected;
      }
      return false;
    };

    /* ------------------------------------------------------------------
     * Every screen, at every width.
     * ------------------------------------------------------------------ */
    const tabs = Object.keys(TAB_SLUGS) as Tab[];
    const browser = await chromium.launch();
    const titles = new Map<Tab, string>();
    let loads = 0;
    /** How many disclosures the run found, and how many it got open. */
    let disclosures = 0;
    let opened = 0;

    try {
      for (const width of WIDTHS) {
        const context = await browser.newContext({ viewport: { width, height: 900 } });
        const page = await context.newPage();

        for (const tab of tabs) {
          const where = `${TAB_SLUGS[tab]} @ ${width}px`;
          const thrown: string[] = [];
          const appErrors: string[] = [];
          const resourceErrors: string[] = [];
          const refused: string[] = [];
          /**
           * EVERY response, not only the refusals. A resource Chromium
           * reports as failed may well have been answered 200, and "nothing
           * recorded" would then be a sentence about a state that did not
           * occur. This run is what FOUND that happening: a missing built
           * asset fell through `serveStatic`'s route fallback and arrived as
           * `index.html` (`B-23`, fixed 2026-12-24, and the server now
           * refuses a miss under its build directory). The reason to record
           * every response outlives that fix — it is what tells an answered
           * 200 from an unanswered request at all.
           */
          const answered = new Map<string, number[]>();
          let inflight = 0;
          let requests = 0;

          page.removeAllListeners();
          page.on('pageerror', (e: Error) => thrown.push(e.message));
          page.on('console', (m: any) => {
            if (m.type() !== 'error') return;
            // Arguments mean the page's own JavaScript spoke. See the header.
            if (m.args().length > 0) appErrors.push(m.text());
            else resourceErrors.push(m.location().url);
          });
          page.on('request', () => { inflight++; requests++; });
          page.on('requestfinished', () => { inflight--; });
          page.on('requestfailed', (r: any) => {
            inflight--;
            refused.push(`${r.url()} — ${r.failure()?.errorText ?? 'no reason given'}`);
          });
          page.on('response', (r: any) => {
            const seenBefore = answered.get(r.url());
            if (seenBefore === undefined) answered.set(r.url(), [r.status()]);
            else seenBefore.push(r.status());
          });

          // A load of its own per screen, which is also the link somebody
          // pastes into a ticket: `goto` to a fragment of the SAME document
          // does not reload, so one page walked through ten hashes would
          // carry the previous screen's chunks and its console with it.
          await page.goto('about:blank');
          await page.goto(`${base}/${routeHash(tab)}`, { waitUntil: 'load' });
          loads++;

          // Settle by counting WORK: the console polls on a timer, so
          // `networkidle` is a state this application never reaches.
          await page.waitForSelector('main h1', { state: 'attached', timeout: 20_000 })
            .catch(() => fail(where, 'no heading appeared: the screen did not come up'));
          for (let spin = 0; spin < 200 && inflight > 0; spin++) {
            await new Promise((ok) => setTimeout(ok, 50));
          }
          if (inflight > 0) fail(where, `${inflight} request(s) never finished`);

          const seen = await page.evaluate(() => {
            const visible = Array.from(document.querySelectorAll('h1')).filter(
              (h) => h.getBoundingClientRect().height > 0,
            );
            return {
              innerWidth: window.innerWidth,
              scrollWidth: document.documentElement.scrollWidth,
              clientWidth: document.documentElement.clientWidth,
              hash: location.hash,
              headings: visible.map((h) => (h.textContent ?? '').trim()),
              active: Array.from(document.querySelectorAll('.soc-nav button[aria-current="page"]'))
                .map((b) => (b.textContent ?? '').trim()),
            };
          });

          /* ----- what the screen has to be true about ----- */

          if (seen.innerWidth !== width) {
            // The ruler, before the reading: a viewport that is not the width
            // asked for makes every overflow number below meaningless.
            fail(where, `the viewport is ${seen.innerWidth} px, not ${width}`);
          }
          if (seen.scrollWidth > seen.clientWidth) {
            fail(where, `scrolls sideways: ${seen.scrollWidth} px of content in ${seen.clientWidth}`);
          }
          if (seen.hash !== routeHash(tab)) {
            fail(where, `the address bar reads ${seen.hash || '(nothing)'}, not ${routeHash(tab)}`);
          }
          if (seen.headings.length !== 1) {
            fail(where, `${seen.headings.length} visible page titles: ${JSON.stringify(seen.headings)}`);
          }
          if (seen.active.length !== 1) {
            fail(where, `${seen.active.length} tabs marked as the current page`);
          }
          if (requests === 0) {
            // A screen that fetched nothing at all was not served from here.
            fail(where, 'the page made no request: nothing was actually loaded');
          }

          /* ----- and the same screen with its disclosures OPEN ----- */
          //
          // A closed `<details>` contributes nothing to the document's layout
          // overflow. Measured on this build: the Guide answers 320 px with
          // its sections closed and 749 px with the Code-tab one open, and the
          // reflow claim above cannot tell those apart — so until now this
          // harness measured one state of each screen, and not the state
          // somebody reaches by reading it (`B-26`).
          //
          // Each fold is opened ONCE, and by a CLICK. `<details open>` is
          // half-controlled in React — `Fold` re-asserts the value it was
          // mounted with — so a harness that keeps clicking until everything
          // is open fights the component instead of measuring it, and some
          // folds legitimately close again. What is asserted is therefore the
          // state that was REACHED, with the count reported: an honest
          // "17 of 17 open" or "6 of 7".
          const folds = await page.evaluate(() => {
            const all = Array.from(document.querySelectorAll('details'));
            let clicked = 0;
            for (const fold of all) {
              const summary = fold.querySelector(':scope > summary');
              if (summary === null || fold.hasAttribute('open')) continue;
              (summary as HTMLElement).click();
              clicked++;
            }
            return { total: all.length, clicked };
          });
          for (let spin = 0; spin < 200 && inflight > 0; spin++) {
            await new Promise((ok) => setTimeout(ok, 50));
          }
          // Two frames, so the layout the measurement reads is the one the
          // clicks produced rather than the one before them.
          await page.evaluate(
            () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(null)))),
          );
          const unfolded = await page.evaluate(() => ({
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            open: document.querySelectorAll('details[open]').length,
          }));
          if (folds.total > 0) {
            if (unfolded.innerWidth !== width) {
              fail(where, `the viewport is ${unfolded.innerWidth} px with the folds open, not ${width}`);
            }
            if (unfolded.scrollWidth > unfolded.clientWidth) {
              fail(
                where,
                `scrolls sideways once opened (${unfolded.open} of ${folds.total} disclosures):`
                + ` ${unfolded.scrollWidth} px of content in ${unfolded.clientWidth}`,
              );
            }
          }
          disclosures += folds.total;
          opened += unfolded.open;
          for (const message of thrown) fail(where, `uncaught: ${message}`);
          for (const message of appErrors) fail(where, `the page logged an error: ${message}`);
          for (const r of refused) fail(where, `a request never connected: ${r}`);
          for (const [url, statuses] of answered) {
            for (const status of statuses) {
              if (status >= 400 && !allowance(url, status)) fail(where, `${status} on ${url}`);
            }
          }
          for (const url of new Set(resourceErrors)) {
            const statuses = answered.get(url);
            if (statuses === undefined) {
              fail(where, `the browser reported a failed resource that answered nothing at all: ${url}`);
            } else if (!statuses.every((status) => allowance(url, status))) {
              fail(where, `the browser could not use ${url}, answered ${statuses.join(', ')}`);
            }
          }

          const title = seen.headings[0] ?? '(none)';
          const already = titles.get(tab);
          if (already !== undefined && already !== title) {
            fail(where, `this screen was titled "${already}" at the other width`);
          }
          titles.set(tab, title);
        }

        await context.close();
      }

      /* ----------------------------------------------------------------
       * The tab bar offers exactly the screens the type declares — both
       * directions, so neither a tab nobody can reach nor a control the
       * smoke never visits can hide here.
       * ---------------------------------------------------------------- */
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      await page.goto(`${base}/${routeHash(tabs[0]!)}`, { waitUntil: 'load' });
      await page.waitForSelector('.soc-nav button');
      const controls = await page.locator('.soc-nav button').count();
      const reached: string[] = [];
      for (let i = 0; i < controls; i++) {
        await page.locator('.soc-nav button').nth(i).click();
        await page.waitForFunction(
          (previous: string) => location.hash !== previous,
          reached.at(-1) ?? '',
        ).catch(() => undefined);
        reached.push(await page.evaluate(() => location.hash));
      }
      await context.close();

      const offered = [...new Set(reached.map((h) => h.replace(/^#\//, '')))].sort();
      const declared = Object.values(TAB_SLUGS).slice().sort();
      if (offered.join(',') !== declared.join(',')) {
        fail(
          'the tab bar',
          `offers ${JSON.stringify(offered)} and the console declares ${JSON.stringify(declared)}`,
        );
      }
      console.log(`[smoke] tab bar  ${controls} controls, reaching ${offered.length} of the ${declared.length} declared screens`);
    } finally {
      await browser.close();
    }

    /* ------------------------------------------------------------------
     * Floors. A harness that examined nothing agrees with everything.
     * ------------------------------------------------------------------ */
    const expectedLoads = tabs.length * WIDTHS.length;
    if (loads !== expectedLoads) fail('the harness', `loaded ${loads} screens, not ${expectedLoads}`);
    if (tabs.length < 10) fail('the harness', `found ${tabs.length} tabs in TAB_SLUGS, which cannot be right`);
    const distinct = new Set(titles.values()).size;
    if (distinct !== tabs.length) {
      fail(
        'the harness',
        `${tabs.length} screens answered with ${distinct} distinct titles `
        + `(${JSON.stringify([...titles.values()])}): the same screen was measured twice`,
      );
    }

    /**
     * The floor on the opened state. A run that clicked nothing agrees with
     * every screen that scrolls sideways once it is read — and this is a
     * number, not a comfortable `> 0`: measured on this build, the console
     * offers 124 disclosures over the two widths and this step gets 118 of
     * them open — the six that close again are `Fold`s re-asserting the value
     * they were mounted with, which is the documented behaviour and not a
     * failure. A floor below what is already there is satisfied by a corpus
     * this step is no longer in (`CLARITY.md` § 7), so the measured numbers go
     * in rather than round ones; `>=` absorbs a screen that gains a fold, and
     * a screen that loses one is exactly when somebody should look.
     */
    if (disclosures < 124) {
      fail('the harness', `found ${disclosures} disclosures across the run, not the 124 measured`);
    }
    if (opened < 118) {
      fail('the harness', `got ${opened} of ${disclosures} disclosures open, not the 118 measured`);
    }

    console.log(
      `[smoke] screens  ${loads} loads — ${tabs.length} screens x ${WIDTHS.length} widths`
      + ` — ${distinct} distinct titles`,
    );
    console.log(`[smoke] folds    ${opened} of ${disclosures} disclosures opened and re-measured`);
  } finally {
    server.kill('SIGTERM');
  }

  if (failures.length > 0) {
    console.error(`\n[smoke] ${failures.length} failure${failures.length === 1 ? '' : 's'}:\n`);
    for (const f of failures) console.error(`  - ${f}`);
    console.error('');
    process.exit(1);
  }
  console.log('[smoke] no failure.');
}

await main();
