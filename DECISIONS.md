# Decisions

Log of the decisions that shape MENATER. One row per decision; the full
reasoning lives where the row points. A decision is **reopened only by a new
row** that names the one it supersedes — never by editing an old one, and never
by a nightly run on its own (`NIGHTLY.md`: argue it in the PR, a human decides).

Dates: `historic` means the decision predates this log (2026-12-15) and its
history is in `docs/archive/ROADMAP-detail.md`.

| # | Date | Decision | Where | Status |
|---|---|---|---|---|
| D1 | historic | **Docker compose is the normal installation mode.** `npm run dev` is development only | `CLAUDE.md`, `docs/architecture.md` § Docker | Decided |
| D2 | historic | **MENATER runs its own pipeline**: six TypeScript workflows executed by the built-in engine (`dashboard/server/engine/`). No n8n, no third-party orchestrator | `docs/architecture.md` § 1, ROADMAP-detail § 4 bis | Decided |
| D3 | historic | **The console API has exactly one production dependency (`pg`).** VulnPipe stays a separate service (tree-sitter, LLM SDKs) | `CLAUDE.md` § Stack | Decided |
| D4 | historic | **Closed action catalogue**: `isolate_host_temporary` (TTL, auto-revert), `ticket`, `escalate`, `auto_close`. Nothing else, even behind an approval; no tuning rule can reach it | `CLAUDE.md` § Rules | Decided |
| D5 | historic | **Shadow mode by default, fail-safe**: missing configuration cannot enable execution. Leaving it is gated on `human_disagreement_rate` over ≥ 50 alerts | `CLAUDE.md` § Measurement | Decided |
| D6 | historic | **Silence is never consent**: an approval timeout escalates and executes nothing (`timeout` port, never `main`) | `CLAUDE.md` § Rules | Decided |
| D7 | historic | **Never fill a gap with a default**; two-tier alert contract (identity required, observables optional and `null` when absent, extensions kept whole) | `CLAUDE.md` § Alert contract | Decided |
| D8 | historic | **No external-call node is retried by the engine**; replay is decided by `NODE_EFFECTS` (`pure`/`read` re-run, `write` never) | `CLAUDE.md` § Rules, ROADMAP-detail § 7 | Decided — retry policy for `read` nodes is open (backlog `B-ENG1`) |
| D9 | historic | **English only**, everywhere in the repository; one-locale i18n catalogue kept to keep strings out of components. The Discord summary of the nightly routine is the one French text | `CLAUDE.md` § English only | Decided |
| D10 | historic | **The assistant and the MCP endpoint are read-only**: fourteen getters, no verb. Untrusted text fenced with a per-request nonce | `docs/architecture.md` § assistant | Decided |
| D11 | historic | **J0 (the two halves talk) outranks every other feature.** Links between halves always *offer*, never *act*: a human presses every button | ROADMAP-detail § 2 | Decided |
| D12 | historic | **Exact matching only in the service inventory**; an ambiguity is refused at save time | `docs/architecture.md` § J0.3 | Decided |
| D13 | historic | **The access lock protects access and identifies nobody**; approver identity is `console_self_declared` until S2.1 | `docs/architecture.md` § Settings | Decided — revisited by M3 |
| D14 | historic | **No browser notification of state on a timer, no persistence of assistant threads** (a fourth copy of alert content outside the audit chain) | `docs/architecture.md` § assistant | Decided |
| D15 | historic | **One nightly PR per night, one subject, auto-merged on green CI** (`automerge.yml`, which runs from the default branch and re-tests against the current `main`) | `NIGHTLY.md`, `docs/architecture.md` § CI | Decided |
| D16 | 2026-12-15 | **Adopt the professional SDLC pipeline** (same structure as Paratz): `docs/DEVELOPMENT-PLAN.md` (phases + exit gates + milestones M0–M4), `docs/BACKLOG.md` (the single reservoir of work), `docs/nightly-log/` (one file per night), `CHANGELOG.md`, this file. The 593 KB `ROADMAP.md` is frozen as `docs/archive/ROADMAP-detail.md` | `docs/DEVELOPMENT-PLAN.md` | Decided |
| D17 | 2026-12-15 | **`CLAUDE.md` stays short** (target < 250 lines): rules, commands, map. The traps table moved to `docs/traps.md`, the long-form product description to `docs/architecture.md`, area rules to `.claude/rules/` (loaded only when matching files are read) | `CLAUDE.md` | Decided |
| D18 | historic | **No `npm audit` in CI** (needs the network, a new upstream advisory would turn the suite red for a diff that did nothing). Advisories are handled on Sundays with a per-advisory floor in `lockfile.test.ts` | ROADMAP-detail § 7 | Decided — revisit before 1.0 |
| D19 | 2026-12-16 | **The browser end-to-end smoke is a separate command and a separate CI job, and Playwright is never a dependency of the console.** In `npm test` it would SKIP on a machine with no browser, which is how 33 assertions of this repository ran nowhere for months under green checks; in `package.json` its postinstall would charge a ~150 MB browser download to the typecheck job, the test job and every clone. It is resolved through `NODE_PATH`, as `site/check.cjs` already asks for, and refuses by name rather than skipping when it finds none. What it may treat as an allowed failure is **earned on a socket**: each backend is dialled directly first, and only one that refused buys an allowance, for its own prefix and its exact status | `dashboard/e2e/smoke.ts`, `dashboard/server/smoke-harness.test.ts`, `docs/nightly-log/2026-12-16.md` | Decided |
| D20 | 2026-12-17 | **A hole in the index is not a note about the index.** `RepoIndex.warnings` carries notes about what WAS indexed (an ambiguous class name, a partial parse) and a reader may show the first few of them; `RepoIndex.skipped` carries the files that contributed nothing, and **no cap may drop it** — `estimator.ts` showed three warnings, so the fourth skipped file was mentioned nowhere. Every reader of the notes is required by a subtraction sweep to read the gap too. **And `bufferSize` stays 32 kB**: raising it costs memory on every `parse` and changes what is DETECTED, so the number is a human's, while naming the limit is not | `VulnPipe/src/mcp-server/repo-index.ts`, `docs/nightly-log/2026-12-17.md` | Decided — the `bufferSize` number is open (`B-01`) |

