# MENATER — AI SOC Mini

An LLM-driven SOC triage pipeline with a secure agentic architecture
(guardrails, human-in-the-loop, shadow mode), and its console — which also
hosts **VulnPipe**, the code vulnerability analysis. Two halves, one interface:
the SOC handles what **has happened**, VulnPipe what **is about to**.

**Write everything in English** — code, comments, docs, user-facing strings,
PR titles and bodies. (The one exception: the nightly routine's Discord summary
is in French.)

This file is loaded into every session, so it stays short (D17). It holds the
rules, the map and the commands. The detail lives where it is needed:

| Need | Read |
|---|---|
| What to work on, and in what order | `docs/DEVELOPMENT-PLAN.md` (phases, gates, *Next concrete action*) and `docs/BACKLOG.md` |
| Why something is the way it is | `DECISIONS.md` — never reopen a decision silently |
| What this product defends against, and what it does NOT | `docs/threat-model.md` — threat → control → test, checked by `server/threat-model.test.ts`; its § 5 is the uncovered list |
| How a feature works (console tabs, assistant, ingestion, Lookup, MCP, themes, Docker, CI, settings) | `docs/architecture.md` — read the section for the area you touch |
| What already went wrong here | `docs/traps.md` — **grep it** for the module / keyword before you change an area |
| Screens | `CLARITY.md` (method, authoritative) and `DESIGN.md` (look) |
| What previous nights did and ruled out | `docs/nightly-log/README.md` (index) and the last files |
| The code-analysis service | `VulnPipe/CLAUDE.md` (loaded when you work there) |
| Rules scoped to a part of the tree | `.claude/rules/*.md` (loaded when matching files are read) |

`docs/archive/ROADMAP-detail.md` is the frozen 6,000-line roadmap: code
comments citing "ROADMAP § n" mean that file. Do not add to it.

## Deployment — Docker is the normal mode

```bash
cp .env.example .env          # fill in the two passwords
docker compose up -d --build  # → http://localhost:4400
```

`npm run dev` is **development** only (hot reload; assumes Node, an existing
Postgres and an applied schema). Three containers: `postgres`, `console`
(interface + API + workflow engine), `vulnpipe`. Nothing else.

## Stack and architecture

- **Console** — `dashboard/`: Vite + React + TypeScript; a Node API with **one
  production dependency (`pg`)**; the workflow engine in
  `dashboard/server/engine/`; the VulnPipe section in `dashboard/src/vulnpipe/`.
- **Postgres** — run journal, hash-chained audit, dedup, tuning rules, case
  triage, investigation notes (append-only); schema in
  `sql/`, applied on the first start only. Pipeline variables are NOT in
  Postgres: `config.json`, re-read on every run by `runtime.ts`.
- **VulnPipe** — `VulnPipe/`, separate service on port 4319 (tree-sitter, LLM,
  arbitration), relayed by `dashboard/server/vulnpipe.ts`.
- **OpenRouter** for the triage decision; **Slack / Discord** for notifications.

**MENATER runs its own pipeline; there is no third party.** Six TypeScript
workflows, executed in-process, communicating by sub-workflow calls with strict
JSON payloads; the console reads what they did from `soc_run` / `soc_run_step`
(`server/engine/cases.ts`).

```
01-ingestion → 02-enrichment → 03-ai-decision → 04-action-routing → 05-audit-log
                                                                      ↑
                                06-error-handler ─────────────────────┘
```

06 is called from error branches only, never in the normal sequence.
`04-action-routing` suspends on `attente` for `approval.timeoutMinutes`;
`server/engine/scheduler.ts` is the clock, and expiry takes the `timeout` port
(escalate, execute nothing) — **never `main`**. The console reads **exact node
ids** (`NODE_CONTRACT` in `cases.ts`): renaming a node blinds it. After any
workflow change: Health tab → *Test connectivity*.

## Rules

### Design

- Every workflow has a fixed input and output schema, and they are **typed**
  (`server/engine/transforms/domain.ts`).
- **No irreversible action** is triggered without explicit human approval. The
  action catalogue is closed: `isolate_host_temporary` (with a TTL and
  auto-revert), `ticket`, `escalate`, `auto_close`. Nothing else is
  implementable, **not even behind an approval** — and no tuning rule can reach
  it.
- The LLM runs in `shadow_mode: true` by default until the false-positive rate
  has been measured over at least 50 alerts. **The default is fail-safe: missing
  configuration cannot enable execution.**
- **Every external-call node has a wired `error` branch, and none of them is
  retried.** The engine reads no per-node retry policy — see `docs/traps.md`
  for the field that claimed otherwise for its whole life. What decides what may be
  replayed is `NODE_EFFECTS`: a `pure` or `read` step interrupted by a crash is
  re-run, a `write` never is (`IndeterminateError`). Checked by
  `server/engine/replay-policy.test.ts`, and by the per-workflow assertion that
  every non-`pure` node has an `error` port wired. Whether the engine SHOULD
  retry is backlog `B-ENG1`; the answer is not uniform, because the nodes worth
  retrying are exactly the `read` ones.
- Never throw a silent error: every failure branch must log, notify, or both.
- **Silence is never consent**: an approval timeout executes nothing.
- **Never fill a gap with a default.** Missing data = shown as missing.
  Rejecting an alert because a field is absent is the same mistake in its
  harshest form: it replaces the alert with nothing.

### The alert contract — two tiers

- **Identity** (`alert_id`, `rule_name`, `severity`, `timestamp`, `raw_log`) is
  required. Missing means rejected, and the rejection names the fields.
- **Observables** (`source_ip`, `dest_ip`, `user`, `host`, `process`,
  `file_path`, `url`) are optional. Absent stays absent — `null`, never `''`,
  and never invented. Most real detections carry no destination address.
- **Extensions** keeps every unmapped vendor field, whole.

Consequence to hold onto: `isolate_host_temporary` **refuses to run when it has
no host to name** (`isolationTarget()` in `domain.ts`). An action whose target
is unknown is not an action.

### Measurement

Two distinct rates, never conflated:

- `ai_false_positive_verdict_rate` — the share of alerts classed as false
  positives. A measure of **distribution**, not of correctness.
- `human_disagreement_rate` — the share of decisions put to a human that they
  **rejected**. The only false-positive proxy observable without ground truth.
  **This is the one** that gates leaving shadow mode.


## Trap families — the rules this project paid for

`docs/traps.md` holds ~150 measured rows. They come back in a few shapes; check
your diff against each before you open a PR.

1. **A failure must never look like a success.** No `catch` that returns
   green, empty, `null` or `{}` for a state it did not observe. Unread ≠ empty,
   refused ≠ absent, skipped ≠ clean. `clean` needs a source that ANSWERED.
2. **A sentence must not be reachable from a state it does not describe.**
   Error text names the real cause (`describePgError`, `describeFetchError`;
   `pg` errors can have an EMPTY message, `fetch` says only "fetch failed").
3. **The mirror of a rule is not the rule.** A fix in one module/half/branch
   has neighbours with the same shape: grep the other callers, the sibling
   branches, the other half (`VulnPipe/` vs `dashboard/`).
4. **Write the subtraction, not the list.** Guards over "every X except …",
   asserted in both directions, with a floor on what was examined — a sweep
   that finds nothing must not pass.
5. **Tests must provoke the failure, never borrow it** from the machine (UID,
   DNS, a closed port, the developer's `config.json`). Count WORK, never
   milliseconds. A test that never went red proves nothing; run mutations, and
   distrust a harness until its control matches.
6. **Fixtures in the reader's vocabulary hide wiring bugs.** Drive the real
   workflows through the real engine (`pipeline-to-case.test.ts`), and drive
   the state where the bug lives (shadow mode is the default; many bugs are
   live-mode only).
7. **Untrusted text stays untrusted.** Logs, enrichment, repository code and
   anything derived from them travel fenced with a per-request nonce
   (`assistant/sanitize.ts`, `VulnPipe/src/shared/untrusted.ts`); invariant
   prompt text first and argument-free (cache), volatile after.
8. **Outbound and inbound are bounded.** Body caps (`readBody`, `readCapped`),
   depth caps, batch caps, no cross-host redirect with a credential
   (`fetchWithDeadline`), closed address catalogues.
9. **A display value is not an input** (`'—'`, short labels, re-cased text).
10. **CSS specificity:** a bare modifier class (0,1,0) loses to `.soc-field
    span` / `.soc-panel h2` (0,1,1) — name the element or the parent. Check a
    class name is free before writing it. No hardcoded colour (six themes).
11. **Runtime:** no TypeScript parameter properties (the service runs under
    `node --experimental-strip-types`); `pg` returns `bigint` as a string.

A new trap is a new row at the bottom of `docs/traps.md`. If it is a new
FAMILY, add one line here.

## Commands

```bash
# Development (from dashboard/)
npm install
npm run dev            # console API (4400) + VulnPipe (4319) + interface (5174)
npm run typecheck
npm test               # ~2350 tests, 1 skipped (pg half; CI sets MENATER_TEST_PG)
npm run build
npm run smoke          # ten screens of dist/ in Chromium (needs playwright on
                       # NODE_PATH; CI job `smoke`, never in npm test — D19)

# VulnPipe (from VulnPipe/)
npm test               # ~587 tests
npm run qa             # QA + stress pass, 36 checks

# Docker
docker compose logs -f console
docker compose down    # volumes survive; `down -v` erases the database
```

CI (`.github/workflows/ci.yml`) runs `npm ci`, typecheck, suites and build on
both halves, the console against a real Postgres 16; `automerge.yml` merges an
owner PR on green unless it carries the `hold` label. Use `npm ci`, never
`npm install`, when you are not changing dependencies.

## How work is done here

- Every change starts from `docs/BACKLOG.md` (add the row first if it is new)
  and ends with its record: backlog line ticked, `CHANGELOG.md` line, a
  `DECISIONS.md` row if it decided something, `docs/traps.md` row if it found a
  trap, and the *Next concrete action* of `docs/DEVELOPMENT-PLAN.md` updated.
- Test first for a fix: red, then green. Never weaken, skip or delete a test to
  pass.
- Never speculate about code you have not opened; never invent a third-party
  API shape — probe it, paste the real output, delete the probe.
- Stay minimal: no refactor around a fix, no abstraction for one use.
- No secrets anywhere; a new environment variable goes into `.env.example`
  with an empty value.
- The nightly routine follows `NIGHTLY.md`.
