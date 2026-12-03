/**
 * Is this address on the Internet?
 *
 * ============================================================================
 * WHY THERE IS ONE OF THESE
 *
 * Because there were two, and they disagreed. The answer decides whether a
 * third-party reputation service is DIALLED with the address — on the Lookup
 * tab when somebody pastes a value, and in `02-Enrichment` on every alert that
 * carries a source address — and it travels on into the triage prompt, where
 * rule 3 of `DECISION_SYSTEM` tells the model that an internal source having
 * no public reputation data is expected and must not be read as "clean".
 *
 * So a wrong answer here spends a quota, puts an internal address in somebody
 * else's access log, and hands the model a wrong fact about the alert it is
 * judging. Measured, before this file existed:
 *
 *   `fe81::1`           read as routable, and AbuseIPDB, Shodan and VirusTotal
 *                       were all dialled with it. `fe80::1` was skipped. The
 *                       declared range is `fe80::/10`, which runs to `febf`;
 *                       the test for it was the STRING `fe80:`, i.e. one /16
 *                       of the sixteen.
 *   `0:0:0:0:0:0:0:1`   the same three dialled: the loopback test was `::1$`.
 *   `::ffff:10.0.0.5`   the same three dialled, with an RFC 1918 address in the
 *                       URL. That is the notation a dual-stack socket writes,
 *                       so it is the notation a log carries.
 *   every private IPv6  routable to `02-Enrichment`, whose table had NO IPv6
 *                       ranges at all.
 *   `0.0.0.0`           private to one of the two and routable to the other.
 *
 * ============================================================================
 * A PREFIX TEST IS NOT A RANGE TEST
 *
 * That is the whole shape of the defect above, and it is why this file does not
 * hold a regex. `fc00::/7` and `fe80::/10` are RANGES whose first group runs
 * `fc00`–`fdff` and `fe80`–`febf`; no string prefix spells either. `BlockList`
 * is `node:net`, so it is the platform rather than a dependency — the console
 * API still has exactly one — and it does the prefix arithmetic, the zone
 * index and the IPv4-mapped form itself. Probed on Node 22.23.5 against the
 * table below:
 *
 *   check('fe80::1')  true    check('fe81::1')        true   check('febf::1') true
 *   check('fe00::1')  false   check('fec0::1')        false
 *   check('fc00::1')  true    check('fdff::1')        true   check('fc::1')   false
 *   check('::ffff:10.0.0.5')  true   ← resolved against the IPv4 rules
 *   check('::ffff:8.8.8.8')   false  ← and not merely by the `::` prefix
 *   check('fe80::1%eth0')     true    check('0177.0.0.1')  false (no throw)
 *
 * `fc::1` is `0x00fc`, which is in `0000::/8` and not in `fc00::/7`. The regex
 * this replaces called it private, by the same accident that made it miss
 * fifteen sixteenths of the link-local range.
 *
 * ============================================================================
 * WHAT IS IN THE SET, AND WHAT IS A DECISION
 *
 * Exactly what the product already declares: RFC 1918, loopback, this-network,
 * link-local, and the IPv6 equivalents. The Guide says "A 10.x, 192.168.x,
 * 127.x or link-local address is not on the Internet"; the sentence a provider
 * gives back says "RFC 1918, loopback or link-local". Nothing here widens that.
 *
 * Deliberately NOT in it, because adding one changes what this console refuses
 * to look up and that is a product call rather than a repair: CGNAT
 * (`100.64.0.0/10`), the benchmark and documentation ranges, the deprecated
 * site-local `fec0::/10` (RFC 3879), and multicast. `address.test.ts` asserts
 * each of those is routable, so adding one is a deliberate edit to two files.
 *
 * ============================================================================
 * NOT AN ADDRESS IS NOT PRIVATE, AND THE THIRD STATE IS THE CALLER'S
 *
 * This answers about an address literal. Both callers already have a third
 * state and they mean DIFFERENT things by it — the Lookup's `null` is "the
 * question does not apply to this value", the pipeline's is "the alert carried
 * no address" — so neither can be expressed here without one of them becoming
 * a sentence reachable from a state it does not describe.
 * ============================================================================
 */

import { BlockList, isIP } from 'node:net';

const NOT_ON_THE_INTERNET = new BlockList();

// RFC 1918.
NOT_ON_THE_INTERNET.addSubnet('10.0.0.0', 8, 'ipv4');
NOT_ON_THE_INTERNET.addSubnet('172.16.0.0', 12, 'ipv4');
NOT_ON_THE_INTERNET.addSubnet('192.168.0.0', 16, 'ipv4');
// Loopback, this-network, link-local.
NOT_ON_THE_INTERNET.addSubnet('127.0.0.0', 8, 'ipv4');
NOT_ON_THE_INTERNET.addSubnet('0.0.0.0', 8, 'ipv4');
NOT_ON_THE_INTERNET.addSubnet('169.254.0.0', 16, 'ipv4');
// The IPv6 equivalents: unique local is the RFC 1918 answer, and the two
// single addresses are the counterparts of `127.0.0.1` and `0.0.0.0`.
NOT_ON_THE_INTERNET.addSubnet('fc00::', 7, 'ipv6');
NOT_ON_THE_INTERNET.addSubnet('fe80::', 10, 'ipv6');
NOT_ON_THE_INTERNET.addAddress('::1', 'ipv6');
NOT_ON_THE_INTERNET.addAddress('::', 'ipv6');

/**
 * `true` when `value` is an address a reputation service cannot answer about.
 *
 * `false` for a routable address AND for anything that is not an address: see
 * the note above on the third state.
 */
export function isPrivateAddress(value: string): boolean {
  // `check` takes the family, and answers `false` when it is given the other
  // one — so the family is read first rather than guessed from the text.
  const family = isIP(value);
  if (family === 0) return false;
  return NOT_ON_THE_INTERNET.check(value, family === 4 ? 'ipv4' : 'ipv6');
}
