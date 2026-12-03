/**
 * One question — is this address on the Internet? — asked in two places.
 *
 * ============================================================================
 * WHAT THESE PROTECT, AND WHY NOTHING COULD SEE IT
 *
 * The answer decides two things: whether a third-party reputation service is
 * DIALLED with the address, and what the triage prompt tells the model about
 * the source. There were two implementations of it and they disagreed, and the
 * IPv6 half of each was wrong — the pipeline's had no IPv6 ranges at all.
 *
 * Measured before anything was written, on the real catalogue and the real
 * transform:
 *
 *   `fe81::1`            Lookup tab: routable. AbuseIPDB, Shodan and
 *                        VirusTotal all DIALLED, with the address in the URL.
 *                        `fe80::1`, one /16 away, is correctly skipped — the
 *                        declared range is `fe80::/10`, which runs to `febf`,
 *                        and the test was the string `fe80:`.
 *   `0:0:0:0:0:0:0:1`    the same three dialled. Loopback written out longhand;
 *                        the test for it was `::1$`, an exact string.
 *   `::ffff:10.0.0.5`    the same three dialled, with an RFC 1918 address in
 *                        the URL. It is the form a dual-stack socket produces,
 *                        so it is the form an operator pastes out of a log.
 *   `fe80::1` (pipeline) `source_ip_is_private: false` → Shodan and AbuseIPDB
 *                        dialled on EVERY alert carrying it, automatically,
 *                        and `<enrichment_status>` tells the model the source
 *                        is external — against rule 3 of `DECISION_SYSTEM`,
 *                        which exists to stop exactly that reading.
 *   `0.0.0.0`            private on one path and routable on the other.
 *
 * No existing test could see any of it: every assertion on either half used
 * IPv4 only, so both tables were covered precisely where they agreed.
 *
 * ============================================================================
 * THE AGREEMENT IS A CLAIM, NOT A COINCIDENCE
 *
 * `agrees on every address, because there is one reader` is the claim that
 * matters: it pins the two surfaces together rather than pinning two lists of
 * values, so an edit to one of them fails here. The values are pinned too, in
 * `the set this console calls private`, because an agreement between two wrong
 * answers is also an agreement.
 *
 * The third state is NOT part of that agreement and the table says why: the
 * Lookup's `null` means "the question does not apply to this value", the
 * pipeline's means "the alert carried no address". Both are right, and they are
 * not the same fact — so the agreement is asserted over the values `detect`
 * classifies AS an address, which is the population the question is about.
 * ============================================================================
 */

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { isPrivateAddress } from './address.ts';
import { detect } from './intel/observables.ts';
import { PROVIDERS } from './intel/providers.ts';
import { guardEnrichmentPayload } from './engine/transforms/enrichment.ts';
import { buildRegistry } from './engine/transforms/registry.ts';
import type { EnrichedAlert } from './engine/transforms/domain.ts';

const SERVER = dirname(fileURLToPath(import.meta.url));

/**
 * The declared set, address by address.
 *
 * `observables.ts` said "RFC 1918, loopback, link-local, and the IPv6
 * equivalents", `enrichment.ts` said the same in French, the Guide says "A
 * 10.x, 192.168.x, 127.x or link-local address is not on the Internet", and
 * the sentence a provider gives back says "RFC 1918, loopback or link-local".
 * This is that set and nothing more.
 */
const PRIVATE: ReadonlyArray<readonly [string, string]> = [
  ['10.0.0.5', 'RFC 1918 10/8'],
  ['172.16.0.1', 'RFC 1918 172.16/12, first'],
  ['172.31.255.255', 'RFC 1918 172.16/12, last'],
  ['192.168.1.5', 'RFC 1918 192.168/16'],
  ['127.0.0.1', 'loopback'],
  ['0.0.0.0', 'this network'],
  ['169.254.1.1', 'IPv4 link-local'],
  ['::1', 'IPv6 loopback'],
  ['0:0:0:0:0:0:0:1', 'IPv6 loopback, longhand'],
  ['::', 'IPv6 unspecified'],
  ['fe80::1', 'fe80::/10, first /16'],
  ['fe81::1', 'fe80::/10, second /16'],
  ['fe9f::1', 'fe80::/10, middle'],
  ['febf::1', 'fe80::/10, last /16'],
  ['fe80::1%eth0', 'link-local with a zone index'],
  ['fc00::1', 'fc00::/7, first'],
  ['fd12:3456::1', 'fc00::/7, the half anybody actually uses'],
  ['fdff::1', 'fc00::/7, last'],
  ['::ffff:10.0.0.5', 'RFC 1918, IPv4-mapped'],
  ['::ffff:127.0.0.1', 'loopback, IPv4-mapped'],
  ['::ffff:192.168.1.5', 'RFC 1918, IPv4-mapped'],
];

/**
 * Routable, and the three at the bottom are the DECISION rather than the rule.
 *
 * CGNAT (`100.64.0.0/10`), the deprecated site-local range (`fec0::/10`,
 * RFC 3879) and multicast are not on the Internet either, and they are not in
 * the declared set. Widening it changes what this console refuses to look up,
 * which is a product call; these three say so out loud, so that adding one is
 * a deliberate edit to this list.
 */
const ROUTABLE: ReadonlyArray<readonly [string, string]> = [
  ['8.8.8.8', 'public IPv4'],
  ['172.32.0.1', 'just past RFC 1918 172.16/12'],
  ['2001:4860:4860::8888', 'public IPv6'],
  ['fe00::1', 'just below fe80::/10'],
  ['fc::1', '0x00fc, i.e. 0000::/8 — NOT fc00::/7'],
  ['::ffff:8.8.8.8', 'public IPv4, mapped'],
  ['100.64.0.1', 'CGNAT — not in the declared set'],
  ['fec0::1', 'deprecated site-local — not in the declared set'],
  ['ff02::1', 'multicast — not in the declared set'],
];

const ALERT = {
  alert_id: 'A-1', rule_name: 'Rule', severity: 'high',
  timestamp: '2026-12-03T00:00:00.000Z', raw_log: 'nothing in particular',
};

const guardFor = (sourceIp: string) =>
  guardEnrichmentPayload({ ...ALERT, source_ip: sourceIp });

/** What the provider catalogue would do with one looked-up value. */
function plans(value: string): Array<{ id: string; call: boolean; reason: string }> {
  const o = detect(value);
  const out: Array<{ id: string; call: boolean; reason: string }> = [];
  for (const p of PROVIDERS) {
    if (!p.kinds.includes(o.kind)) continue;
    // A key for every provider that wants one: a skip for a MISSING key would
    // hide the skip this file is about.
    const plan = p.plan(o, 'key-for-the-test');
    out.push({ id: p.id, call: plan.call, reason: plan.call ? plan.url : plan.reason });
  }
  return out;
}

/** 02's assembly, wired the way the graph wires it. */
function assembled(sourceIp: string): EnrichedAlert {
  const registry = buildRegistry({
    now: () => new Date('2026-12-03T00:00:00.000Z'),
    resumeUrl: (runId: string) => `https://console.test/?run=${runId}`,
  });
  const answered = { status: 'ok', source: 'x', data: {} };
  return registry.get('assembleEnriched')!(
    {
      guard: guardFor(sourceIp),
      shodan: answered, abuseipdb: answered, virustotal: answered,
    },
    new Map(),
    { runId: 'r-1' },
  ) as EnrichedAlert;
}

describe('the set this console calls private', () => {
  it('holds every form of the declared ranges', () => {
    const wrong = PRIVATE.filter(([v]) => !isPrivateAddress(v)).map(([v, why]) => `${v} (${why})`);
    expect(wrong, 'declared private and read as routable').toEqual([]);
  });

  it('holds nothing else, including the three a human has to decide about', () => {
    const wrong = ROUTABLE.filter(([v]) => isPrivateAddress(v)).map(([v, why]) => `${v} (${why})`);
    expect(wrong, 'routable and read as private').toEqual([]);
  });

  it('answers about an address, so a value that is not one is not private', () => {
    // The caller owns the third state, and the two callers mean different
    // things by it. This function only ever answers about a literal.
    for (const v of ['', 'evil.com', 'hello', '10.0.0.5 ', '0177.0.0.1', '192.168.1.300']) {
      expect(isPrivateAddress(v), v).toBe(false);
    }
  });
});

describe('the manual lookup', () => {
  it('reports the whole declared set as private', () => {
    const wrong = PRIVATE
      .filter(([v]) => detect(v).private_address !== true)
      .map(([v, why]) => `${v} (${why}) → ${String(detect(v).private_address)}`);
    expect(wrong, 'detect() calls a private address routable').toEqual([]);
  });

  it('does not dial a single provider with an address that is not on the Internet', () => {
    // The leak claim. `fe80::1` was already skipped; the four below were
    // DIALLED at AbuseIPDB, Shodan and VirusTotal, with the address in the URL.
    for (const v of ['fe81::1', '0:0:0:0:0:0:0:1', '::ffff:10.0.0.5', '::ffff:127.0.0.1']) {
      const called = plans(v).filter((p) => p.call);
      expect(called.map((p) => p.id), `providers dialled with ${v}`).toEqual([]);
      expect(plans(v).length, `${v} reaches no provider at all`).toBeGreaterThan(0);
    }
  });

  it('still dials for a routable address', () => {
    // The boundary: refusing everything would satisfy the claim above.
    expect(plans('8.8.8.8').some((p) => p.call)).toBe(true);
    expect(plans('2001:4860:4860::8888').some((p) => p.call)).toBe(true);
  });

  it('keeps "the question does not apply" as its own state', () => {
    expect(detect('evil.com').private_address).toBeNull();
    expect(detect('hello').private_address).toBeNull();
  });
});

describe('the pipeline guard', () => {
  it('reports the whole declared set as private', () => {
    const wrong = PRIVATE
      .filter(([v]) => guardFor(v).source_ip_is_private !== true)
      .map(([v, why]) => `${v} (${why}) → ${String(guardFor(v).source_ip_is_private)}`);
    expect(wrong, 'an internal source address read as external').toEqual([]);
  });

  it('skips the two reputation sources rather than asking about an internal machine', () => {
    for (const v of ['fe80::1', 'fe81::1', '::1', 'fd12:3456::1', '0.0.0.0']) {
      const e = assembled(v);
      expect(e.enrichment.shodan.status, `shodan on ${v}`).toBe('skipped');
      expect(e.enrichment.abuseipdb.status, `abuseipdb on ${v}`).toBe('skipped');
      // `skipped` must not degrade: there was no question to ask.
      expect(e.enrichment_meta.degraded, `degraded on ${v}`).toBe(false);
    }
  });

  it('still asks about a routable source address', () => {
    const e = assembled('8.8.8.8');
    expect(e.enrichment.shodan.status).toBe('ok');
    expect(e.enrichment.abuseipdb.status).toBe('ok');
  });

  it('tells the model the source is internal, which is what rule 3 is about', () => {
    expect(assembled('fe80::1').enrichment_meta.source_ip_is_private).toBe(true);
    expect(assembled('8.8.8.8').enrichment_meta.source_ip_is_private).toBe(false);
  });

  it('keeps "the alert carried no address" as its own state', () => {
    expect(guardEnrichmentPayload(ALERT).source_ip_is_private).toBeNull();
    expect(guardEnrichmentPayload({ ...ALERT, source_ip: '' }).source_ip_is_private).toBeNull();
  });
});

describe('the two surfaces', () => {
  it('agree on every address, because there is one reader', () => {
    const disagree: string[] = [];
    for (const [v] of [...PRIVATE, ...ROUTABLE]) {
      const o = detect(v);
      // Only the population the question is about: see the header on the two
      // meanings of `null`.
      if (o.kind !== 'ipv4' && o.kind !== 'ipv6') continue;
      const mine = guardFor(v).source_ip_is_private;
      if (o.private_address !== mine) {
        disagree.push(`${v}: lookup=${String(o.private_address)} pipeline=${String(mine)}`);
      }
    }
    expect(disagree, 'one rule, two answers').toEqual([]);
  });
});

// --- The subtraction ---------------------------------------------------------------

/** Every non-test `.ts` under `server/`, `address.ts` excepted. */
function corpus(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) corpus(path, out);
    else if (/\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) out.push(path);
  }
  return out;
}

/**
 * A file's text with `\` removed, and nothing else removed.
 *
 * The de-escaping is the step that would otherwise have shipped a ruler
 * reading zero: a range inside a regex is written `192\\.168\\.`, so the needle
 * `192.168` finds NOTHING in either of the two tables this file was written
 * about. Measured on unmodified code — without it the sweep reported no table
 * at all, which is the answer it was hoping for.
 *
 * Comments and string literals are deliberately NOT excluded, and both halves
 * of that are measured. Nothing under `server/` names one of the four needles
 * in prose (the tuning rules' CIDR operator names `10.0.0.0/24` in a comment
 * and in a template value, which is why that is not one of them), so a
 * stripper would be a line no mutation could kill. And excluding STRINGS would
 * blind the rule to a table written as `addSubnet('192.168.0.0', 16)` — the
 * form the fix itself uses — i.e. it would be a sweep that cannot see the
 * shape it exists to find.
 */
function searchable(source: string): string {
  return source.replace(/\\/g, '');
}

/**
 * The pieces no table of the DECLARED set can be written without.
 *
 * RFC 1918 needs `192.168`, link-local needs `169.254` or `fe80`, unique local
 * needs `fc00`. They catch both spellings — a regex, once the `\` are gone, and
 * a CIDR — which is what lets the rule survive the change it ships with.
 */
const NEEDLES = ['169.254', '192.168', 'fe80', 'fc00'];

/**
 * What was EXAMINED travels with the answer, and it is asserted exactly.
 *
 * The first version returned the tables alone and kept its floor on
 * `corpus()`. Mutation said that was not enough: an exemption widened to every
 * file left the rule GREEN, because the floor counted the files on disk rather
 * than the files this sweep opened. It is the same hole the catalogue-read
 * sweep records, and the same fix.
 */
function sweep(): { examined: number; tables: string[] } {
  const tables: string[] = [];
  let examined = 0;
  for (const file of corpus(SERVER)) {
    if (file === join(SERVER, 'address.ts')) continue;
    examined += 1;
    const code = searchable(readFileSync(file, 'utf8'));
    const hits = NEEDLES.filter((n) => code.includes(n));
    if (hits.length > 0) tables.push(`${relative(SERVER, file)} — ${hits.join(', ')}`);
  }
  return { examined, tables };
}

describe('one table, and it is the only one', () => {
  it('no other module under server/ names a private range', () => {
    expect(sweep().tables, 'a second private-range table').toEqual([]);
  });

  it('and the one that does still names them', () => {
    // Without this the rule above passes over a console that stopped deciding.
    const code = searchable(readFileSync(join(SERVER, 'address.ts'), 'utf8'));
    expect(NEEDLES.filter((n) => !code.includes(n)), 'the table lost a range').toEqual([]);
  });

  it('opened every module but the one it exempts', () => {
    // BOTH halves are load-bearing, and each has a mutation of its own: ONE
    // extra exemption is invisible to the floor and red on the equality; a
    // `corpus` that stops recursing is invisible to the equality — which is
    // computed against it — and red on the floor. A mutation that deleted the
    // equality survived on the floor alone, which is how they came to be
    // separated rather than one of them dropped.
    expect(sweep().examined).toBe(corpus(SERVER).length - 1);
    expect(sweep().examined, 'too few files for the absence to mean anything')
      .toBeGreaterThan(70);
  });

  it('sees a range written as a regex, which is how both of them were written', () => {
    // The claim about the INSTRUMENT, and the one step of it that would
    // otherwise have read zero. Both halves measured: over the raw text a
    // sweep for `192.168` found neither of the two tables, because both spelt
    // it `192\.168\.`.
    const asRegex = String.raw`const P = /^(10\.|192\.168\.|169\.254\.)/;`;
    expect(NEEDLES.filter((n) => searchable(asRegex).includes(n))).toEqual(['169.254', '192.168']);
    expect(NEEDLES.filter((n) => asRegex.includes(n))).toEqual([]);
  });
});
