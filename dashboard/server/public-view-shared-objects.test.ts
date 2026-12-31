/**
 * B-39 — the browser's view is a COPY, and nothing in it is the live
 * configuration's own object.
 *
 * ============================================================================
 * WHY A SEPARATE CLAIM FROM THE SECRETS SWEEP, WHICH READS THE SAME FUNCTION
 *
 * `public-view-secrets.test.ts` asks what the view CONTAINS. This file asks
 * what the view IS. Both questions land on `publicView()` and they have
 * different answers: a view whose every leaf is declared and whose every
 * secret is a boolean can still be the cached configuration itself, handed out
 * under another name — which is what it was. Measured through the real module
 * on 2026-12-29 and again tonight, before the fix: `view.ingestion`,
 * `view.console` and `view.inventory` were the SAME objects as
 * `getConfig()`'s, so `view.console.refreshSeconds = 9999` and
 * `view.ingestion.pull.batchSize = 7` changed what the engine and the poller
 * read, with no save, no file write and no `invalidate()`.
 *
 * ============================================================================
 * THE DEFECT CANNOT BE SEEN FROM THE SOCKET, AND THAT IS WHY IT SURVIVED
 *
 * Every claim in the secrets sweep is driven through `handleRequest`, because
 * what matters there is what LEAVES. Serialising is also what breaks an alias:
 * `JSON.stringify` copies, so a response can never show that the object behind
 * it was shared. The two readers of `publicView()` that exist today —
 * `routes/settings.ts`, which serialises, and the assistant's
 * `get_setup_state`, which names fields — are both safe for that reason, which
 * is exactly why the row this file closes was filed as LATENT rather than as a
 * live defect.
 *
 * So these claims are on the function's return value. A reader that post-
 * processes the view before sending it — redacting a field for a role, merging
 * a probe's result into it, or any `get_setup_state` that grows a second line
 * — is one edit away at all times, and it would write into the live pipeline
 * from a function whose name says it is a view.
 *
 * ============================================================================
 * THE SHAPE OF THE CLAIM: A WALK, NOT A LIST OF THREE
 *
 * Three sections travelled whole; naming those three would be a list that
 * rots, and `.claude/rules/tests.md` asks for the subtraction instead. So the
 * claim walks every object and array reachable in the view, walks the same
 * from `getConfig()`, and requires the intersection to be EMPTY — with the
 * offenders named by path rather than counted, a floor on how many objects
 * were examined, and a control that re-aliases one section to prove the walk
 * can see a shared object where one is. A search reporting nothing is evidence
 * only once it has been made to report something that is really there.
 *
 * ============================================================================
 * A COPY, AND NOT A SMALLER VIEW
 *
 * The other way to stop three sections travelling whole is to build them field
 * by field, like the six around them. That would satisfy the walk above and
 * silently drop whatever field nobody remembered — the whitelist blindness
 * `D32` is about, one function along. So identity and content are claimed
 * together: every section is deep-equal to what the configuration holds AND is
 * a different object. One of the two alone is satisfiable by the wrong fix.
 * ============================================================================
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRATCH = mkdtempSync(join(tmpdir(), 'menater-public-view-shared-'));
process.env.MENATER_CONFIG = join(SCRATCH, 'config.json');
process.env.MENATER_CREDENTIALS = join(SCRATCH, 'credentials.json');

// Imported after the paths above: both are resolved at module load.
const { getConfig, publicView, saveConfig } = await import('./config.ts');

afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

/**
 * A configuration with something in both arrays.
 *
 * `2026-12-29`'s learning 3, re-used rather than re-made: an empty array
 * contributes no object, so a view built from the defaults can never show a
 * shared `inventory.entries[0]` or `ingestion.pull.sources[0]` — and those are
 * the deepest objects the three whole-travelling sections carry. The floor
 * below is what refuses a run that was handed a stunted configuration.
 */
function install(): void {
  saveConfig({
    webhook: { mode: 'on', secret: 'a-shared-secret' },
    ingestion: {
      delivery: 'hybrid',
      fastLane: ['critical', 'high'],
      pull: {
        enabled: true,
        intervalSeconds: 60,
        batchSize: 100,
        overlapSeconds: 30,
        sources: [{
          source: 'wazuh',
          enabled: true,
          url: 'https://siem.example.invalid/alerts',
          cursorParam: 'since',
          authHeader: 'Authorization',
          authCredential: 'wazuh_api',
          itemsPath: 'data',
        }],
      },
    },
    console: { refreshSeconds: 20, executionWindow: 120, forceDemo: false },
    inventory: {
      entries: [{
        service: 'Billing API',
        identifiers: ['billing-01.corp'],
        repository: '/srv/src/billing',
      }],
    },
  });
}

/**
 * Every object and array reachable from `root`, by the path it was found at.
 *
 * The path is the whole point: `expected [] to be []` names nothing an author
 * can act on, and the sentence this has to produce is *which section* is
 * shared. A `Map` keyed on the object itself, because that identity is the
 * thing being compared.
 */
function reachable(root: unknown, label: string): Map<object, string> {
  const found = new Map<object, string>();
  const stack: { value: unknown; path: string }[] = [{ value: root, path: label }];
  while (stack.length > 0) {
    const { value, path } = stack.pop()!;
    if (value === null || typeof value !== 'object') continue;
    if (found.has(value)) continue;
    found.set(value, path);
    if (Array.isArray(value)) {
      value.forEach((child, i) => stack.push({ value: child, path: `${path}[${i}]` }));
      continue;
    }
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      stack.push({ value: child, path: `${path}.${key}` });
    }
  }
  return found;
}

/** The paths of `view` whose object is also the live configuration's. */
function sharedWith(view: unknown, config: unknown): string[] {
  const live = reachable(config, 'config');
  return [...reachable(view, 'view')]
    .filter(([object]) => live.has(object))
    .map(([, path]) => path)
    .sort();
}

describe('B-39 — the view the browser gets holds none of the live configuration\u2019s objects', () => {
  beforeEach(() => install());

  it('shares no object at all with getConfig(), named by path', () => {
    expect(sharedWith(publicView(), getConfig())).toEqual([]);
  });

  /**
   * THE CONTROL. Without it every claim above passes over a comparison that
   * cannot see — the walk could be returning an empty map, or comparing by
   * value, and nothing would say so. Re-aliasing one section is the state the
   * product was in, so this is also the red the fix removed, put back by hand.
   */
  it('and the walk really can see a shared object, because re-aliasing one is reported', () => {
    const view = publicView() as Record<string, unknown>;
    view.console = getConfig().console;
    expect(sharedWith(view, getConfig())).toEqual(['view.console']);
  });

  it('examined the nested objects both arrays carry, so it did not pass over a stunted view', () => {
    const paths = [...reachable(publicView(), 'view').values()];
    expect(paths).toContain('view.ingestion.pull');
    expect(paths).toContain('view.ingestion.pull.sources[0]');
    expect(paths).toContain('view.inventory.entries[0]');
    expect(paths).toContain('view.inventory.entries[0].identifiers');
    // A floor on the walk itself: the view has nine sections and the two
    // arrays above, so a walk that read one level would be well under this.
    expect(paths.length).toBeGreaterThanOrEqual(16);
  });

  /**
   * THE OTHER DIRECTION. A view that shares nothing because it CARRIES
   * nothing would satisfy every claim above. These three sections are the ones
   * that travel whole, and `publicView`'s own comments say why they may: a
   * pull source names a credential and never holds one, and an inventory entry
   * is a folder path somebody typed. So they are asserted deep-equal to the
   * configuration and NOT the same object, together.
   */
  it('carries those three sections whole, deep-equal to the configuration and not the same object', () => {
    const view = publicView();
    const c = getConfig();
    for (const section of ['ingestion', 'console', 'inventory'] as const) {
      expect(view[section]).toEqual(c[section]);
      expect(view[section]).not.toBe(c[section]);
    }
    expect(view.ingestion.pull.sources).toHaveLength(1);
    expect(view.inventory.entries).toHaveLength(1);
  });

  /**
   * The defect as an operator would have met it, had a reader ever mutated the
   * view: the engine reads `console.refreshSeconds` and the poller reads
   * `ingestion.pull.batchSize` off the cached object.
   */
  it('cannot be used to change what the engine and the poller read', () => {
    const view = publicView();
    view.console.refreshSeconds = 9999;
    view.ingestion.pull.batchSize = 7;
    view.inventory.entries.push({ service: 'x', identifiers: ['y'], repository: '/z' });

    expect(getConfig().console.refreshSeconds).toBe(20);
    expect(getConfig().ingestion.pull.batchSize).toBe(100);
    expect(getConfig().inventory.entries).toHaveLength(1);
  });

  /**
   * The copy must not change what leaves. `database.password` is set to
   * `undefined` rather than omitted, so a "copy" made by a JSON round-trip
   * would drop that own key — a different object, not a copy of this one — and
   * `JSON.stringify` is what the route actually sends either way.
   */
  it('puts exactly the same bytes on the wire as the view it copies', () => {
    const view = publicView();
    expect(JSON.stringify(publicView())).toBe(JSON.stringify(view));
    expect(Object.prototype.hasOwnProperty.call(view.database, 'password')).toBe(true);
    expect(view.database.password).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain('"password"');
  });

  /**
   * Two calls are two copies. One shared object between them is the same
   * defect with the configuration one step further away: a caller that mutates
   * the first view would be changing the second.
   */
  it('hands every caller its own copy', () => {
    const first = publicView();
    const second = publicView();
    expect(sharedWith(first, second)).toEqual([]);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});
