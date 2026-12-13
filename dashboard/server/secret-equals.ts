/**
 * Comparing a caller-supplied secret against the one this installation stores.
 *
 * ============================================================================
 * WHY THIS IS A MODULE AND NOT A LINE IN EACH DOOR
 *
 * There are exactly two such comparisons, both reachable by anything that can
 * open a socket to this console and neither behind the human lock: the
 * ingestion endpoint's shared secret (`webhook.ts`) and the MCP endpoint's
 * bearer token (`assistant/mcp.ts`). They were written separately, as two
 * spellings of one rule, and they had already drifted — the MCP one returned
 * on a length mismatch with no comparison at all, under a comment claiming
 * "the same discipline as the console password and the ingestion secret",
 * which is the one thing it was not.
 *
 * Two spellings of one number is how the two start disagreeing, and
 * `secret-equals.test.ts` keeps it one by SUBTRACTION: nothing under `server/`
 * may call `timingSafeEqual` except this module and its written exemption. A
 * rule stated as a list of the doors that exist today goes stale in silence on
 * the day somebody writes a third.
 *
 * ============================================================================
 * WHAT IT DOES, AND WHAT IT DOES NOT ACHIEVE
 *
 * `timingSafeEqual` compares equal-length buffers in constant time, and
 * REFUSES unequal ones — so the length check cannot be the comparison itself,
 * and a bare `return false` there makes a wrong-length secret cheaper to
 * refuse than a right-length one. That difference is the stored secret's
 * LENGTH, which is the operator's own whenever it came from `.env`,
 * `MENATER_MCP_TOKEN` or a settings write rather than from `randomBytes(32)`.
 *
 * So the mismatch branch performs one comparison of the stored secret against
 * ITSELF: same width, same work, result discarded. Measured on Node 22.23.5,
 * paired and interleaved trials of 300,000 calls, reporting how often the
 * equal-length arm was the slower one — a delta whose SIGN flips between runs
 * is below the instrument's resolution and is not a finding:
 *
 *   stored secret   bare `return false`      with the equalising comparison
 *   64 chars        55.9 ns  (15/15 trials)  20.1 ns  (15/15 trials)
 *   40 chars        38.6 ns  (15/15)         16.7 ns  (15/15)
 *   12 chars        17.8 ns  (14/15)          8.1 ns  (14/15)
 *
 * About 2.3x, and NOT to zero. `Buffer.from(received)` costs what the caller's
 * own string costs and nothing here can refund that, so this function is not
 * constant-time with respect to the length and does not claim to be — the
 * sentence it replaces claimed a "fixed-size digest of the length" that no
 * version of this code has ever computed.
 *
 * The honest size of the residue: tens of nanoseconds, against HTTP handling
 * in the tens of microseconds and network jitter far above that. This is
 * hygiene rather than a live hole. The reason to keep it is that the rule is
 * what survives a future caller, not today's estimate of what is exploitable.
 *
 * ============================================================================
 * WHO IS NOT A CALLER
 *
 * `verifyPassword` in `config.ts` compares two 64-byte scrypt outputs. Their
 * widths are fixed by the derivation, so the lengths cannot differ whatever
 * the password was, and equalising work there would be a guard for a state
 * that cannot occur — the dead code that looks load-bearing this project
 * refuses. It keeps its own comparison, and the sweep names it as an exemption
 * with that reason.
 * ============================================================================
 */

import { timingSafeEqual } from 'node:crypto';

/**
 * Whether `received` is the secret we hold.
 *
 * FAIL-CLOSED ON AN EMPTY STORED SECRET. Two empty strings are byte-identical,
 * so without this an unconfigured door would authenticate a caller sending
 * nothing — "no authentication configured" read as "no authentication
 * required", which is the trap the ingestion endpoint is built around. Both of
 * today's callers already refuse an empty secret earlier and more loudly, with
 * a sentence saying the door is closed; this is the floor under the caller
 * nobody has written yet.
 */
export function secretEquals(expected: string, received: string): boolean {
  if (expected === '') return false;

  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received, 'utf8');

  if (a.length !== b.length) {
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}
