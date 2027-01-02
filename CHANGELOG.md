# Changelog

Notable changes, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/). MENATER has no released
version yet: everything is under *Unreleased* until the 1.0 of
`docs/DEVELOPMENT-PLAN.md` Phase 9.

Each nightly PR adds ONE line here under the right heading, with its backlog id
and a link to its nightly-log entry. History before 2026-12-15 is in
[`docs/nightly-log/README.md`](docs/nightly-log/README.md) (one row per night
since 2026-08-18) and in `docs/archive/ROADMAP-detail.md`.

## [Unreleased]

### Added
- S1.1 / S1.2 — the half of a case a HUMAN owns reaches the screen: a status
  picker and an investigation-notes panel on the incident card, and the human's
  claim beside the pipeline's state on the triage queue. Three states are kept
  apart rather than collapsed — a status the store answered, a status nothing
  answered about (the card says so and refuses the picker, since the write
  cannot land either), and a notes read that failed, which prints the server's
  reason where the list would have been instead of an empty panel.
  ([2027-01-02](docs/nightly-log/2027-01-02.md))
- B-38 — every relative markdown link in this repository is resolved on every
  `npm test`: 180 documents, 241 link-shaped sites, 206 relative links, and a
  failure that names the path the link actually points at rather than the path
  it was written as. The corpus is walked rather than listed, `docs/archive/` is
  excluded by name because `NIGHTLY.md` freezes it, and the one broken link
  inside it is the guard's control.
  ([2026-12-30](docs/nightly-log/2026-12-30.md))
- S1.2 (part) — investigation notes on a case, server-side: `soc_case_note`,
  append-only (the application role is granted `SELECT, INSERT` and refused
  `UPDATE`, `DELETE` and `TRUNCATE`), read and written through
  `GET`/`POST /api/cases/:id/notes`. An unreadable table is reported as
  unreadable and never as a case with no notes, because an empty list is the
  positive claim *nobody has worked on this*. Two caps that refuse by name: the
  note's length in characters, and the notes one case may hold.
  ([2026-12-28-2](docs/nightly-log/2026-12-28-2.md))
- S1.1 (part) — the triage status a human puts on a case: `open` / `in progress`
  / `closed`, in `soc_case_triage`, written through
  `POST /api/cases/:id/triage` and carried on every case of the queue and the
  card. A status that could not be READ is reported as unknown and never as
  `open`, and the Health tab names `sql/40-case-triage.sql` — the file an
  upgrading install has to apply by hand, since `sql/` runs on a database's
  first start only. ([2026-12-28](docs/nightly-log/2026-12-28.md))
- B-TM1 — `docs/threat-model.md`, the Phase 4 exit gate: 27 threats, each naming
  the control that answers it and the test that enforces that control, plus the
  ten things it does NOT cover with their backlog ids. The links are checked —
  `dashboard/server/threat-model.test.ts` resolves every control file, symbol
  and test file on every run, and reads the entry points back out of `auth.ts`
  as a subtraction in both directions.
  ([2026-12-27](docs/nightly-log/2026-12-27.md))
- B-QA1 — a browser end-to-end smoke: every screen of the built console loaded
  in Chromium at 320 px and 1280 px, on every pull request.
  ([2026-12-16](docs/nightly-log/2026-12-16.md))
- A5 — the console says when the pipeline is acting, with one button that
  restores watch-only mode. ([2026-12-14](docs/nightly-log/2026-12-14.md))

### Fixed
- B-39 — the settings view handed to the browser is a COPY. `publicView()`
  returned three of its nine sections (`ingestion`, `console`, `inventory`) by
  reference, so they were the cached configuration's own objects: writing into
  the view changed what `getConfig()` answers — the object the engine and the
  poller read — with no save, no file write and no cache invalidation. One
  `structuredClone` around the whole returned literal, chosen after the three
  candidates were measured, and a guard that walks every object in the view
  rather than naming the three.
  ([2026-12-31](docs/nightly-log/2026-12-31.md))
- B-38 (part) — four links in `docs/architecture.md` resolved under `docs/`
  instead of the repository root, and one of them named a section
  `ROADMAP.md` has never had. The guard that would have caught them stays
  open as `B-38`. ([2026-12-27](docs/nightly-log/2026-12-27.md))

### Security
- B-37 — a guard over the six `SECRET_PATHS`, in both directions. A sentinel
  planted at every path the catalogue names reaches neither `GET /api/settings`,
  nor `PUT /api/settings`, nor the assistant's `get_setup_state`, nor the
  connection string — and the 47 values the browser does receive are subtracted
  against a declared list, because three sections of the view travel whole and a
  secret added inside one of them would need nobody's permission to leave.
  Nothing was leaking: `publicView()` is a whitelist, so this closes a missing
  guard and changes no behaviour. ([2026-12-29](docs/nightly-log/2026-12-29.md))
- B-24, B-28, B-29 — three published advisories closed in one lockfile refresh:
  `vite` 8.3.5 → 8.3.7 on both halves (GHSA-p4f5-76q4-ffq7, critical), `parse5`
  8.0.1 → 8.1.1 on the console (GHSA-wp8c-jm64-5g84, high) and `hono`
  4.13.18 → 4.13.26 in VulnPipe's production tree (GHSA-fchq-xxfc-3c5m). Each moves
  to its advisory's own patched boundary and no further; both manifests are
  unchanged. `npm audit` goes from 1 critical + 1 high / 1 critical + 1 low to
  **0 on both halves**, and `parse5` — which had no floor row at all — now has one.
  ([2026-12-24-2](docs/nightly-log/2026-12-24-2.md))

### Fixed
- B-31, B-34 — the triage queue's State column and the pipeline inspector's
  `pure` label are readable on all six themes at every width. A pill tone that
  painted no ground of its own was contrast-checked against whatever the row
  happened to paint: 3.62 : 1 at 1280 px on two themes, 2.97 with the pointer on
  the row and under WCAG AA on all six there, 4.75 in card mode at 320 px — the
  one reading any sweep took. Both tones now paint `--panel`, the only surface of
  this palette every tone clears AA on, and `themes.test.ts` measures each
  tone/ground pair on the six palettes.
  ([2026-12-26](docs/nightly-log/2026-12-26.md))
- B-02 — an alert the entry point refused no longer reads as one still
  arriving. The queue carries a `refused` state — « Refused at entry », under
  the technical failures and over everything still moving — instead of printing
  « Received » for ever, and the Tracking tab names the three stops the door
  can take (schema rejected, duplicate, deduplication store down) instead of
  calling the chain `stalled` for thirty minutes and then `running`. The
  terminal reason it used to carry, `'audited'`, was outside its own type and
  rendered an empty paragraph under every completed chain.
  ([2026-12-25](docs/nightly-log/2026-12-25.md))
- B-23 — a request for a built asset that is not there now answers `404`
  instead of `200` and the index page: a half-deployed or partially-cached
  build reaches the operator as a missing file, not as *Failed to fetch
  dynamically imported module*. The route fallback's exceptions are a closed
  list, and `/assets/` joins `/api/` on it.
  ([2026-12-24](docs/nightly-log/2026-12-24.md))
- B-26 — the Guide no longer scrolls sideways on a phone once its code-analysis
  section is opened: the figure around each diagram may now be narrower than
  the drawing, so the box written to scroll it finally does. Document 749 → 320
  px at a 320 px viewport, on all six themes; nothing moves at 1280 px. The
  browser smoke now opens every disclosure of every screen and re-measures.
  ([2026-12-19](docs/nightly-log/2026-12-19.md))
- B-01 — a source file the code reader could not open is no longer counted
  among the files it read: the estimate's `files_indexed`, the scan's progress
  sentence and the `list_routes` answer all report the coverage gap, named in
  English with the length that caused it.
  ([2026-12-17](docs/nightly-log/2026-12-17.md))

### Performance
- B-41 — the case builder keeps the last matching step in a variable instead of
  collecting every match into an array to read one element of it. `outputOf` is
  asked **2,900 times per rebuild** at the documented 500-run ceiling, and each
  call allocated a `StepRecord[]`, so a rebuild appended once per answer FOUND
  rather than once per row emitted: **3,500 appends → 1,700** at the ceiling and
  **840 → 408** at the default window, `buildCases` **1.249 → 1.172 ms** and
  **0.369 → 0.341 ms** (median of fourteen interleaved pairs in both directions),
  the built window byte-identical at four shapes and the console bundle
  unchanged. Measured, not argued: a per-run index from node id to steps is
  **1.6x slower** than the scan it replaces at 8.2 steps per run, and the six
  `filter().length` passes over the chain list are worth nothing at a hundred
  chains. Six claims added, driven through the real pipeline, covering four
  branches of that function that no test reached.
  ([2027-01-01](docs/nightly-log/2027-01-01.md))
- B-33 — the execution window's sort reads its two keys once per run instead of
  once per comparison. `buildCases` parsed both operands of every comparison and
  then recomputed each run's duration three times, so what a rebuild cost was a
  property of how disordered the window was rather than of how big it is:
  `Date.parse` per rebuild goes **2,192 → 408** at the default 120-run window and
  **9,416 → 1,700** at the documented 500-run ceiling, and `buildCases` **0.423 →
  0.202 ms** and **1.751 → 0.981 ms** (median of fourteen interleaved pairs in both
  directions, the new code winning 14/14 at each of four input shapes). The built
  window's JSON is byte-identical before and after, on the single thread that also
  answers the ingestion webhook.
  ([2026-12-25-4](docs/nightly-log/2026-12-25-4.md))
- B-32 — the dead-key sweep gains a THIRD rule, and the catalogue arc closes: a
  slice handed to a component is judged through the prop's own type annotation
  (`Dictionary['landing']['diagram']`), so the four leaves under a member that
  IS read are gone — `landing.diagram.free` and the three `landing.zones[].body`,
  4 leaves and 410 characters. Every path is judged twice, by the annotated
  binding and by a census of every site in the corpus that names it, and one
  unaccounted site withdraws the path. Eager chunk 442,725 → 442,281 bytes,
  129.59 → 129.43 kB gzipped; the render-blocking stylesheet is byte-identical,
  hash included, and twenty screens render the same 207,746 characters with 38
  of 38 surviving `landing` values proved on screen.
  ([2026-12-25-3](docs/nightly-log/2026-12-25-3.md))
- B-25 — thirteen catalogue members nothing reaches are gone: nine of
  `landing` in the code-analysis vocabulary and four of `common` in the
  console's, which were vouched for by identically named keys of other sections
  of the SAME catalogue. The sweep gains a reader of accessor expressions — it
  reads the corpus as a syntax tree, follows an alias (`const l = t.landing`
  then `l.diagram`), and withdraws from any section whose reads it cannot
  account for rather than calling a member dead. Eager chunk 445,230 → 442,725
  bytes, 130.48 → 129.59 kB gzipped; the render-blocking stylesheet is
  byte-identical and twenty screens render the same 207,742 characters.
  ([2026-12-25-2](docs/nightly-log/2026-12-25-2.md))
- B-25 — the code-analysis vocabulary loses 63 keys no screen could reach, and
  the sweep that forbids them now names all four catalogues and reads every
  segment of a key's path instead of the last. Eager chunk 449.36 → 444.99 kB
  raw, 131.93 → 130.41 kB gzipped; nothing rendered changes.
  ([2026-12-18](docs/nightly-log/2026-12-18.md))

### Changed
- B-42 (part) — `themes.test.ts` measures `.soc-claim` against every ground a
  queue row really paints, both sides read off the stylesheet. The pill sweep
  cannot reach anything that is not a pill, and the mutation that put `--faint`
  back into that rule survived the whole console suite while the browser read
  80 readings under AA. ([2027-01-02](docs/nightly-log/2027-01-02.md))
- The browser smoke waits for a screen to go QUIET before it counts
  disclosures, and allows the notes route's 503 through a probe resolved
  against the running server. `inflight > 0` answers *is a request open now*,
  which is also what it reads before a screen has asked for anything: Settings
  was counted with 1 disclosure instead of 5, and six kilobytes of eager chunk
  were enough to trip a race that had been there all along.
  ([2027-01-02](docs/nightly-log/2027-01-02.md))
- Project management moved to the SDLC pipeline structure: `ROADMAP.md`
  (short), `docs/DEVELOPMENT-PLAN.md`, `docs/BACKLOG.md`, `DECISIONS.md`,
  `docs/nightly-log/`, this file. `CLAUDE.md` cut from 543 KB to a short
  operating guide; its traps table is `docs/traps.md`, its long-form product
  description `docs/architecture.md`. (D16, D17)

### Security
- X2.4 — an address the entry point refused travels to the assistant fenced
  and bounded. ([2026-12-15](docs/nightly-log/2026-12-15.md))
