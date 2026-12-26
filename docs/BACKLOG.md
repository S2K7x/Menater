# Backlog

**The single reservoir of work.** Every item a night may pick is here, with an
id, the milestone or phase it serves, the weekly theme it fits, and a severity.
Nothing is coded that is not here first (`docs/DEVELOPMENT-PLAN.md`, Phase 6,
rule 1): a night that finds something new ADDS a row, and only then works on it
— or leaves it for another night.

- **Ticking:** when an item ships, strike it (`~~…~~ ✅ YYYY-MM-DD`) and move
  the row to *Done* at the bottom, keeping the id. Never delete a row.
- **Detail:** items carried over from the old roadmap keep their full
  measurement in `docs/archive/ROADMAP-detail.md` — `grep` the title.
- **Severity:** `high` = wrong behaviour an operator can hit, or a security
  gap · `med` = a defect with a workaround, or a missing guard · `low` =
  polish, cost, clarity.
- **Theme:** Mon feature · Tue security · Wed tests/QA · Thu bugs/debt ·
  Fri performance/cost · Sat interface/a11y · Sun maintenance/docs.
- **Human:** `yes` means the item needs a decision or a resource the routine
  does not have. A night never starts a `human: yes` item; it may prepare it
  (measure, write the options) and say so.

## Milestone work (Phase 6)

| Id | Item | Milestone | Theme | Sev | Human |
|---|---|---|---|---|---|
| S1.1 | **Case assignment and status** (open / in progress / closed by a human) — two analysts stop working on the same alert | M2 | Mon | med | no |
| S1.2 | **Investigation notes** on the case card (light war room); feeds A3 | M2 | Mon | med | no |
| V1.2 | **Scan history and comparison** — new / fixed / still there between two scans | M2 | Mon | med | no |
| J0.4c | **J0.4 final slice** — a system's block shows its latest scan results, not only promoted findings; needs V1.2's store | M2 | Mon | low | no |
| S1.5 | **Alert correlation** (IP, hash, sliding window) — 40 alerts from one scan become 1 incident | M2 | Mon | med | no |
| S1.4 | **Full history instead of the last 120 runs** | M2 | Fri | low | no |
| S1.7 | **Distinct roles** — read / analyst / approver | M3 | Mon | med | yes (role model) |
| S2.1 | **Authenticated approver identity (OIDC)** | M3 | Tue | med | yes (IdP choice) |
| S2.3 | **Asset criticality** in the prompt and the blast radius | M3 | Mon | med | no |
| B-TM1 | **Write `docs/threat-model.md`** — each threat → control → test, built from `docs/traps.md` (prompt injection, SSRF, rebinding, DoS caps, audit tamper, secrets) | Phase 4 gate | Sun/Tue | med | no |
| V2.3 | GitHub Action + pre-commit hook for the code analysis | M4 | Mon | low | no |
| V2.4 | Automatic pull-request comment | M4 | Mon | low | no |
| V2.5 | Server-synced flaw statuses | M4 | Mon | low | no |
| C1.2 | Global search (`/` or `Ctrl+K`) across alerts, settings and guide | M4 | Sat | low | no |
| C1.3 | Browser notifications for cases awaiting approval | M4 | Sat | low | no |
| C1.5 | Adjustable density (compact / comfortable) | M4 | Sat | low | no |
| V1.3 | Progress over time — open flaws week by week (after V1.2) | M4 | Mon | low | no |
| S2.2 | Real ATT&CK mapping, versioned | later | Mon | low | no |
| S2.4 | Scheduled reports (volume, MTTR, disagreement, cost) | later | Mon | low | no |
| V2.1 | New detectors — SSRF, authentication, cryptography | later | — | — | **yes** (`NIGHTLY.md`: never on the routine's own initiative) |
| V2.2 | Multi-language indexing (Python, Go) | later | Mon | low | yes |
| V3.1 | Shadow pipeline — 5 % sampling to measure the false-negative rate | later | Wed | low | yes (needs a key) |

## Validation, release and evolution (Phases 2, 7, 8, 12)

| Id | Item | Phase | Theme | Sev | Human |
|---|---|---|---|---|---|
| A1 | **Measure human disagreement over 50 alerts** — the Phase 2 gate and the alpha entry | 2 / 8 | — | high | **yes** |
| B-REL1 | Release checklist for 1.0 (SemVer tag, image SBOM + provenance, install-from-README check) | 9 | Sun | low | yes |
| B-OPS1 | Runbook per Health check, and a tested Postgres backup/restore | 10 | Sun | low | no |
| A2–A6 | Autonomy under guardrails (never A2 before A1) | 12 | — | — | yes |
| E1–E6 | Connectors, ITSM, EDR, batch queue, multi-tenant | 12 | — | — | yes |

## Known defects and debt (Phase 11) — carried over from ROADMAP-detail § 7

| Id | Item (grep this title in `docs/archive/ROADMAP-detail.md`) | Theme | Sev | Human |
|---|---|---|---|---|
| B-ENG1 | Engine retry policy for `read` nodes (enrichment, model): a single 429 costs the verdict (D8) | Thu | med | yes (policy) |
| B-01 | *A source file of 32,768 characters or more is not indexed at all* — **the half with no decision in it shipped 2026-12-17**: the skip is refused by name, measured, in English, and counted correctly by all four readers. What remains is `bufferSize`, a memory cost per `parse` that changes what is DETECTED | Thu | med | **yes** (the `bufferSize` number) |
| B-03 | *`alert_id` is unconstrained at the door, and three readers rest on it* | Tue | med | no |
| B-04 | *`css-reachability.test.ts` reads an erased import as a render-blocking edge* | Wed | low | no |
| B-05 | *The family of declarations with writers and no readers has no ruler* | Wed | low | no |
| B-06 | *ATT&CK tagging is linear in a field with no upper bound* | Fri | low | no |
| B-07 | *A rule's own name, SHOUTED in the heading that names the editor* | Sat | low | no |
| B-08 | *DNS rebinding reaches the rest of this API, and no header can tell it apart* — needs an expected-host configuration | Tue | high | yes |
| B-09 | *What the CI environment guard cannot see, and two facts it reads off documentation* | Wed | low | no |
| B-10 | *`finding_id` travels unfenced because the model has to echo it* | Tue | low | no |
| B-11 | *A wrong SHAPE is reported as the model provider being unreachable* | Thu | med | no |
| B-12 | *Two n8n-era artifacts are still at the repository root* | Sun | low | no |
| B-13 | *A scan target nobody authenticated, on the card and in the launcher* | Tue | med | yes (three options) |
| B-14 | *Two body reads that say less than they could, measured and left alone* | Thu | low | no |
| B-15 | *The analysis relay has no deadline on either hop* | Thu | med | no |
| B-16 | *`var(--accent)` as TEXT is measured by nothing, and it fails on two themes* — **re-measured 2026-12-26 on the built console, and it is three themes, not two**: `--accent` as text reads **1.87 : 1 on the ACTIVE TAB LABEL** (`.soc-tab-active`, 12.48 px) and on `.soc-logo-mark` (23.2 px, not bold, so AA asks 4.5 of it), 1.61 on a `<b>` holding an ATT&CK id and 2.58 on `<strong>`, on punk and dark; and on **acme** the same colour (`#e01e0b`, that theme's `--focus` too) reads 4.27 on `--bg` and 3.62 on `--hero`. 98 readings of 3,314 over ten screens x six themes ([2026-12-26](nightly-log/2026-12-26.md)) | Sat | med | no |
| B-17 | *The incident card's heading outline, and the `h1` size step* | Sat | low | yes (design) |
| B-18 | *The analysis dictionary is 7 % of the eager chunk, and both its readers are now lazy* | Fri | low | no |
| B-19 | *The console's faces still come from a third party, and its shell ships its comments* | Fri | low | no |
| B-20 | *The npm that maintains these lockfiles is not the npm in either image* (vitest/vite cannot move on npm 10.9.4) | Sun | med | no |
| B-21 | *Two controls named « Copy » on one screen* — the « Save » pair on Settings → Assistant is still open | Sat | low | yes (product) |
| B-27 | *Two headings named « Metrics » on the Metrics tab, and two strings still saying « shadow mode »* — the Metrics tab's outline is `h1 METRICS` · `h2 DECISIONS OBSERVED` · `h2 METRICS` (`metrics.qualityTitle`), so a reader listing that screen's headings gets the word twice and cannot tell which one NAMES it; the section's own kicker already reads *« Decision quality »*, one element away, which is 12-12's shape exactly. `heading-outline.test.tsx`'s Health claim cannot see it: the LEVELS are right and the NAMES collide. Beside it, `CLARITY.md` § 5 makes *watch-only mode* the interface's word for `shadow_mode` and two catalogue strings still do not use it — `varHelp['shadow.exitThreshold']` and `shadowOff`. One wording pass; all three measured 2026-12-19 | Sat | low | no |
| B-30 | *The queue has one word for three stops at the door, and two of them do not have it* — `01-Ingestion` ends a case three ways and `B-02` gave a state to one of them. A **duplicate** was not refused, it was already known, and its remedy is nothing at all; the **deduplication store's 500** is the console's fault and not the sender's, so the honest state for it may be `failed`. Both reach the Tracking tab by name (`terminal_reason`) and both still read « Received » in the queue. Two things measured beside it on 2026-12-25: the dedup-down stage note falls back — *« deduplication unavailable: step with no detail »*, because `respond-500`'s body carries no `error` — and **`demo.ts` holds no refused alert**, so neither the new state nor these two are reachable with no database, which is the state `npm run smoke` and every evaluator are in | Thu | low | **yes** (which state each stop deserves) |
| B-35 | *The `--faint` floor is an exemption this product granted itself* — `themes.test.ts` holds `--faint` and `--grey` to **3 : 1**, commented as the large-text threshold, but WCAG's large-text exemption is 24 px (18.66 px bold) and every reading of `--faint` in the console is **10.24 to 12.48 px**: **648 readings under 4.5 : 1** over ten screens x six themes, worst 3.19, on five of the six themes (`soc-kicker`, `soc-faint`, `soc-fold-hint`, `soc-subtab-hint`, `th`, `dt`, `soc-empty`). Raising the token moves the secondary text of every screen on six themes; holding it to 4.5 and letting the palette follow is a `DESIGN.md` decision. Measured 2026-12-26 | Sat | med | **yes** (the token, or the threshold) |
| B-36 | *The active sub-tab's hint carries `B-34`'s pair, outside the pill family* — `.soc-subtab-hint` on `.soc-subtab-active` is `--muted` on `--surface-2`: **3.79 punk · 3.85 blued · 4.36 attck · 4.45 grayed**, the identical pair closed on the node-inspector pill, on the Ingestion and Settings sub-navigation. The pill sweep cannot reach it (it is not a pill) and the remedy is not the same one: the active sub-tab paints `--surface-2` as its identity, so what moves is the hint's colour, not its ground. 8 readings, measured 2026-12-26 | Sat | med | no |

## Done

| Id | Item | Closed |
|---|---|---|
| B-31 | ~~A pill with no background of its own is under AA at 1280 px on four themes~~ — and with the pointer on the row, **under AA on all six**: `.soc-queue tbody tr:hover` paints `--surface-2` and the same word read **2.97 blued · 3.00 punk · 3.34 attck · 3.88 grayed · 4.08 dark · 4.25 acme**, against 3.62 at rest and 5.38 once selected — one pill, three readings, in one table. `.soc-pill-neutral` now paints `--panel`, the one surface of this palette every tone of the product clears AA on (grey 4.75, muted 6.00, blue 6.66, orange 5.04, red 5.51, green 5.36 at worst). On the built console: **330 pill readings, 24 under AA before, 0 after**, and the neutral pill reads 4.75–6.23 identically resting, hovered and at 320 px. A `--grey-bg` token was refused — four copies of the palette for one use, where the other tones' `-bg` exist because a red tint is not a surface and a neutral one IS. `D28` | 2026-12-26 |
| B-34 | ~~The node inspector's `pure` pill is painted on a surface it does not sit on~~ — found by the sweep written for `B-31` and closed by the same claim: `--muted` on `--surface-2` read **3.79 punk · 3.85 blued · 4.36 attck · 4.45 grayed** inside a `--panel` card, while its `read` and `write` neighbours carry tinted grounds and clear AA everywhere. Now `--panel`: **6.00 to 8.14** on the build. Exempting it from the sweep would have been a weakened test | 2026-12-26 |
| M0 | Foundation (see `docs/DEVELOPMENT-PLAN.md`) | before 2026-12-15 |
| J0.1–J0.3, J0.5–J0.9 | The two halves talk | before 2026-12-15 |
| A5 | Kill switch | 2026-12-14 |
| X2.4 | Unvalidated addresses travel marked | 2026-12-15 |
| B-QA1 | ~~Browser end-to-end smoke in CI~~ — `dashboard/e2e/smoke.ts`, the `smoke` job of `ci.yml`, and `server/smoke-harness.test.ts` which fails if that job stops running it | 2026-12-16 |
| B-25 | ~~The analysis catalogue is in no sweep, and it is in the CORPUS of the three that exist~~ — **closed in two halves.** 12-18 named the fourth catalogue, took it out of the corpus, required every named path segment, and removed the 63 keys that reported (eager chunk 449.36 → 444.99 kB). 12-25 closed the rest: the sweep gains a reader of ACCESSOR EXPRESSIONS (`D26`) and the nine `landing` members it could finally see are gone — **37 leaves, 33 of them strings, 2,052 characters of prose** — together with four of `console.common` the same reader found next door, vouched for by `rules.cancel`, `intel.show` and `intel.hide`, keys of OTHER SECTIONS OF THE SAME CATALOGUE. Eager chunk **445,230 → 442,725 bytes**, 130.48 → 129.59 kB gzipped; render-blocking sheet byte-identical, twenty screens rendering the same 207,742 characters. The four nested leaves no reader can see are `B-32` | 2026-12-25 |
| B-32 | ~~Four nested leaves are dead by collision, UNDER a member that is read~~ — `landing.diagram.free` and `landing.zones[0..2].body`, **4 leaves, 410 characters** (18 + 392, exactly the row's own figure). Closed by a THIRD rule in `n8n-removed.test.ts`, and without the type checker `D26` refuses: a component that receives a slice annotates the prop with the catalogue's own indexed-access type (`Dictionary['landing']['diagram']`), which is spelt in the source. Every path is judged twice — the BINDING for the members the annotated parameter reaches, and a CENSUS requiring every site in the corpus naming that path's last segment to be the annotation, a JSX attribute whose component declares that prop with that path, or a numeric element access; one unaccounted entry withdraws the path, and the withdrawal travels DOWN to the element (`D27`). Eager chunk **442,725 → 442,281 bytes**, 129.59 → 129.43 kB gzipped; render-blocking sheet byte-identical, hash included; twenty screens rendering the same 207,746 characters with **38 of 38** surviving `landing` values proved on screen | 2026-12-25 |
| B-22 | ~~The Rules tab skips a heading level in both states you click into~~ — **verified, not read off the diff**: `rules-heading-levels.test.tsx` carries twelve claims over the tab's three click-into states, and a browser pass over **29 scenes** (ten destinations, Settings' nine sub-sections, Ingestion's nine, the Alerts tab's two views, the Lookup result, Health after *Verify*, every fold opened), heading nodes walked from the accessibility-tree root, found **0 skipped levels anywhere in the console** | 2026-12-19 |
| B-26 | ~~The Guide's three diagrams take the whole page sideways at 320 px, and the box written to stop them never scrolls~~ — `min-width: 0` on `.soc-doc-figures figure`: the figure is the grid item, so `.vp-diagram`'s `min-width: 720px` was its automatic minimum size and floored the column. Document **749 → 320 px** at a 320 px viewport and **749 → 375** at 375, on all six themes; the drawing keeps its 720 px and the scroll box finally scrolls it. The browser smoke now opens every disclosure and re-measures, which is the net that would have caught it | 2026-12-19 |
| B-23 | ~~A missing built asset answers `200` and `index.html`~~ — `serveStatic`'s route fallback now refuses a miss under the build directory as it already refused `/api/`, with `no-store` so no cache keeps a refusal the deployment is about to end. Measured on a real `dist/` with one chunk removed: `200 text/html` → **`404 text/plain`**, the chunk beside it still `200` with its year of `immutable`, and a `public/assets/` copy untouched. The argument the row waited four Thursdays for turned out to have no case on either side of it — what settles it is that this console's routing lives in the FRAGMENT, so `/` is the only navigation path the server is ever asked for | 2026-12-24 |
| B-24 | ~~A critical advisory in both halves' dev trees~~ — `vite` **8.3.5 → 8.3.7** on both halves (GHSA-p4f5-76q4-ffq7), the floor raised 8.3.3 → 8.3.7 on both rows. Its precondition is met on no documented MENATER install, re-checked: `vite.config.ts` sets `port` and an `/api` proxy and neither `server.host` nor `--host`, no script passes one, and `npm ci --omit=dev` leaves no vite in either runtime image. **Six nights open**, five of them because the plan's Phase 11 split calls an advisory a Sunday's work and four consecutive nights did not run | 2026-12-24 |
| B-28 | ~~A high advisory in the console's test environment~~ — `parse5` **8.0.1 → 8.1.1** (GHSA-wp8c-jm64-5g84, CVSS 7.5), and **the first floor row this list ever gained for a package that had none**: the guard was green over a published high it had never been pointed at. Mutation M5′ is the proof — delete the row, slide parse5 back, 54 passed | 0 failed. Absent from both runtime images, measured after `npm ci --omit=dev` | 2026-12-24 |
| B-29 | ~~A low advisory in VulnPipe's PRODUCTION tree~~ — `hono` **4.13.18 → 4.13.26** (GHSA-fchq-xxfc-3c5m), floor 4.13.16 → 4.13.26. The FOURTH time a floor of this list held while its package went vulnerable again above it. Reachability re-measured on 4.13.26, not inherited: 0 hono and 0 `aws-lambda` loads on all five entry points, 1/0 on the `server/streamableHttp.js` control, 8/6 on a control importing `hono/aws-lambda` by name | 2026-12-24 |
| B-02 | ~~A refused alert reads as one still arriving~~ — the door has **three** answers, not one, and neither screen could hear any of them. `CaseState` gains `refused` (bottom of `deriveState`'s ladder, « Refused at entry », `soc-pill-warn`, ranked under `failed`), and `terminal_reason` now carries the three stops `TerminalReason` has always declared instead of `'audited'` — a fourth value the union never declared, which `queue.terminalReasons` cannot look up, so **every completed chain rendered an empty `<p>`** while the three sentences written for the real stops were reachable from no state. The `as TraceChain` cast that allowed it is gone and both catalogue records are typed from their unions. A refused chain no longer raises *« 1 thing to look at »* for thirty minutes and then claims to be running. 8 claims red before the fix, 14 mutations all red over three identical passes | 2026-12-25 |
| B-33 | ~~One rebuild of the window parses the same timestamps nineteen times per run~~ — `buildCases` ordered the window with `Date.parse(a.startedAt) - Date.parse(b.startedAt) || WORKFLOW_ORDER.indexOf(…)`, i.e. two string parses and two linear scans **per comparison**, and `durationOf` then recomputed the same number three times for every run (the execution row, the stage, the chain step) with `times` making a fourth pass. Both keys are a pure function of the run, so they are read once before the sort. **`Date.parse` per rebuild 2,192 → 408 at the default 120-run window and 9,416 → 1,700 at the documented 500-run ceiling**; `buildCases` median over fourteen interleaved pairs in both directions **0.423 → 0.202 ms** and **1.751 → 0.981 ms**, the new code winning 14/14 at each of four input shapes. The built window's JSON is **byte-identical** before and after, and identical again with the store answering oldest first. The term that grows with `raw_log` is `tagAttack`, which is `B-06` and a human's; the two parse sites left inside the function (200 + 500 at the ceiling) need a wire-type change. `pipeline-to-case.test.ts` gains four claims — two red, two controls — and the one that cannot be tuned is *the count does not move when the input order does* | 2026-12-25 |
| B-01 (part) | ~~A file the code reader could not open is counted among the files it read~~ — `SourceTooLargeError` with the measurement, `RepoIndex.skipped` separate from `warnings` so no cap can drop it, and all four readers (`files_indexed`, the scan's progress sentence, `list_routes`, the MCP startup log) corrected. The `bufferSize` half stays open above | 2026-12-17 |
