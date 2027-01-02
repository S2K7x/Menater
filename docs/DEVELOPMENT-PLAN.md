# MENATER development plan

The professional product / software development lifecycle (SDLC), applied to
MENATER. It is the same pipeline Paratz follows, adapted to a product that is
already far along: most of the early phases are **done**, and the work now is
to close the MVP, harden it, and walk it through alpha → beta → 1.0.

No calendar dates: we advance phase by phase, and **each phase has an exit
gate** — a checkable condition, not a feeling. A phase is `[done]` only when its
gate is met and the evidence is written down.

```
Phase 0   Idea                                   [done]
Phase 1   Discovery / research                   [done]   -> docs/archive/ROADMAP-detail.md § 1
Phase 2   Validation (feasibility, PoC)          [partial: real-model validation pending]
Phase 3   Product definition (PRD, MVP scope)    [done]   -> docs/PRD.md
Phase 4   Design (architecture, UX, threat model)[done]   -> docs/threat-model.md
Phase 5   Project setup (repo, CI, Docker)       [done]
Phase 6   Iterative build -> MVP (M1..M4)        [in progress: M1 met, M2 started]
Phase 7   Tests, QA & security (continuous)      [continuous]
Phase 8   Alpha -> Beta -> RC                    [next after M3]
Phase 9   Release 1.0                            [later]
Phase 10  Operations & monitoring                [later]
Phase 11  Maintenance (continuous)               [continuous]
Phase 12  Evolution / scale (A, E)               [later]
Phase 13  End of life                            [n/a]
            ↺ feedback from 10–12 feeds the backlog and restarts 3–7
```

The pipeline is **not linear**: Phases 7 and 11 run on every night, whatever
milestone is in progress (see `NIGHTLY.md`, the weekly themes).

---

## Phase 0 — Idea [done]

> An LLM-driven SOC triage pipeline that is safe to run: guardrails,
> human-in-the-loop, shadow mode by default — with, in the same console, a code
> analysis that finds the flaw *before* it becomes an incident.

Two halves, one interface: the SOC handles what **has happened**, VulnPipe what
**is about to**.

## Phase 1 — Discovery [done]

Competitive study (Cortex XSOAR, Splunk SOAR, Tines, Torq, Swimlane, D3 on the
SOC side; Semgrep, Snyk on the code side), state of the art for agentic triage
and prompt injection on logs. Recorded in `docs/archive/ROADMAP-detail.md` § 1
and in the per-section "state of the art" notes.
**Gate:** we know the landscape and what we refuse to copy. Met.

## Phase 2 — Validation [partial]

| Check | State |
|---|---|
| Technical feasibility: six workflows, built-in engine, full chain 01→05 | ✅ verified in real runs |
| Load: 400 alerts at 50 concurrent, ~134 alerts/s, p95 424 ms | ✅ measured (`docs/architecture.md` § QA) |
| Audit chain integrity under concurrency | ✅ verified |
| **Triage quality with a real model on real alerts** | ⛔ not done — needs a model key and a real alert source (human) |
| **`human_disagreement_rate` over ≥ 50 alerts** (A1) | ⛔ not done — needs real operators |

**Gate:** a real model triaged ≥ 50 real (or replayed real) alerts in shadow
mode, and both rates were measured. This gate is also the entry condition of
Phase 8 (alpha). It is **a human task**: the nightly routine has no key and no
database, and must never fake it.

## Phase 3 — Product definition [done]

`docs/PRD.md`: problem, users, goals, non-goals, MoSCoW, success metrics.
Decisions in `DECISIONS.md`. **Gate:** MVP scope written and stable. Met.

## Phase 4 — Design [done]

| Deliverable | Where | State |
|---|---|---|
| Architecture | `docs/architecture.md` | ✅ |
| Visual design system | `DESIGN.md`, `DESIGN.html` | ✅ |
| Screen-clarity method | `CLARITY.md` | ✅ |
| Data model / schema | `sql/` | ✅ |
| Decisions | `DECISIONS.md` | ✅ |
| **Threat model** | `docs/threat-model.md` | ✅ `B-TM1`, 2026-12-27 — 27 threats, each naming its control and the test that enforces it, **checked** by `dashboard/server/threat-model.test.ts` |

**Gate:** threat model written, each threat linked to the control and the test
that enforces it. **Met 2026-12-27** — and the evidence is not the document's
existence but the guard beside it: `dashboard/server/threat-model.test.ts`
resolves every one of the 27 threats' control files, 71 symbols and 37 test
files against the tree on every run, and asserts § 3's entry points as a
subtraction over `auth.ts` in both directions. What the gate does NOT claim is
coverage: § 5 lists what is not covered, each line with its backlog id
(`B-08`, `S1.7`/`S2.1`, `B-03`, `B-10`, `B-13`, `B-15`, `A1`, `D18`, and no
outside review — **nine since `B-37` closed on 2026-12-29**), which is why
`B-08` stays `high` and `A1` stays the Phase 2 gate. See [2026-12-27](nightly-log/2026-12-27.md).

## Phase 5 — Project setup [done]

Monorepo (`dashboard/`, `VulnPipe/`, `sql/`, `docker/`), Docker compose as the
normal install, CI (`.github/workflows/ci.yml`: typecheck, suites, build, real
Postgres), auto-merge on green, nightly routine. **Gate:** CI green on `main`.
Met.

## Phase 6 — Iterative build → MVP

Small, shippable increments — one per night. Milestones:

| Milestone | Content | State |
|---|---|---|
| **M0 — Foundation** | Pipeline (6 workflows, built-in engine), console (10 tabs), VulnPipe, two-tier contract, ingestion (push/pull/hybrid), tuning rules, assistant + MCP (read-only), Lookup, themes, English only, Docker, CI | ✅ done |
| **M1 — The two halves talk (J0)** | J0.1–J0.9 ✅. Remaining: J0.4 third slice is a *store* (scan history), so it moves to M2 with V1.2 | ✅ **gate met 2026-12-28** — `docs/BACKLOG.md` has no open row tagged `M1`, checked row by row, and the one J0 item left was explicitly moved to M2 as `J0.4c` |
| **M2 — Investigation workflow** | S1.1 case assignment & status · S1.2 investigation notes · V1.2 scan history & diff (new / fixed / still there) · J0.4 final slice on top of V1.2 · S1.5 alert correlation | ◐ **started 2026-12-28** — the human axis is COMPLETE store to screen: `S1.1`'s status (`D30`), `S1.2`'s notes (`D31`) and the one screen that carries both (`D35`, 2027-01-02). What is left of M2 is `V1.2`, `J0.4c` and `S1.5`, all Mondays; `S1.1`'s ASSIGNEE half needs an identity and moved to M3 |
| **M3 — Identity & trust** | S1.7 distinct roles (read / analyst / approver) · S2.1 authenticated approver (OIDC) · S2.3 asset criticality in the prompt · ~~threat model (Phase 4 gate)~~ ✅ 2026-12-27, which is also where § 2 of it records that there is ONE trust level behind the lock until S1.7 and S2.1 land | after M2 — and it now also carries `S1.1`'s ASSIGNEE half, moved here 2027-01-02: WHICH analyst cannot be recorded by a console that identifies nobody |
| **M4 — Reach** | V2.3 GitHub Action + pre-commit · V2.4 PR comment · V2.5 server-synced flaw statuses · C1.2 global search · C1.3 browser notifications · C1.5 density | after M3 |

**M1 gate:** every J0 item is ✅ or explicitly moved, `docs/BACKLOG.md` has no
open item tagged `M1`. **MVP gate (end of Phase 6):** M1–M3 done, suite green,
no open backlog item of severity `high`.

Rules for every increment (enforced by `NIGHTLY.md` and CI):
1. It appears in `docs/BACKLOG.md` **before** it is coded, with its why.
2. It ships with a test that fails without it.
3. It lands with its record: nightly-log entry, backlog line ticked,
   `CHANGELOG.md` line, `DECISIONS.md` row if it decided something.

## Phase 7 — Tests, QA & security [continuous]

Runs every night (Wednesday and Tuesday are its dedicated themes).

| Layer | Tooling | State |
|---|---|---|
| Unit / integration | vitest — console 2433 tests, VulnPipe 587 | ✅ |
| Contract against real Postgres | `MENATER_TEST_PG` in CI | ✅ |
| Real-pipeline integration | `pipeline-to-case.test.ts`, `injection.test.ts` | ✅ |
| QA + stress | `VulnPipe npm run qa`, the real-stack pass | ✅ (re-run before alpha) |
| Browser end-to-end in CI | `dashboard/e2e/smoke.ts` — ten screens of the BUILD in Chromium at 320 px and 1280 px, each measured twice: as it loads, then with every disclosure opened by a click. The `smoke` job of `ci.yml` | ✅ `B-QA1`, 2026-12-16; the opened state `B-26`, 2026-12-19. It found `B-23`, fixed 2026-12-24. **It measures no colour**, which is how `B-31` sat under AA at 1280 px on four themes — closed 2026-12-26 by a sweep over the stylesheet's own tone/ground pairs (`D28`), not by the smoke, which still measures no colour |
| Security | fencing, SSRF catalogues, body caps, redirects, audit chain | ✅ continuous (Tuesday) |
| **Dependency audit in CI** | deliberately not automated (network, false reds) | decision `D18`, revisit before 1.0 |

Metrics tracked for every milestone:

| Metric | What it measures |
|---|---|
| Suite size and duration | regression net, and that it stays fast |
| `human_disagreement_rate` | the only FP proxy without ground truth — gates leaving shadow mode |
| `ai_false_positive_verdict_rate` | verdict distribution, never correctness |
| Triage latency (chain p95) | ~16 s per alert today (one model call) |
| Cost per alert / per scan | tokens billed, cache hit rate |
| Eager bundle and render-blocking CSS bytes | the first paint |

## Phase 8 — Pre-releases [next after M3]

- **Alpha:** one real install, real Wazuh, real model key, shadow mode,
  ≥ 50 alerts → Phase 2 gate. Re-run the full QA and stress pass.
- **Beta:** a second team, documented install from `README.md` alone.
- **RC:** feature freeze, bugfix only, backlog `high` empty.

## Phase 9 — Release 1.0 [later]

SemVer tag, `CHANGELOG.md` cut, images published with SBOM and provenance,
`README.md` install verified from scratch.

## Phase 10 — Operations & monitoring [later]

The console already monitors the pipeline (Health, Tracking). What 1.0 needs on
top: runbooks per Health check, backup/restore of Postgres tested, and the
audit-chain verification scheduled.

## Phase 11 — Maintenance [continuous]

Corrective (bugs, Thursday), adaptive (new models/APIs), perfective
(performance and cost, Friday), preventive (advisories and docs, Sunday). Only
known vulnerabilities or broken versions justify a dependency change.

## Phase 12 — Evolution [later]

§ 5 autonomy under guardrails (A1 → A2 → A3/A4/A6, **never A2 before A1**) and
§ 6 scale and integrations (E1–E6). Each needs a `DECISIONS.md` row first.

## Phase 13 — End of life [n/a]

---

## Next concrete action

*Updated by every night that moves the pipeline. One to three lines, never more.*

1. **Phase 6 / M2's human axis is COMPLETE, store to screen, and what is left
   of M2 is two Mondays.** The screen shipped 2027-01-02 (`D35`): the status
   picker and the investigation-notes panel on the incident card, and the
   human's claim on the queue, read-only. `S1.1`'s row is now `human: yes` and
   carries only its ASSIGNEE half — WHICH analyst needs an identity, so it is
   `S1.7`/`S2.1` and moves to M3. **What a next night takes, in order:**
   (a) **`V1.2`** scan history and comparison, the larger of the two Mondays
   left in M2, which `J0.4c` waits on. (b) **`S1.5`** alert correlation, the
   other. **For whoever touches the card next**: the three distinctions it
   holds are not decorations — `triage === null` is NOTHING ANSWERED and prints
   *Not known* with the picker refused, `open` is an answer and prints *Nobody
   has it*, and the notes route answers `notes: []` only when the table
   ANSWERED, so every other state prints the server's sentence where the list
   would have been. The guard is `triage ?? null` and never `=== null`: an
   ABSENT field is `undefined`, and that crashed the whole incident card across
   twenty of its existing claims.
2. **Phase 7 / 11, a Saturday:** `B-27` — two headings named « Metrics » on the
   Metrics tab (the levels are right, the names collide, and the distinguishing
   word is already printed in the kicker beside it) and the two catalogue
   strings still saying *« shadow mode »* where `CLARITY.md` § 5 makes
   *watch-only mode* the interface's word. One wording pass; all three measured
   2026-12-19. **It is now the only Saturday row that is not a decision.**
3. **Phase 7 / 11, a Saturday — and the contrast ledger has TWO new rows, both
   found by hovering.** `B-31` and `B-34` are closed and **0 of 90 pill
   readings** are under AA; the 12-26 census attributed its 786 failures to
   `B-16` (98 readings, **1.87 : 1 on the active tab label**, a human's),
   `B-35` (`--faint` held to a 3 : 1 floor it does not owe at 10–12 px, 648
   readings, a human's) and `B-36` (`--muted` on `--surface-2`, 8 readings).
   What 2027-01-02 added is that **the census measured the RESTING state**, and
   two tokens fail only with the pointer on the row: measured on the built
   console over 888 readings, `.soc-conf-value` reads **3.79 punk · 3.85 blued
   · 4.36 attck · 4.45 grayed** — `B-36`'s identical pair in a third place —
   and `.soc-shadow-badge` reads **4.21 punk · 4.34 attck**. That is **`B-43`**,
   and the instrument that cannot see either is **`B-42`**: the pair sweep is
   keyed on the word `soc-pill` in a selector, so a marker that is not a pill
   is measured by nothing — the mutation that puts `--faint` into `.soc-claim`
   survived the entire 2,473-test suite. `B-36`, `B-42` and `B-43` are the
   three Saturday rows that are not a human's.
4. **Phase 4 is CLOSED** (`B-TM1`, 2026-12-27) and `B-37`, the row it left
   behind, closed 2026-12-29 — so § 5 of the threat model is **nine lines, and
   none of the nine is a nightly's alone any more.** What `B-37` settled is
   `D32`: a whitelist is guarded by the direction it is blind in, so
   `public-view-secrets.test.ts` subtracts the **47 leaves** the browser
   receives against a declared list as well as planting a sentinel at every
   `SECRET_PATHS` entry, and `AppConfig` having no optional field is what makes
   a new setting fail `tsc` until somebody says where it may travel. It left
   **`B-39`** behind in turn, and **`B-39` closed 2026-12-31** (`D34`): the view
   is one `structuredClone` around the whole returned literal, so a new section
   is a copy by default and there is no list of which ones need copying. The
   three remedies that row left to a night were MEASURED rather than argued —
   cloning only the three sections saves 0.005 ms of 0.186 at the inventory's
   200-entry ceiling and brings the list back; a JSON round-trip costs 1.7x as
   much there and drops `database.password`'s own `undefined` key; freezing the
   cached configuration turns **196 tests in 26 files** red. That last
   measurement left **`B-40`** behind in turn: `merge()` hands back BY REFERENCE
   every section a patch does not name, so `saveConfig`'s clamps write through
   the live configuration before the file is written, and a save whose write
   FAILS normalises the sections it was not asked about (`refreshSeconds`
   99999 → 3600, measured) while correctly dropping the one it was. Latent and
   `low`, a Thursday, and its remedy wants the same measuring. The two open `high` rows are unchanged and both are
   a human's: **`B-08`** (an expected-host configuration, and § 5's first line)
   and **`A1`** (the Phase 2 gate). **`B-15` is answered**: 2026-12-30 took the second
   branch this line offered and wrote in the backlog that the routine is not
   doing it, after twenty-three nights. Its own detail already held the reason —
   the relay's deadline is a policy NUMBER chosen against somebody's
   repositories, because the fourth hanging shape is a legitimate quiet SSE
   stream and `/estimate` clones and indexes a repository before writing a head
   — so the row now reads `human: yes (the deadline number)` and says what
   unblocks it in one sentence. **Nothing about the defect is disputed**; a
   number, or *« bound the connect phase only »*, makes it one night's work.
5. **Phase 11, a Sunday — and it is a DECISION, not a night:** `B-20`, the
   maintenance npm. Three refreshes running (11-01, and 12-24's two halves)
   have used `npx npm@11.x` by hand because npm 10.9 both strips all 16 `libc`
   blocks and cannot move `vite` at all; nothing tells the next person that
   before they type `npm update`. A `CONTRIBUTING` line, an `engines` field or
   a `.npmrc` — `D24` records the method and leaves the place to a human.
   Beside it, `D18`: four nights have now ended with *« the floor held and the
   package was vulnerable anyway »*, so a scheduled audit that opens an issue
   rather than reddening a suite is the shape that would satisfy both of that
   decision's grounds.
6. **Phase 11, a Friday — the read path's allocation is now measured too, and
   two remedies were measured and refused.** `B-41` is closed: `outputOf`, the
   net under `NODE_CONTRACT` and the thing every field on the case card comes
   through, collected a node's matching steps into an array in order to read
   `matching[matching.length - 1]` — **2,900 calls per rebuild** at the 500-run
   ceiling, so a rebuild appended once per ANSWER FOUND rather than once per row
   emitted. **Appends 3,500 → 1,700** at the ceiling and **840 → 408** at the
   default window, `buildCases` **1.249 → 1.172 ms** (14/14 interleaved pairs),
   output byte-identical. What a next Friday must not redo is in the row and in
   two trap rows: a per-run **index** from node id to steps is **1.6x slower**
   than the scan it replaces at 8.2 steps per run, the six `filter().length`
   passes over the chain list are **worth nothing** at a hundred chains, and
   V8's **sampling heap profiler** cannot attribute this read path at all — it
   reports 0.3–1.4 kB per rebuild for a rebuild producing 543 kB of JSON and
   names only builtins. `B-33` before it is closed the same way. **What is left
   in `buildCases` is attributed**: `tagAttack` 11.3 % grows with `raw_log` and
   is `B-06`, a human's; the chain loop's 12.2 % is the 500 parses that need a
   wire-type change; the rest is the loop itself. **And the lead this line used
   to carry is retired**: *« the `recentRuns` `SELECT *` half »* was closed
   before it was written down as open — `COLS_WITHOUT_INPUT` is in
   `pg-store.ts`, and the trap row immediately after the one that sentence reads
   IS the night that closed it. **The next unexamined thing on this axis is the
   WIRE, measured 2027-01-01 and not taken**: the polled snapshot is 543,361
   characters at the ceiling, `trace` is **46 %** of it (`executions` 24.5 %,
   `chains` 21.4 %, of which `chains[].steps` is 17.3 % of the whole body and
   re-describes the 500 runs `executions` already carries), and exactly one of
   the ten screens reads it — but `respond.ts`'s own `BROTLI_QUALITY` header
   calls that duplication *« structural rather than a duplicate anybody can
   delete »*, and splitting the trace off the snapshot is a route, a second cache
   and a screen change, i.e. a feature. On the bundle side the catalogue arc
   stays finished: the eager chunk is `react-dom` 39 % and `src/i18n/console.ts`
   12.6 %, and `B-18` is the decision about where the third one is provided.
7. **Phase 7, and the documents are now checked like the code:** `B-38` closed
   2026-12-30 (`D33`). Every relative markdown link in the repository resolves
   on every `npm test` — **180 documents, 241 link-shaped sites, 206 relative
   links, 241 of 241 accounted for** — with `docs/archive/` excluded by name
   because `NIGHTLY.md` freezes it, and the fifth 12-15 link, which lives there,
   serving as the guard's control. Two Wednesday rows are left in that theme and
   both are `low`: `B-04`'s type-import over-report and `B-05`'s unruled
   declaration family. The instrument this does NOT provide is an index
   subtraction — nothing says the 147th nightly entry has a row in its README.
8. **Phase 11, a Thursday — and what is wanted is a RULING, not a night:**
   `B-11`, a wrong SHAPE reported as the model provider being unreachable, was
   opened in full on 2026-12-31 because `med` makes it the theme's
   highest-severity row not already marked for a human. The defect is not
   disputed: `makeLlm` refuses an answer missing one of the five `requiredKeys`
   by THROWING, so `03` lands on `fallback-api` and the run reports
   `fallback_api_unavailable` — *« the model is unreachable or erroring »* —
   about a provider that answered 200 in milliseconds. What stops a night is
   that the branch is chosen by a **PORT and not by a reason**: `engine.ts`
   flattens the error with `errorText(err)` and hands the error branch
   `{ error: message }`, **a string and nothing else**. `NodeResult.port`
   already exists, so a handler COULD return down the error port with a
   classified output — but a returned port does not write
   `soc_run_step.error`, does not mark the step `failed` and does not take the
   `endStep(port)` path the Tracking tab reads, which is the engine's error
   vocabulary and the thing every external call goes through. The third option,
   classifying inside `fallbackApiUnavailable` by matching the message string,
   is what `describePgError` and `describeFetchError` exist to refuse. **So the
   row's `Human` column is wrong and nothing about the defect is** — the same
   finding `B-15` got on 12-30, one row over. One sentence from a human (*« the
   engine may carry a classified error on the error port »*, or *« mark it
   `human: yes` »*) turns it into a night's work.
9. **Phase 2:** waits on a human (model key + real alerts).
