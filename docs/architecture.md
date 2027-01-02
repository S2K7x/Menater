# MENATER — architecture and feature reference

The long-form description of the product, moved verbatim out of `CLAUDE.md`
on 2026-12-15 so that the file every session loads stays short. `CLAUDE.md`
keeps the rules; this file keeps the WHY and the per-feature detail. Read the
section for the area you are about to change.

## Contents

1. Stack, pipeline and the design rules (long form)
2. MENATER console — the merge, the tabs, case triage, investigation notes,
   the assistant, ingestion, chat notifications, Lookup, MCP, sub-navigation,
   themes, readability, English only, mobile, navigation
3. Docker — the full stack, and its traps
4. Continuous integration and auto-merge
5. The QA and stress pass on the real stack
6. Known state
7. Settings page and the two credential stores

---

## Stack

- **MENATER console** — `dashboard/`, Vite + React + TypeScript. Node API server
  with **a single production dependency** (`pg`); contains the VulnPipe section
  (`dashboard/src/vulnpipe/`) and the **workflow engine**
  (`dashboard/server/engine/`)
- **Postgres** — engine run log, hash-chained audit, deduplication, tuning
  rules. Schema in `sql/`, applied on the container's first start. **Not the
  pipeline variables**: they live in `config.json` and `runtime.ts` re-reads
  them on every run. `sql/10-engine.sql` does create `soc_variable` and
  `soc_variable_history`, and GRANTs on both, for a feature nobody has built —
  this line claimed it was built for as long as it existed
- **VulnPipe** — `VulnPipe/`, code analysis engine (tree-sitter, LLM,
  arbitration), a separate service on port 4319
- **OpenRouter** for the triage decision, **Slack** for notifications

## Architecture

## MENATER RUNS ITS OWN PIPELINE. THERE IS NO THIRD PARTY.

The six workflows are TypeScript definitions compiled into the console's own
process and executed by `dashboard/server/engine/`. The console reads what they
did from `soc_run` / `soc_run_step` — its own journal — via
`server/engine/cases.ts`.

**Nothing external orchestrates the pipeline, and nothing external is needed to
read it.** No n8n, no workflow platform, no second product that has to be
reachable for an alert to be triaged. What is deployed is three containers:
Postgres, the console (interface + API + engine), and the code analysis.

There is no publish step, so a workflow cannot be half-deployed, renamed in an
editor or left unpublished — a whole family of failures the console used to
have to detect and report simply cannot occur. What CAN still go wrong is the
database, the schema, the model key, the node ids the console reads and the
entry point — five groups, and those are exactly what `Health → Test
connectivity` checks. The catalogue went on declaring the four n8n-era group
titles for as long as they existed; `diagnostics-groups.test.ts` is what now
compares the two lists.

6 independent workflows, communicating by sub-workflow calls, strict JSON
payload.

```
Ingestion → Enrichment → AI Decision → Action/Routing → Audit Log
                                                            ↑
                              Error Handler ────────────────┘
```

The 6th is called from the error branches of any parent, and declared as the
native *error workflow* on the other five. **Never in the normal sequence.**

| Workflow | Engine id |
|---|---|
| 01-Ingestion | `01-ingestion` |
| 02-Enrichment | `02-enrichment` |
| 03-AI-Decision | `03-ai-decision` |
| 04-Action-Routing | `04-action-routing` |
| 05-Audit-Log | `05-audit-log` |
| 06-Error-Handler | `06-error-handler` |

**The approval deadline has a clock.** `04-Action-Routing` suspends on `attente`
for `approval.timeoutMinutes`, and `server/engine/scheduler.ts` is the timer
that makes that number mean something: started in `api.ts` beside the poller,
one sweep at a time, `unref`ed, and it reads `getEngine()` on every tick so a
database configured from Settings is swept with no restart. The expiry takes
the `timeout` port — **never `main`** — so it escalates and executes nothing.
It had no caller for its whole life; see `docs/traps.md`.

---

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
  retried.** The engine reads no per-node retry policy — see `docs/traps.md` for
  the field that claimed otherwise for its whole life. What decides what may be
  replayed is `NODE_EFFECTS`: a `pure` or `read` step interrupted by a crash is
  re-run, a `write` never is (`IndeterminateError`). Checked by
  `server/engine/replay-policy.test.ts`, and by the per-workflow assertion that
  every non-`pure` node has an `error` port wired. Whether the engine SHOULD
  retry is ROADMAP § 7; the answer is not uniform, because the nodes worth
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

---

## MENATER console

`dashboard/` — see [dashboard/README.md](../dashboard/README.md).

### The merge with VulnPipe

**VulnPipe is no longer a product: it is a feature.** No logo, no landing page,
no internal tabs, no separate settings. The console has ten tabs:

| Tab | Contents |
|---|---|
| Alerts | Triage queue and incident card, plus a second view that stacks, per system, its alerts and the flaws promoted out of its code (J0.4). On an install that has left watch-only mode it also says so, in all three of those states, and carries the one button that puts the pipeline back (A5) |
| Code | Run a code analysis and read the report — which says, when the service inventory maps this code to a machine, what the triage queue already holds about it (J0.7). The launcher lists the repositories the inventory declares, so a target is picked rather than retyped (J0.9) |
| Ingestion | **How alerts get in**, in three sections: the delivery architecture (push / pull / the recommended hybrid), the sources on each transport, and the pipeline as it runs — graph, per-step effect, editable variables. It replaced the tab called *Workflow* |
| Rules | Tuning rules: what is normal here, and what should stop reaching a human |
| Tracking | The **unreduced** view: broken chains, runs attached to no alert, searchable log, replay — in three sub-tabs |
| Metrics | The two shadow-mode rates |
| Health | Connectivity diagnostic, injection of a test alert (nine scenarios), and **one-click verification of the audit hash chain** (S1.3) |
| Lookup | Manual threat-intel on one value — IP, domain, URL, hash, email — plus the Pwned Passwords check |
| Guide | Documentation of every feature: seventeen sections in four groups, searchable — the search also reads the glossary, and the groups and sections are HEADINGS, so the longest screen in the product can be navigated by one. Loaded on demand, like the Code tab |
| Settings | Nine areas in sub-tabs, including credentials, log sources, the **service inventory**, the code-analysis engines and the assistant. **What the pipeline DOES is not here**: watch-only mode, the chat channels, the two endpoints and the error-window numbers are pipeline variables, edited on the Ingestion tab where the engine reads them |

**The Tracking tab shows what the stitching hides.** The queue stitches runs by
`alert_id` to display cases; two failures disappear in that reduction, and both
show **green** everywhere else:

| Detection | Signal |
|---|---|
| `broken` — broken chain | The handoff node ran and passed **zero items**. `handoffState()` distinguishes `empty` (the node ran for nothing) from `absent` (it never ran): `nodeOut` conflated both into `null` |
| `empty_input` — sub-workflow started empty | The trigger ran without receiving anything. That is the signature of `mode: "once"` — 8 historic occurrences on this instance |
| `stalled` | Nothing new for 5 min, **outside an approval wait**: the 30 approval minutes are never counted |
| `no_alert_id` / `no_data` | The run exists and appears in no case |
| `diagnostic_probe` / `foreign_workflow` | **Expected**: listed, never counted. Otherwise the tab blinks after every connectivity test, and a permanent alarm stops being read |

Traceability travels **inside the snapshot**, not on a separate route:
rebuilding cases costs one request per run, and both views read exactly the same
batch. `POST /api/replay` refuses if the original payload is unknown, rather
than replaying a reconstructed alert.

**Merged: the interface.** One application, one origin, one lock, one build. The
**Code** tab mounts `dashboard/src/vulnpipe/` on its first open (via
`React.lazy`), then keeps it mounted — changing tab during a scan does not cut
it. **Its stylesheet is deferred with it**: `main.tsx` imports the console's
sheet and no other, so the one render-blocking `<link>` carries no rule for a
tab nobody has opened. See `docs/traps.md` for what the other arrangement cost.

**Two tabs are deferred, for two different reasons.** The Code tab because it is
heavy CODE; the **Guide** because it is heavy TEXT — seventeen sections and a
hundred-odd points, read by one screen and formerly sitting in the catalogue
every module imports. Deferring it takes two changes that each do nothing alone:
the prose moves to `i18n/guide.ts` (read by `DocsPanel` and by nothing else),
and `App.tsx` stops naming `DocsPanel` with a static import.
`i18n/guide-boundary.test.ts` claims both. That also settled
`vulnpipe/diagrams.css`, which was the exception to the paragraph above: the
Guide draws the three code-analysis figures, so their rules follow the component
that renders them — and with the Guide deferred they left the render-blocking
sheet by themselves, exactly as that sheet's own header said they would.

**Its own rules followed later, and only because a sweep finally read a
stylesheet.** `components/docs.css` holds the Guide's twenty-five selectors and
is imported by `DocsPanel` alone; they had stayed in the render-blocking sheet
for the same reason the shadow-comparison screen's had, which is that nothing
in this repository read a `.css` file. `src/css-reachability.test.ts` does, and
it refuses two things in both directions: a class no module can render, and a
selector in the render-blocking sheet that only a deferred chunk can match.

**Not merged: the engines.** VulnPipe stays a service of its own (`VulnPipe/`,
port 4319); `dashboard/server/vulnpipe.ts` relays `/api/vulnpipe/*` to it.
Bringing the analyser into the console API — which deliberately has no
dependency — would have imported tree-sitter and the LLM SDKs for no gain.

`npm run dev` in `dashboard/` starts the three processes (console API, VulnPipe
service, interface). If the analysis service is absent, the section shows a
**503 with the command to run**, not an `ECONNREFUSED`.

What remains: the two flows do not talk *automatically*, and that is a choice
rather than a gap. **A scan finding can now become a case (J0.1)** — the report
carries a *Send to the triage queue* button per finding, and what it sends
enters `01-Ingestion` at the same line a Wazuh alert does. Nothing sends itself:
a human presses it — and the door now opens both ways: **a finding that has
already been promoted says so on the report, names what the queue made of it,
and carries a jump to the case (J0.5)**, read out of the window the browser
already holds, with nothing stored. **And an alert can now OFFER a scan (J0.2)** — a case whose
inferred technique says the way in was the application itself carries the reason
on its card, next to the target and next to what the analysis actually looks
for. It offers; no alert starts a scan on its own, and none ever will.

**And that offer now has its symmetric half (J0.7).** A scan report of code the
service inventory maps to a machine says what the triage queue already holds
about that machine — how many detections, how many are waiting on a human, and
how many say the way in was the application itself — with one button, which
opens the "By system" view. `codeIncidents` in `src/lib/systems.ts` answers it
out of the window the browser already holds: no route, no payload, nothing
stored. It counts only cases the OPERATOR's own inventory answered, because a
promoted finding's `repository` comes out of `extensions` and the derived alert
id does not cover `target` — so `INVENTORY_MATCHES` moved to `src/lib/types.ts`,
where both halves read one declaration of that trust boundary. A miss says
nothing at all: the window is bounded, so *« no alert is about this code »* is
a claim this screen cannot scope.

**And the assistant can finally see that half (J0.6).** Every tool that returns
an alert row carries `repository` — which code this alert is about, and what
made us say so — and `code_lead`, the technique that says the way in was that
code; `search_alerts` searches the service name too, and declares it. The
fourteen getters are unchanged in NUMBER, and the scan-derived half of
`CaseRepository` travels **fenced**, because the inventory's answer is a line an
operator typed and a promoted finding's comes out of `extensions`, which is an
open bag. `INVENTORY_MATCHES` — in `src/lib/types.ts` since J0.7, read by this
server and by the browser — is written as the TRUSTED set so a fifth origin is
marked by default. What does NOT travel is the
*Analyse this code* offer's scope sentence: it has one definition, in browser
code the server deliberately does not read, so the reply states the fact and
makes no offer.

**And one screen now stacks both, per asset (J0.4, first slice).** The Alerts
tab has a second view: the same window re-cut by the system it is about — the
alerts raised against a machine beside the flaws somebody promoted out of the
code the inventory says runs there. `src/lib/systems.ts` groups, and it groups
in the BROWSER: every case is already in the snapshot, so computing it on the
server would send the same alerts twice, past the window gzip can collapse. It
reads the queue and says so: an empty flaw list means nobody promoted a
finding, never that the code is clean, and a case naming neither a machine of
ours nor any code is counted apart rather than filed under a likely system.
**Its second slice carries J0.2 onto that screen**: the block whose alerts say
the way in was the application itself says so, and says what the analysis can
answer, under the offer it qualifies. The offer is made once per block there,
so it was the one place where "which of these ten?" is the entire question and
nothing answered it.

**What does connect them is the service inventory (J0.3).** `server/inventory.ts`
plus a Settings sub-tab: a table an operator fills in, mapping the hostnames
and addresses their alerts carry to the folder or repository that runs there.
The console resolves it onto every case in `snapshot.ts`, so an incident card
names the code running on the machine it is about, and hands that target to
the Code tab with one click.

Three rules hold it up, and they are the reason it is a table and not a
heuristic:

- **Matching is exact.** A hostname or an address, compared case-insensitively
  after trimming, and nothing else — no CIDR, no suffix rule, no resemblance. A
  guessed repository sends somebody to read the wrong code while an incident is
  open, which is § 8's invented default in the worst possible place.
- **An ambiguity is refused at the door.** One identifier under two entries is
  a question, and the save is refused naming the identifier rather than the
  resolver picking a side. So there is no tie-break to get wrong.
- **It resolves, it never acts.** The jump fills the launcher in. Nothing is
  estimated and nothing is scanned until a human launches it — a scan is spent
  money, started from a string in a settings file.

`repository: null` on a case means *the inventory says nothing about this
machine*, never *this machine runs no code*, and the card prints the first by
showing nothing at all: an install that has not filled the table in must not
carry a line nobody can act on at the top of every incident.

**And it now answers a third question, on the screen that asks it by hand
(J0.9).** The Code tab's launcher lists the repositories the operator declared,
under the field they fill: one press puts the repository in the box, nothing is
estimated and nothing is scanned. It needs no observable and no alert — which
is what it was for, because the only path from that table to that box ran
through an incident card, so a team who filled the inventory in and had no
alert yet about the machine could not reach their own code from the screen that
scans code. Folded, with the count in the summary (200 entries is a legal
table), the repository travelling character for character, and a read that did
not answer SAID rather than rendered as an empty table.

**And that table answers two questions, not one (J0.8).** `resolveRepository`
reads it by its identifiers — *which repository runs on this machine* — and
that is the only index it has. `declaredService` reads it by its REPOSITORY
column — *what does the operator call this code* — which needs no observable at
all, and is therefore the one question a promoted scan finding can ask: it
carries a target and no host. `repositoryOf` in `snapshot.ts` is the single
funnel that asks both, so the two origins of `CaseRepository` meet in one
place. **What the second reading must not do is move a trust boundary**: the
scanned target comes out of `extensions`, an open bag no digest covers, so what
it can choose is the ENTRY and never the string — `matched_on` stays
`scan_target`, `INVENTORY_MATCHES` goes on excluding the case, and J0.7's
incident count goes on refusing it. And an inventory CAN hold two entries
pointing at one repository (two services share a monorepo; one service runs on
two machines), which `normalizeInventory` allows on purpose — so when they
disagree about the name, this resolver answers nothing rather than picking one.

**And the flaw itself can now enter the queue (J0.1).** `server/findings.ts`
maps one `ReportFinding` to the canonical alert shape,
`POST /api/findings/promote` hands it to `injectAlert`, and it runs
`01-Ingestion` — one pipeline, one set of guardrails, one audit chain, the same
rule a polled alert obeys. Four decisions hold it up:

| Decision | Why the other answer was worse |
|---|---|
| **A human presses a button** | A scan that raised its own alerts would spend a model call, and downstream an approval request, on a report nobody had read. Same rule as J0.3: it resolves, it never acts |
| **The alert carries NO host** | `isolate_host_temporary` is proposed from `dest_ip ?? host`. A finding says a route is exploitable and nothing about a machine being compromised; leaving `host` absent — which is also simply true — makes `isolationTarget()` refuse, so the contract's own safety property does the work with no second rule to keep in step |
| **Every repository- or model-authored string lands in a FENCED field** | `rule_name`, `raw_log`, `file_path`, `extensions`. You scan code you did not write, so a finding is attacker-influenceable text. `alert_id` is the field that proves the rule: it is not fenced, so it is DERIVED (a hash), never composed from the finding's own strings |
| **The scan run is part of the alert's identity** | See `docs/traps.md`. Keyed on the flaw alone, a finding fixed in January and regressed in June could never be triaged again |

**The case now names the code it came from.** `scanRepository` in
`server/findings.ts` reads the scanned target back out of `extensions` — in the
file that writes it — and `snapshot.ts` asks it before the inventory, so a case
opened from a scan carries a `repository` the inventory could never have
resolved (it is keyed on machines, and this alert has none). The card shows the
target and its *Analyse this code* button opens the Code tab on it. `service`
was `null` there for its whole life, on the grounds that nobody had told us what
the service is called — **and the operator's own inventory had, all along**:
J0.8 looks the scanned target up in that table by its repository column, so the
name travels when they declared it and stays absent when they did not.
`matched_on` is still `scan_target`, so nothing about what this case is trusted
for has moved.

**J0.2 — and the offer says WHY, and what it can answer.** The *Analyse this
code* button used to appear on every case the inventory matched: the same offer
on a brute force against SSH as on an exploited endpoint. `server/engine/code-lead.ts`
reads the alert's own inferred techniques and answers whether any of them says
the way in was the application's code — today that is T1190, which `attack.ts`
did not have, because its nine rules are all about credentials, hosts, tooling
and traffic. The card then says so, and says in the same breath that the
analysis looks for broken access control and will not tell you whether an
injection is possible: an offer that does not name its scope buys a report
whose silence reads as *nothing wrong*. **Both sentences are on the system
block too, since J0.4's second slice** — the offer is made once per block
there, so "which of these ten?" is the whole question that screen asks. It is
shown only where a repository is
also named — a sentence about code with no code to point at is the line nobody
can act on that J0.3 refuses. It resolves, it never acts.

### Case triage — the second state, and the one a human owns

**`CaseState` cannot say whether anybody has picked a case up.** It is derived
from the engine's journal (`server/engine/cases.ts`), and reading a screen
produces no run — so a case sitting at *Awaiting approval* reads exactly the
same whether nobody has opened it or an analyst has had it for twenty minutes.
Two analysts then work the same alert, each believing nobody else is. That is
what `S1.1` names, and the remedy is a second axis rather than a wider ladder:
a status a person sets, stored apart from anything the pipeline wrote.

| Where | What |
|---|---|
| `sql/40-case-triage.sql` | `soc_case_triage` — one row per `alert_id`: `status`, `changed_at`, `changed_by`. `SELECT`/`INSERT`/`UPDATE` to the application role, **no `DELETE`** |
| `server/case-triage.ts` | the store: one `SELECT` per rebuild of the window, one `ON CONFLICT` upsert per write |
| `server/snapshot.ts` | `attachTriage` — the one funnel, in the LIVE branch only, so the queue and the card can never disagree |
| `POST /api/cases/:id/triage` | `{ "status": "open" \| "in_progress" \| "closed" }`, behind the access lock like every other write |

Three things about it are decisions rather than details.

**`open` is a value, and the absence of a row is also `open`.** A case nobody
has claimed is open; an analyst who takes one and hands it back has made a
decision, and a `DELETE` would erase it. The two are told apart by
`changed_at`, which is `null` for a case that was never taken — which is why
the write sets the timestamp explicitly instead of leaving it to the column
default, since a default does not re-run on an `UPDATE`.

**`triage: null` is not `open`.** `open` is an answer: the table was read and
holds no claim, so nobody is working on this case. `null` is the absence of an
answer — no database, the sample set, or a table the read could not reach. The
store therefore THROWS rather than answering an empty map, `attachTriage`
leaves every case `null` and hands the cause back, and the Health tab prints
it. **That path is the normal one on an upgrade:** files in `sql/` run on a
database's FIRST start only, so an install moving to this version has a full
journal and no `soc_case_triage` at all, and the finding names the file to
apply. One `psql -f sql/40-case-triage.sql`.

**It records a claim, not a person.** `changed_by` is written by the server as
`console_self_declared` and never read off the request: the access lock
protects access and identifies nobody (`D13`), so a body able to name an
analyst would be writing an authentication that never happened. Which analyst
holds a case is `S1.7` and `S2.1`; what ships today is *somebody holds it, and
since when*, which is the half that stops the collision.

The route refuses before it writes: an unknown status costs no round trip, and
neither does an `alert_id` the console cannot see — `B-03` records that nothing
constrains that identifier at the door, so a route that wrote a row for any
string would let anyone past the lock fill a table with no `DELETE`. The limit
that buys is stated in the refusal: a real case that has aged out of the window
cannot be marked closed.

### Investigation notes — the history, and why it is a different shape

**`S1.2` is the mirror of `S1.1`, not a copy of it.** The triage status answers
*does somebody have this case right now* — a question about the present — so it
is one row per case and an upsert. A note answers *what has anybody worked out
about it*, which is a question about the past: many rows per case, and
**append-only**. `D30`'s last sentence left this open deliberately; `D31` is the
answer.

| Where | What |
|---|---|
| `sql/41-case-notes.sql` | `soc_case_note` — `id` (`bigserial`), `alert_id`, `body`, `created_at`, `created_by`. `SELECT`/`INSERT` to the application role and **nothing else**: `UPDATE`, `DELETE` and `TRUNCATE` are revoked |
| `server/case-notes.ts` | the store: one ordered `SELECT` per card, one conditional `INSERT` per note |
| `GET /api/cases/:id/notes` | `{ alert_id, notes }` — oldest first |
| `POST /api/cases/:id/notes` | `{ "body": "…" }`, behind the access lock like every other write |

**Append-only is a grant, not a habit.** A note is what an analyst concluded at
a moment while an incident was open, and an `UPDATE` would rewrite the record of
a human decision. The store has no method that could, and the role is refused
one: `42501 | permission denied for table soc_case_note`, measured. Retracting a
note is a SECOND note.

**An empty list is a positive claim.** `[]` on a card says *nobody has worked on
this case yet*, and the analyst who believes it starts the investigation from
scratch. So `notesOf` THROWS rather than answering an empty list, and the route
answers a named 503 — never a 200 with nothing in it. **That path is the normal
one on an upgrade:** files in `sql/` run on a database's FIRST start only, so an
install moving to this version has a full journal and no `soc_case_note`, and pg
answers `relation "soc_case_note" does not exist`. One
`psql -f sql/41-case-notes.sql`.

**Notes do not ride the snapshot, and `triage` does.** The number of notes on a
case is unbounded and the snapshot is cached for fifteen seconds, so a note
written now has to be readable now. There is therefore no `AlertCase.notes`, no
funnel in `snapshot.ts` and no Health finding for an unreadable note table — the
route's own 503 is the report, and it is the one difference from the triage
status worth holding onto.

**Two caps, and both exist because nothing can clean this table.**
`readBody`'s 256 kB bounds the REQUEST and says nothing about accumulation. So
the note's length is capped in CHARACTERS — `char_length`, so 4,000 accented
characters are 4,000 characters and not 8,000 bytes — with the same number
declared in the code and in the CHECK and asserted to agree in both directions;
and the notes one case may hold are capped inside the `INSERT` itself, so a
count-then-insert cannot be raced. That ceiling is a bound on **growth**, not an
exact maximum: at READ COMMITTED, concurrent writers at the ceiling can overshoot
by their own number, which the constant's header states rather than implies.

**The order of the two blocks is part of the behaviour.** `GET /api/cases/:id`
is a prefix match, so the notes block is matched BEFORE it — below it, the card
answers `Case NOTE-1/notes not found`, naming an identifier nobody sent. Both
sub-resource routes of a case sit above the card for that reason.

### The screen both halves share — the control on the card, the fact on the queue

`src/components/CaseHuman.tsx`, mounted by `CaseView` under the approval panel
and **always**: "nobody has touched this case" is a fact an analyst needs, and a
block that appeared only once somebody had claimed the case could not be how the
first person claims it. One panel with two blocks, because the two answer one
question between them — *has anybody worked this case, and what did they find* —
and an analyst asks it once.

**Three states, three sentences, and the reassuring one is never the fallback.**
`triage === null` means NOTHING ANSWERED and prints *Not known*; `open` means
the table answered and holds no claim, and prints *Nobody has it*; a notes read
that failed prints the SERVER's reason where the list would have been. The guard
is `triage ?? null` and never `=== null`, because an absent field is `undefined`
and the branch that prints a status then runs on it — that crashed the whole
incident card across twenty of its existing claims, and there is a trap row for
it. The same family one layer out: `call()` casts the parsed body, so a 200
carrying no `notes` array is refused rather than rendered as an empty list.

**The picker is refused when nothing answered; the note form is not.** With no
triage store the write answers 503 and with an unreadable table it throws, so the
press cannot land either way — `CredentialStatus.locked`'s rule, *offering an
input the server will refuse is worse than offering none*. A table the console
could not `SELECT` from may still take an `INSERT`, so the note form stays and
the refusal names itself.

**On the queue the human's claim is a FACT and never a control** (`D35`). The
rows are clickable, so a write control inside one needs `stopPropagation` to work
at all and a mis-press claims somebody else's case in a table granting no
`DELETE`. What is printed is only a CLAIM — `open` is the resting state of almost
every row and a word saying so names nothing, while *nothing answered* is a fact
about the install that the Health block already carries once per screen
(`findingTriageUnreadable`). The word comes from the card's own catalogue, so the
two screens cannot drift into two spellings of one status.

**The marker carries no colour, and that is measured.** A queue row paints four
grounds — `--surface` at rest, `--surface-2` under the pointer, `--panel`
selected and again in card mode at 320 px — so a token carrying text there is
read against all four (`B-31`, `D28`). Over the six palettes only `--fg` (6.45)
and `--green` (4.56) clear AA on the worst of them, and `CLARITY.md` § 6 reserves
green for earned good news. `themes.test.ts` claims that pair against all four
grounds, both sides read off the stylesheet; the pill sweep beside it cannot,
because it is keyed on `soc-pill` in a selector (`B-42`).

### The in-console assistant

A docked chat panel (`src/components/Assistant.tsx`, `server/assistant/`) that
answers questions about **this** installation — "explain alert 1234 simply",
"why is it still waiting?", "what is left to configure?". It is not a tab: the
question is always about the screen you are already on, so it follows you and
receives a typed page context (`{ tab, alert_id }`) that resolves "this alert"
with nothing typed.

**Its whole security model is that it cannot act.** The tool catalogue
(`server/assistant/tools.ts`) is closed, read-only, and holds **fourteen
getters** — the queue and one alert (`list_alerts`, `search_alerts`,
`get_alert`, `find_similar`), what ran and why (`get_trace`, `get_timeline`,
`explain_verdict`), what needs a human (`get_attention`, `get_health`,
`get_metrics`), rules and configuration (`list_rules`, `test_rule`,
`get_setup_state`), and the glossary (`explain_term`). There is no tool that
approves, isolates, closes, replays, edits a rule or writes a setting — the
third closed catalogue in this product, and the strictest. It is the SAME
fourteen the MCP endpoint exposes; there is no second list to audit.

That is not caution for its own sake. An operator asking about an alert is
asking about a log **an attacker composed**; unrestricted LLM access to log
content is measured at an 87% prompt-injection success rate. Three layers, in
order of what actually holds:

| Layer | What it does |
|---|---|
| **No writes in the catalogue** | An injected instruction arrives at a model holding fourteen getters and no verb among them. This is the one that matters |
| **Fencing** (`assistant/sanitize.ts`) | Untrusted fields travel inside `<untrusted:NONCE>` markers with a **per-request nonce** — a log cannot forge a closing tag for a marker that did not exist when it was written. Nothing is deleted: rewriting evidence is the same mistake as filling a gap with a default |
| **The system prompt** | Declares what a fence means. Advisory, and third for a reason — a prompt is not a boundary |

| Point | Detail |
|---|---|
| **Why not MCP for the panel** | MCP adds JSON-RPC negotiation and a hop (300–800 ms) between code and data that share a process. It is the right protocol for exposing the catalogue OUTSIDE the console, which is what `POST /api/mcp` does — over the same `TOOLS`, so there is no second list to audit |
| **The MCP endpoint is off by default** | `server/assistant/mcp.ts`, Streamable HTTP, no SDK: one endpoint, POST only, one JSON response, no sessions — a conforming subset, since the spec lets a server answer `application/json` and requires 405 on a GET it does not stream. Disabled or tokenless it answers **404**; its bearer token goes through `secret-equals.ts`, the one secret comparison in this console — which refuses in the same work whatever length arrives, and does not claim to hide the length (see `docs/traps.md`); **any `Origin` header at all is refused** (DNS rebinding: no legitimate client is a browser, and comparing `Origin` to `Host` compares two headers the caller supplies — see `docs/traps.md`); a batch carries at most **100 messages**, the bound the reference server enforces, because the 256 kB body cap is on bytes and says nothing about the count inside them; tools carry `readOnlyHint`; the fencing contract goes in `instructions`, the only place an MCP server can speak to the model on the other side — and a prompt's `alert_id` argument leaves inside a fence that names its own marker, because a builder is handed a reference phrase and never the value |
| **Four providers, one key each** | OpenRouter, Anthropic, OpenAI, Google — chosen in Settings → Assistant, next to the key it reads. The loop speaks a neutral transcript; `assistant/providers.ts` translates. Only OpenRouter falls back to `OPENROUTER_APIKEY`, because that key IS an OpenRouter key |
| **Changing provider clears the model** | `anthropic/claude-sonnet-4.5` is an OpenRouter name and means nothing to Anthropic. Empty = that provider's default, and the field says which |
| **Anthropic: system prompt is top-level** | In the message list it is rejected or demoted to a user turn — and the whole fencing contract lives in that prompt. Its tool results are USER turns, and consecutive ones must be merged into one |
| **Gemini refuses `additionalProperties`** | Its function declarations take an OpenAPI subset. Stripped for Gemini only — every tool sets it so a model cannot invent a parameter, and dropping it everywhere would weaken the other three |
| **Nothing is persisted** | The whole transcript travels with every turn. Storing threads would create a fourth copy of alert content, outside the audit chain, with no retention policy |
| **The tool trace is shown** | Each answer says what it looked up. An answer an operator cannot check is an answer believed for the wrong reasons |
| **The prompt is two blocks** | Invariant first (argument-free, so byte-identical — it carries the cache breakpoint), nonce and page context after — the page's values **fenced**, every one of them, because the alert id among them is a string the detection's sender chose and nothing constrains it at the door. Anthropic hashes tools → system → messages, so the breakpoint at the end of the stable block caches the tool schemas too |
| **The prompt names every tool, one by one** | Its "what you can do" block described the catalogue in prose, written when there were seven. `TOOLS` reached fourteen and the prose did not move, so half of them — search, similar alerts, the timeline, the verdict story, a rule dry run, the attention roll-up and `explain_term` — were sent as schemas and mentioned nowhere in the instructions that say what to reach for. A prose summary cannot be checked; a list of names can, and `assistant.test.ts` now fails in both directions |
| **Tools of one turn run in parallel** | Safe *because* the catalogue is read-only and closed: no two calls can affect each other, so execution order cannot change a result. Asserted in the tests, not assumed. Plus a per-request memo keyed on sorted arguments |
| **Tool results are bounded** | `sanitize.ts` caps individual untrusted fields; this caps the whole object. Three full cases push the operator's question out of the window — silently, producing a fluent answer about the wrong thing |
| **Retry: transient only** | 429/5xx/529 with exponential backoff and full jitter, `Retry-After` winning when sent. Never 400 or 401 — just as refused two seconds later, on the operator's clock. Every wait is checked against the request deadline, because the other caps count events and a sleeping request produces none |
| **Three caps, not one** | Steps bound reasoning, tool calls bound the fan-out inside a step, a wall clock bounds the request. When a cap fires the loop makes one more call with `tool_choice: none`, so a capped run still produces a sentence instead of an empty bubble |
| **Class prefix `soc-ai-`** | Checked free before it was written. See the `.vp-scope` / `.soc-sources` / `.soc-field span` traps |

---

### The Ingestion tab

`src/components/IngestionPanel.tsx`, `server/ingest/`, control plane under
`/api/ingestion/`.

**« Workflow » named the machinery, not the question.** On this product the word
already meant three things — the workflow editor it once had, the six sub-workflows, the built-in
engine — so someone looking for *how do my alerts reach this console* had no
reason to click it, and someone who did found a graph rather than an answer. The
graph was not deleted: it is the tab's third section, where « what happens once
an alert arrives » follows « how it arrives ».

| Point | Detail |
|---|---|
| **Two transports, and they fail differently** | Push: one network hop, and you are as reliable as the source's own retry policy — a webhook nobody received is a webhook nobody knows about. Pull: half a polling interval of delay, and nothing is lost to a call that never arrived, because the cursor is still where it was. Neither is better |
| **Hybrid is the default because the costs land on different alerts** | A `critical` contained four minutes late was not contained; a `low` triaged four minutes late is a `low`. So `critical`/`high` (P1/P2) take the webhook and `medium`/`low` (P3/P4) are polled — which also bounds the load, since a burst is read in batches WE size rather than opening a thousand requests at us. It is a policy, not a constant: `push` and `pull` alone are one click each |
| **An unrated alert takes the FAST lane** | Severity did not survive normalization ⇒ treat it as urgent. Quietly parking something that might be a `critical` is the failure this product exists to make impossible |
| **Nothing is ever refused for taking the wrong transport** | A P4 on the webhook is accepted and triaged; the reply carries a `delivery` block saying which transport the policy expected. Dropping a detection over a routing preference is « fill a gap with a default » in its harshest form — it replaces the alert with nothing |
| **The push lane cannot be emptied under hybrid** | Checked inline AND last, so it cannot be slipped past by sending `delivery` and `fastLane` in the convenient order. An empty list sends `critical` down the slow lane and looks valid on the way in |
| **The poller lives OUTSIDE the engine** | The node catalogue is closed at sixteen types and has no `trigger.schedule`. Collection is a transport concern; the closed catalogue is a safety property worth keeping closed. A pulled alert enters `01-Ingestion` at the same line a pushed one does — one pipeline, one set of guardrails, one audit chain |
| **The cursor moves only onto data we DELIVERED** | Not onto data we read, and never after an empty or failed poll. Each poll reaches back past it by an overlap, because a source that timestamps at detection and indexes a second later loses that second forever otherwise — and with **no cursor at all** it looks back to the last answer this source gave (`lastPollAt`), never merely one interval, because the backoff can make the gap between two polls half an hour. Capped at 24 h, and what the cap left out is named on the row. See `docs/traps.md`: both halves of that pair were data-loss bugs |
| **A poll that placed nothing is a failed poll** | See `docs/traps.md`. The HTTP call succeeding is not the question |
| **Polls do not pile up** | One in flight per source. A source slower than the interval simply polls less often, which is the honest consequence of being slow — the alternative accumulates requests until the heap gives out |
| **Three bounds, and they measure different things** | `batchSize` bounds what one poll READS; `DELIVERY_CONCURRENCY` (4) bounds what RUNS at once — that one is the smoothing, and it is what push has no equivalent of; `SOURCE_CONCURRENCY` (4) bounds how many sources are dialled together, the `Promise.all`-over-the-window trap this codebase already paid for once. `mapLimit` is shared rather than copied |
| **The response body is capped at 16 MB** | Streamed and counted. See `docs/traps.md` |
| **Failure backoff, announced** | Doubling per consecutive failure, capped at 30 min, jittered downward, cleared by any answer including an empty one. Skipped sources stay in the results carrying their error and the time of the next attempt; "Poll now" ignores the wait |
| **The outbound credential is a NAME from the closed catalogue, and the address stays the one that was typed** | `isManagedCredential` gates the name. Reading an arbitrary environment variable into a header, at an address typed into the same form, is an exfiltration primitive with a save button. The address is `http(s)` only, for the same reason the Lookup tab dials nothing it was handed — and it is checked at save time, on the string an operator typed, which left the other half open: `fetch` follows redirects, so the source could nominate the host its own credential was delivered to. `fetchWithDeadline` follows a redirect only while it stays on that host; see `docs/traps.md` |
| **No draft, no save bar** | Unlike Settings. Every control here is one decision with a visible consequence, and the lane table on screen must never describe a policy that is not the one running |
| **The lane table quotes HALF the interval** | The average added delay is half a polling interval. Quoting the interval overstates it twofold, and that is the number someone weighs a P1 against |
| **Class prefix `soc-ing-`** | Checked free before it was written. See the `.vp-scope` / `.soc-sources` / `.soc-field span` traps |

The source catalogue moved here from Settings → Ingestion rather than being
copied: the same help printed twice is invisible in the code and obvious on
screen. Settings keeps what it SAVES — the mode, the shared secret, the tunnel.

---

### Chat notifications — Slack and Discord

`server/engine/nodes/io.ts` (`makeNotify`, node type `notify`),
`notify.transport` and `notify.minSeverity` in the pipeline variables,
`SLACK_WEBHOOKURL` and `DISCORD_WEBHOOKURL` in the credential store.

| Point | Detail |
|---|---|
| **Three transports, and they are not interchangeable plumbing** | **`slack-bot`** (`chat.postMessage`) routes per channel, so the four channel settings mean something — but it needs an app, scopes and an install. **`slack-webhook`** and **`discord-webhook`** are one secret URL and nothing else, by far the fastest way to get notifications working; both are locked by the platform to one channel, and each has its own payload and its own way of lying about success. See `docs/traps.md` |
| **Discord's rate limit is named, not swallowed** | About 5 requests per 2 seconds per webhook, answered with a 429 carrying `retry_after` in SECONDS. The node says *rate-limited* rather than *refused*: telling a 429 from a 500 is what stops somebody debugging a network that is fine |
| **A webhook URL is a credential, not a setting** | Anyone holding it can post into that channel — it carries its own authorisation, which is why both platforms call it a secret URL. Both live in the 0600 store beside the bot token, on the same closed list, and neither comes back out of the server |
| **`slack-bot` is the default** | A new transport setting must not change what an existing install does. An install that never touches it keeps posting exactly as before |
| **The threshold gates alerts, and it has a consequence** | `notify.minSeverity` is the lowest alert severity that reaches your chat; `off` sends nothing. Below it no approval is REQUESTED — and because nobody was asked, the alert is not left waiting: it escalates at once, the card says why, and no action is executed. Fail-safe, and stated on the screen where the choice is made rather than discovered later |
| **The default notifies about everything** | `low`. So does an unreadable value, and so does an alert whose severity did not survive normalization. A knob nobody set must not quietly silence a console |
| **The decision is made in the transform, not in the I/O node** | `buildApprovalRequest` computes `notify` and the reason, the graph branches on it (`notify?` → `below-threshold`), and the case can therefore SAY why nothing was posted. Deciding it inside `makeSlack` would bury a routing decision in a step nobody reads |
| **Slack failing and Slack being skipped are different facts** | A refused post goes to `notify-failed`; a suppressed one to `below-threshold`. Both escalate without waiting, and they say different things — *"we could not ask"* and *"we chose not to ask"* call for different fixes |

---

### The Lookup tab

`src/components/IntelPanel.tsx`, `server/intel/`, `server/routes/intel.ts`.

**The pipeline enriches automatically, but only what an alert happened to
carry.** Everything else — a value out of a mail, a ticket, a colleague's
message, the second address in a log the parser did not map — meant leaving the
console for four browser tabs. This is those four tabs in one pass, answering
in the vocabulary the rest of the console already uses.

| Point | Detail |
|---|---|
| **The endpoint takes a value and a kind, never a URL** | Fourth closed catalogue in this product, closed for the reason the other three are: an operator points this console at attacker-composed text all day, and a route that fetched what it was handed would be a request forgery with a button on it. `intel/providers.ts` decides every address dialled |
| **Classification is the server's, and forceable** | It decides which quota is spent, so the browser proposes and the server re-derives. A forced kind is still VALIDATED: forcing `ipv4` on `hello` yields `unknown`, not four failed calls |
| **Defanging is an input format** | `hxxp://`, `1.2.3[.]4`, `evil(.)com`, `user[at]corp.com`. Refanged before detection, and the result carries **both** forms — silently querying something other than what was pasted is the surprise that costs an investigation |
| **The enrichment pipeline's three states** | `ok` / `skipped` / `unavailable`, same words. A source with no key is *Not asked*: a question nobody put, not a hole in what is known |
| **`clean` requires a source that ANSWERED** | With no key configured every provider skips. Printing "nothing found" over a value nobody looked at is the exact defect the Tracking tab exists to expose, and it is refused here in the same words. The count of sources that answered sits beside the verdict, never below the fold |
| **404 is an answer** | HIBP says "in no breach" with a 404, Shodan and VirusTotal say "never seen it" the same way. A global "non-2xx is a failure" rule — which the enrichment normaliser legitimately has — would hide the single most common, and best, outcome behind the word *unavailable*. Each provider declares its own answering codes |
| **Three engines, not one** | A single VirusTotal detection out of seventy is the industry's most common false positive. It shows as *Worth a look*. Flagging on it would train an operator to ignore the panel, which is worse than not having it |
| **A key-free source is in the catalogue on purpose** | Shodan's InternetDB and Pwned Passwords need nothing. A feature that shows an empty screen until someone signs up for something is a feature nobody comes back to |
| **The password never leaves the browser** | SHA-1 in `crypto.subtle`, the first five characters of the hash relayed by `GET /api/intel/pwned-range/:prefix`, the match made on the page. The route's regex is `[0-9A-Fa-f]{5}` — one that accepted more is one that can be talked into forwarding a whole hash. The guarantee is asserted in `intel-panel.test.tsx`, on the REQUEST, not on the sentence printed above the field |
| **Why relay at all** | A console on an isolated network reaches the Internet through its server or not at all; and `Add-Padding` (800–1000 records, so the response SIZE stops leaking how common the prefix is) is a header a browser implementation would eventually forget |
| **Memory in RAM, and it says its age** | 1 to 12 h per source. A lookup is an answer about a LIVE thing, so a restart clearing it is correct — and persisting it would make a fourth copy of alert-adjacent data outside the audit chain, which is why the assistant persists nothing either. A cached card carries its age; a failure is never remembered |
| **429 is obeyed, not retried** | The suggested `retry-after` becomes a per-provider cooldown, and the card names the wait. HIBP's limit is per KEY across the whole install: retrying into it takes the feature away from every other screen |
| **Everything the operator can fix leaves as a 200** | `lib/api.ts` turns any 401 into "log in again". A provider's 401 forwarded as a status code would send an analyst to the login screen because VirusTotal's key expired. It leaves as a sentence inside the payload |
| **Shodan's key is a QUERY PARAMETER** | The enrichment node sends it as a `key:` header, which that API ignores. Copying the node would have reproduced the mistake |
| **HIBP refuses a request with no `user-agent`** | With a 403 — next to an api-key header, that reads as "your key is wrong", and sends someone to regenerate a key that was always fine |
| **Class prefix `soc-intel-`** | Checked free before it was written. `.soc-field span.soc-intel-label` names the element too: a bare class (0,1,0) does not beat `.soc-field span` (0,1,1), and that trap has come back twice |

**It writes nothing.** No case, no rule, no audit row, nothing on disk; the
session history lives in the browser tab and dies with it. No alert starts a
scan on its own — J0.2 shipped the OFFER and deliberately not the trigger, and
this tab did not invent a second path into the pipeline either. (A scan finding *can* now open a case, by a
human pressing a button on it: J0.1, `server/findings.ts`.) What it does do is
the smallest honest version of the two halves talking: **every observable on an
incident card carries a jump that opens the tab with the question already
asked.** J0.3's repository jump is the same move in the other direction, and
it is built on the same rule: it opens a screen with a question filled in, it
answers nothing by itself.

---

### Connecting an MCP client

**Settings → MCP** is a four-step install page, and it is the answer to "how do
I set this up on someone else's machine": turn it on, generate a token, copy the
block for your client, press the test button. Nothing is retyped from
documentation.

| The page's rule | Why |
|---|---|
| **The URL comes from the address you reached the console on** | Not from a README. Install on a colleague's machine and the block says their host, because that is the host their browser used. Same rule as the Ingestion tab |
| **The token is generated here and shown ONCE** | The single exception to "a secret never comes back out", and it is a different act: the rule forbids reading back a *stored* secret, not returning one created by this click. The alternative — asking someone to invent 32 random bytes — produces `menater2024` |
| **Four clients, each in its own form** | Claude Desktop (JSON + the stdio bridge), Claude Code (one command), Cursor, VS Code. Offering one and calling the rest "similar" turns five minutes into an afternoon |
| **The test button runs on the SERVER** | The browser cannot test it: the Origin guard refuses browsers on purpose. The console probes its own endpoint over the loopback socket, through the real auth — a test that checked something easier would be worse than none |

What it exposes: **14 tools, 8 prompts, 9 resources**, all read-only. Prompts
matter more than they look — a client that sees ten tool names sees ten getters
and no reason to use them; `explain-alert`, `assess-danger`, `why-waiting`,
`shift-handover` and `what-to-configure` are the questions this console is built
to answer, offered rather than remembered. Resources (`menater://attention`,
`menater://queue`, `menater://alert/{id}`, `menater://glossary`…) are the same
data *attached* by the person instead of *fetched* by the model.

`explain_term` and `menater://glossary` exist because the Guide is browser code
the server cannot read: without them an external agent asked "what is shadow
mode?" answers from its training, confidently, about a different product.

The manual form, for reference — Claude Desktop speaks stdio, so it reaches an
HTTP endpoint through the `mcp-remote` bridge. In
`~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "menater": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote@0.8.3",
        "http://localhost:4400/api/mcp",
        "--transport", "http-only",
        "--allow-http",
        "--header", "Authorization:${AUTH_HEADER}"
      ],
      "env": { "AUTH_HEADER": "Bearer <your token>" }
    }
  }
}
```

| Detail | Why it is written that way |
|---|---|
| **No space around the `:` in the header** | Some clients do not escape spaces inside `args` when they invoke `npx`, and the header arrives mangled. The credential goes in `env` instead. Documented upstream; the env form is safe everywhere, so it is used everywhere |
| **`--transport http-only`** | The console answers JSON and never opens an SSE stream. The default `http-first` strategy would probe for one that is not there |
| **`--allow-http`** | The endpoint is plain HTTP on loopback. Over anything but loopback, put it behind TLS |
| **The version is pinned** | A bridge that silently changes version underneath a security console is a moving part nobody chose to move |
| **Restart Claude Desktop** | The config is read at startup. Nothing appears until it is relaunched |

**The token is the whole access control.** The console publishes its port, so
anyone who can reach it and holds the token can READ the queue, the alerts and
the rules — treat it like the console password. They can change nothing: the
catalogue has no write in it.

---

### Sub-navigation: what splits, and what does not

Settings ran to 620 lines — six stacked blocks, four of them invisible without
scrolling. `components/SectionTabs.tsx` distributes them, and the Tracking tab
follows the same logic. **Three rules decide whether a split helps or hurts:**

| Rule | Why |
|---|---|
| **Nothing hides without leaving a trace** | A counter stays on the CLOSED tab, red if it needs action. Filing a broken chain behind a silent tab would reproduce exactly the defect Tracking exists to expose — a failure that shows green |
| **Content is hidden, not unmounted** | `hidden`, not an unmount: a half-filled field, a search in progress, a scroll position survive a round trip. Unmounting would reset them |
| **You do not split what reads as one piece** | Health and Metrics keep their stacked blocks: their job is to give an overview at a glance, and an overview spread across four tabs is no longer one |
| **The role is a contract, and it is kept** | `role="tab"` promises one stop in the tab order with the arrows choosing inside it, and a panel each tab controls. So: roving tabindex, `ArrowLeft`/`ArrowRight` wrapping at both ends, `Home`/`End`, automatic activation (every panel is already mounted, so walking the bar loads nothing) — and up, down and page keys left to the browser, because the bar is sticky above content that scrolls. Every tab points at a panel that EXISTS, and `panelId` covers the one screen where six tabs share a single region |

Two consequences of splitting Settings, both visible on screen: the draft is
**shared across the sections** (a change made in "Pipeline" saves from
"Console"), so the save bar is **sticky** and carries an "unsaved changes"
indicator. And each sub-tab's subtitle announces the **effect** (applied
immediately / restart required / to copy elsewhere): that was the main information of
the old single page, and losing it in the split would have made the screen worse.

The sub-nav also **scrolls the active tab into view**: the setup checklist sends
you straight to a section, and the bar is horizontally scrollable, so the target
could sit off-frame — the content changed with no tab looking active.

---

### Six themes

`theme/themes.css` — one definition per theme, `data-theme` on `<html>`.

| Theme | Palette |
|---|---|
| `grayed` | Slate and acid green — the historic one, still the default |
| `punk` | Military khaki, red, cream typography |
| `blued` | Electric blue, lime green |
| `attck` | Incandescent orange, signal yellow |
| `acme` | **Light** — cream paper, printer's red |
| `dark` | Near-black grey, application blue |

**This was possible because nothing was hardcoded.** The whole console and the
whole analysis section already went through tokens; only four `rgba()` remained
in the VulnPipe sheet, moved to `color-mix` on `--accent-fg` and `--accent`. A
hardcoded colour is now **immediately wrong**: it will follow none of the six
themes.

| Point | Detail |
|---|---|
| **Every theme redefines the ENTIRE palette** | Inheriting three tokens produces an accident invisible on review — a dark `--faint` left on Acme's cream background. A test refuses any missing token |
| **`--accent-fg` follows the accent, not the background** | It is the text laid ON the accent. A bright yellow accent with a white `--accent-fg` gives a button whose label cannot be read |
| **`--focus` follows what is BEHIND the ring** | Same kind of role, one step further: the focus ring is drawn on five different surfaces and over the border it replaces, so its colour cannot be the theme's identity. It is the accent on four themes and the type colour on the two where the accent measures under 3:1 |
| **No flash** | A script in `index.html` sets `data-theme` BEFORE the first paint. It deliberately duplicates the key and the list (it runs before any module, it can import nothing); a test checks they have not drifted |
| **`color-scheme` follows** | Without it, Acme keeps black scrollbars and dropdowns — the only areas CSS does not paint |
| **No automatic detection** | `prefers-color-scheme` is not consulted: four themes are neither light nor dark but coloured choices |
| **A browser preference, not a server one** | A colour is not a security decision: it does not go through `config.json` |
| **The grid is a radio group, and it behaves like one** | `role="radiogroup"` promises one stop in the tab order and arrows that choose inside it. It kept none of that until C0.32: six stops, six Tab presses to cross, every arrow dead. The chosen theme carries the stop now, and an arrow applies the next palette — which is what a click here already does. See `docs/traps.md` |

**Contrast is tooled, not judged by eye.** `theme/themes.test.ts` computes each
theme's WCAG ratios: text on background and on panel (≥ 4.5), text laid on the
accent (≥ 4.5), **risk palette on panels and inside its own pills** (≥ 4.5),
secondary mentions (≥ 3), and the **focus ring** on every surface it can land on
plus the border it replaces (≥ 3, WCAG 1.4.11). That is the test that counts: a
palette transposed straight from a poster gives ravishing, unreadable pastels —
Attck's failure red had fallen to **2.5:1**, on the screen that depends on it
most. It also revealed an original defect: the historic theme's `--faint` was at
2.77:1 on panels. The ring came later and from the other direction — the suite
measured text, so the one colour a keyboard user navigates by was the one nobody
had measured; see `docs/traps.md`.

### Where the eye lands

Six themes decide the colours; this decides the WEIGHTS. The console had one
visual weight for everything — every panel opened with a mono kicker, an
Archivo Black headline the size of the page title, and a paragraph of
explanation — so a tab whose whole content was "nothing to report" carried
three billboards. When everything shouts, nothing is loud.

| Rule | Detail |
|---|---|
| **Three levels, nothing between them, and each is its own ELEMENT** | The page title (one per screen, `h1`), a section (`h2`), a block inside a section (`h3`). It was h2 / h2 / h3 until C0.36, the title winning its SIZE by specificity (`.soc-panel.soc-page-head h2` at (0,2,1) over `.soc-panel h2` at (0,1,1)) and the outline carrying no top at all. A size may still stay where a level moves — the Settings checklist is an `h2` at the level-3 size — and then the element is named, because a bare class loses to (0,1,1) |
| **What EXPLAINS folds, what REPORTS does not** | A definition, a method note, a how-to goes behind the circled "i" (`Explain`) or a fold (`Fold`). A state, a count, a failure, an incomplete-intelligence banner, an action awaiting approval stays on screen. Filing a failure behind a silent fold reproduces exactly the defect the Tracking tab exists to expose — a failure that shows green |
| **Nothing is deleted** | Folded text is in the DOM and reachable by keyboard. "One click away" and "erased" look identical on a screenshot and are nothing alike for someone searching |
| **A fold says what is inside** | `hint` carries the size — "412 characters", "5 steps", "two hashes". A fold you must open to know whether it was worth opening saves nothing |
| **An explanation must survive out of context** | It is read alone, without the sentence that used to precede it |
| **Good news gets one line** | `soc-quiet`, with a green check. "No broken chain" as a full panel made a calm screen look busy |
| **Grouping, not amputating** | Ten tabs in four groups separated by a hairline. The cost of ten identical buttons is a DECISION cost; the remedy is categorisation. No group titles and no sub-menu — a second navigation level gives back what the grouping just saved, and "no tab inside a tab" still holds |
| **One primitive, both halves** | `Fold` and `Explain` live in `components/Guidance.tsx` and are imported by the VulnPipe section too. One fold shape and one popover shape in the product — a second implementation under a `vp-` prefix would have been two things to learn and two to keep in step. The stylesheet rule stands unchanged: `vulnpipe/styles.css` still carries no tokens and no globals |
| **A heading level is a size AND an outline** | `UsagePanel` and `LiveActivity` titled themselves `h3` while being siblings of the report. Under a real three-level scale that made them level 3 — and it also mis-stated the document structure to a screen reader. Promote by meaning, not by how big you want the text. **The console half of the product then broke the same rule for a year** with no level 1 at all, so a fix stated in one half is not a fix: see `docs/traps.md` |
| **Columns merge by QUESTION, and never shrink the facts** | The triage table shows five columns and eight facts: severity sits inside *Alert* (« what is it » and « how bad » are one question), confidence inside *AI decision* (`0.58` means nothing without the verdict it qualifies), dwell under *Received*. A word that leaves the header keeps its definition — via `<Explain term="…" />` on the header and, for a value repeated on every row, a `title` rather than forty `<details>`. The test claims the three VALUES, not the headers: that is what separates a regrouping from a deletion |

**The working file is [CLARITY.md](../CLARITY.md).** It carries the same rules with
the method behind them: how to measure a screen, why an empty screen must never
be reviewed empty, which screens no browser sweep can reach, and the checklist
before shipping a screen change. Read it before changing or adding any screen;
[DESIGN.md](../DESIGN.md) stays the reference for what things look like.

`readability.test.tsx` asserts the boundary rather than trusting the comments:
the raw log is behind a closed fold, the incomplete-intelligence banner and a
technical incident are not, a metric's value is in the clear and its definition
is not.

### English only

The product was bilingual; it is not any more. The **catalogue machinery was
kept** — a typed catalogue refuses a key added on one side only, and it is what
keeps user-facing strings out of components:

| Catalogue | Covers |
|---|---|
| `dashboard/src/i18n/console.ts` | The whole console |
| `dashboard/src/i18n/guide.ts` | The Guide tab's seventeen sections — split out of the one above so that the longest prose in the product travels with the one screen that reads it, instead of with the first paint |
| `dashboard/src/i18n/dictionary.ts` | Code analysis (inherited) |
| `dashboard/server/i18n.ts` | Diagnostic, chain, sample set, route answers |
| `VulnPipe/src/i18n/messages.ts` | The analysis engine's own messages |

Strings written by the engine — node labels and notes, guardrail messages,
the Slack approval block, the action catalogue — are **not** in a catalogue.
They live where they are produced, and they are English too.

**That last sentence was asserted by nothing until `server/english-only.test.ts`**,
and it was false for twenty-eight of them: a typed catalogue cannot refuse a
string that never asked it anything. The sweep walks every string literal,
template part and JSX text node under `server/` and `src/` through the
TypeScript AST — so comments and regex literals are excluded by construction,
not by a stripper — and refuses an accented letter, a guillemet (`«` `»`: the
English messages here quote with `“ ”`), a French elision (`l'`, `d'`, `n'`) and
a closed list of French tokens that are not English words. What it cannot see is
stated in its own header, and the two things out of scope — the French
**comments** under `server/engine/`, and `VulnPipe/src` — are in ROADMAP § 7.

### Mobile

Horizontally scrolling tab bar, triage table folded into cards (`data-label` on
each cell), 44 px touch targets, `16px` fields to avoid iOS auto-zoom.

### Not getting lost

Per-tab header (with a "How does it work?" link that opens the Guide on the
right section), welcome card on the first visit, a "what awaits you" line at the
top of Alerts, glossary tooltips on the hard words, and a **setup checklist** at
the top of Settings naming what is still missing before an alert can be triaged.

**The address bar names the tab** (C1.1): `#/alerts`, `#/health`, `#/code`.
A copied link opens on that screen, the browser's Back button walks the tabs
somebody came through instead of leaving the console, and the fragment is never
sent to the server — measured, which is the reason it is a fragment and not a
path. It carries the TAB and nothing else: not the open incident, not a
sub-tab. The slug table in `src/lib/route.ts` is the `Tab` type, so neither
half can exist without the other, and the slugs follow the LABELS (`#/lookup`,
not the internal `intel`) while being frozen in code, because a bookmark must
not move when somebody rewords a label.

**A pipeline identifier is never shown raw.** `shadow_logged`, `needs_human`,
`isolate_host_temporary` go through a catalogue; a value outside it is rendered
as-is rather than invented.

The console **has a database** — that changed with the built-in engine. It
executes no security action: the writes are counted, and each is a deliberate
human act.

**Coupling to know about:** the console reads **exact node names**. Renaming
`Finalize Decision + shadow_mode` in the editor makes it blind. From the
Tracking tab, the four handoff nodes (`Execute 02-Enrichment` → `Execute
05-Audit-Log`) and the five sub-workflow triggers are part of the same contract:
they are how a step that ends in "success" while passing nothing is detected.
The *connectivity diagnostic* (Health tab) checks that contract on every run and
names the missing node — the first reflex after any workflow change.


## Docker — the full stack

```bash
cp .env.example .env          # fill in the two passwords
docker compose up -d --build  # → http://localhost:4400
```

Three services: `postgres`, `console` (interface + API + workflow engine),
`vulnpipe`. **Nothing else is required** — no third machine.

| Profile | Command | When |
|---|---|---|
| `tunnel` | `docker compose --profile tunnel up -d` | After setting an ingestion secret |

**The API serves the interface itself** (`server/static.ts`): one image, one
origin, one lock. An nginx alongside would have meant two origins, so a lock
protecting half the application.

| Docker trap | Detail |
|---|---|
| **`tree-sitter` has no `linux-arm64` binary** | On an ARM host, npm compiles from source — and fails against Node 24's **C++20 headers**. VulnPipe is therefore on `node:22-slim` with the compilers confined to the build stage. This is NOT a musl story: moving from Alpine to Debian changes nothing |
| **`:?` in compose is evaluated for ALL services** | Including those whose profile is inactive. A `${TOKEN:?}` on `cloudflared` stopped the default stack from starting |
| **`psql` does not substitute its variables inside a `$$` block** | `:'app_password'` arrived literally at the server. The guard lives in `docker/init-db.sh` |
| **`pg_isready` without `-h`** | During initialisation Postgres listens only on its local socket: the probe answered "ready" before the schema was applied |
| **BuildKit crashes in parallel** | `concurrent map iteration and map write` in the Docker daemon. Build the images one at a time |
| **Docker Hub metadata timeouts** | `load metadata for docker.io/library/node:24-alpine` can fail with `DeadlineExceeded` on a slow network. It is not a code problem; retry the build |

**Containerisation revealed an incomplete schema**: the `n8n_soc` role was
created nowhere (while `05-audit-log.sql` grants it rights), the deduplication
table was declared nowhere in `sql/`, and `soc_metrics_7d()` was called
without existing. Fixed by `sql/01-role-and-dedup.sql` and `sql/20-metrics.sql`.

**The QA pass revealed two more**: no database coordinates reached the console
at all, and `sql/10-engine.sql` — the file holding the engine's own tables —
granted nothing to `n8n_soc`. Both are in `docs/traps.md`. `sql/` files
only run on the **first** database start: applying one to an existing stack is a
manual `psql`.


## Continuous integration, and the merge that follows it

`.github/workflows/ci.yml` and `.github/workflows/automerge.yml`.

**CI is the precondition, not a nicety.** Before it existed, merging on the
checks a PR displayed meant merging on a preview deploy and a secret scan —
see `docs/traps.md`. `ci.yml` runs on every pull request and on every push to
`main`:

| Job | Runs | Node |
|---|---|---|
| `console` | `npm ci`, typecheck, suite, **build** | 24 — `dashboard/Dockerfile` |
| `smoke` | `npm ci`, build, then `npm run smoke` — ten screens of the BUILD in Chromium at 320 px and 1280 px. **47 s**, of which 30 s is the browser download and 4 s the run itself; it is parallel to `console` (60 s), so it costs nothing in wall clock | 24 — the same runtime the console ships on |
| `vulnpipe` | `npm ci`, typecheck, suite | 22 — `VulnPipe/Dockerfile` |

Each half is tested on the Node version it is **deployed** on rather than one
shared version: testing on a runtime you do not ship is a green that vouches
for nothing, and VulnPipe is pinned to 22 precisely because tree-sitter
compiles from source against Node 24's C++20 headers. The build is a third
question and not a repeat: the suite runs under vitest and `tsc --noEmit`
emits nothing, so a Vite build has failed on code both of them accepted.

| Point | Detail |
|---|---|
| **`npm ci`, never `npm install`** | The lockfile is the claim under test, and this repository's journal records `npm install` rewriting `package-lock.json` three nights running. A CI that rewrites its own lockfile tests something the next machine will not get |
| **Auto-merge lives in its own file, triggered by `workflow_run`** | Such a workflow always executes the copy on the DEFAULT BRANCH. As a job inside `ci.yml`, a pull request editing `ci.yml` would be editing the rules deciding whether it may merge itself — the check and the checked would be one file. It also means auto-merge can be switched off without touching the suite |
| **It re-tests rather than merging onto a base it never saw** | The failure mode that is invisible per-PR: two PRs each green against an older `main` can be red together. The base the run tested is compared against the current `main`, and a difference updates the branch — which re-runs CI, and THAT run is the one allowed to merge |
| **Forks and other authors never reach it** | `workflow_run` carries write permissions, so who may reach it is the whole security argument. Same repository, owner-authored, or it stays open |
| **`hold` is the manual override** | A nightly PR is opened as a draft by convention, so a draft says nothing about readiness here and skipping drafts would make the workflow do nothing. The `hold` label is the signal that actually means "not this one" |
| **The branch is not deleted** | An irreversible tidy-up nobody asked for is not part of merging |
| **The smoke is a job, never a test** | `dashboard/e2e/smoke.ts` needs a browser binary. In `npm test` it would SKIP where there is none — the failure mode `server/ci-environment.test.ts` exists for — and in `package.json` its ~150 MB postinstall would be charged to every clone and to both other jobs. It is resolved through `NODE_PATH` and REFUSES BY NAME when it finds no browser and no build. What makes it a net rather than a file is `dashboard/server/smoke-harness.test.ts`, which fails if this job stops running it (D19) |

**The first install is merged by hand.** `automerge.yml` only runs from the
default branch, so it cannot merge the pull request that introduces it.

## Required configuration

**In Docker there is nothing to configure beyond `.env`.** The database, the
application role, the full schema and the three services set themselves up.
Everything below concerns manual installs only.

## The QA and stress pass, on the real stack

Run against `docker compose up` — Postgres, console, code analysis, and nothing
else. Scripts in the scratchpad; the findings are in `docs/traps.md` and
the numbers are reproducible.

| Pass | Result |
|---|---|
| **Functional** | 24 checks, 24 pass: the three ingestion guards, the two-tier contract, Wazuh normalization, deduplication, the full five-stage chain, the fail-safe verdict with no model key, shadow mode, ATT&CK tagging, the connectivity diagnostic, the unreduced trace, and both rates |
| **Stress** | 400 alerts at 50 concurrent — **400/400 accepted, ~134 alerts/s, p95 424 ms**, every chain settled, nothing left `running` |
| **Deduplication race** | 12 simultaneous copies of one `alert_id` → 1 accepted, 11 *already seen*, **zero errors** |
| **Audit chain** | Verified across the whole table: no fork, no altered row, and **zero broken links among the ~500 rows written at 40-way concurrency after the seal fix** |
| **Unit** | 889 tests, typecheck clean |

**Eight defects found and fixed**, three of them serious enough to name here:
the entry point told senders their refused alerts had been accepted; the
deduplication insert was not race-safe and answered 500 under a burst; and the
audit chain's verifier reported broken links on healthy rows because ids were
allocated outside the sealing lock.

**The seal fix is a schema change, and `sql/` only runs on a database's FIRST
start.** An existing stack needs it applied by hand:

```bash
docker compose exec -T postgres psql -U menater -d menater < sql/05-audit-log.sql
```

Rows sealed before it keep their broken links: the table is append-only and
immutable by design, which is the right trade — they cannot be rewritten, and
`soc_audit_verify_chain()` goes on naming them honestly.

---

## Known state

**The 5 blocking defects are fixed and verified in real runs** (see
[docs/archive/ROADMAP-detail.md](archive/ROADMAP-detail.md) § 9). The SQL schema is applied, deduplication works,
the audit hash chain is verified — checked again across 2,644 rows written under
concurrent load, with zero discrepancies.

**What the Docker stack handles by itself**, and used to need manual work:
creating the `n8n_soc` application role and applying the SQL files with their
`GRANT`/`REVOKE`. *(The role keeps that name from the project's history; it is
simply the application's role.)*

**What still needs filling in** — configuration, not defects:
- the model key, in Settings → Credentials or in `.env`. **Without it every
  alert takes the fail-safe verdict**: the pipeline runs, nothing is triaged;
- the enrichment keys, same place;
- a shared secret in Settings → Ingestion **before** opening a tunnel.

The console detects and displays all of it: the **setup checklist** at the top
of Settings, and **Health → Test connectivity**.

**n8n is gone.** The pipeline is the built-in engine, the console reads its own
run journal, and there is no cut-over gate left to satisfy — the thing it
guarded has happened.

---

## Settings page

`dashboard` → **Settings** tab, in sub-tabs. Two effect categories, announced
on the navigation itself:

| Effect | Contents |
|---|---|
| **Immediate** | Access lock, refresh rate, run window, forced demo mode, **pipeline credentials**, the service inventory, code-analysis engines, ingestion, the assistant, MCP |
| **To copy elsewhere** | Database coordinates (local / Supabase / other), and the ingestion snippets for each source |

**There is no third category, and there is no Pipeline area.** A *next
execution* one existed, carried by one sub-tab, and its own pill said *restart
required* — the n8n semantics, where you restarted the instance to pick up its
environment. The eleven fields under it wrote a `config.pipeline` block the
built-in engine reads nowhere, and the sentence promising they *"are pipeline
variables read on every run"* was the defect's own description: they were not.
What the pipeline does is `config.variables`, edited on **Ingestion →
Pipeline**, which is the one store and genuinely is re-read on every run. See
the traps table.

**The database block is the one setting the environment owns.** `DB_ENV` in
`server/config.ts` names six variables (`MENATER_DB_HOST`, `_PORT`, `_NAME`,
`_USER`, `_PASSWORD`, `_SSL`) that win over `config.json` — the reverse of the
precedence the rest of the file follows — and that exception is **total**: the
override is applied on a cold read, on a save, and to what a save writes. So a
field a variable names cannot be changed from here, and the screen shows it
read-only with the variable to go and change instead, the same way the
credential store does. See `docs/traps.md` for what it cost while the override
was applied on the way in and nowhere else.

**A setup checklist heads the page**: the four things missing before an alert can
be triaged, each with its consequence, gone once they are done.

**What the browser is allowed to receive is a closed list, checked in both
directions.** `SECRET_PATHS` names the six fields that must never travel, and
`publicView()` is a **whitelist**: it builds the browser's view field by field
and pairs each secret with a `…Set` boolean, which is what makes a secret unable
to leak by somebody forgetting to delete it from a copy. The half a whitelist
cannot do for itself is the other direction — `ingestion`, `console` and
`inventory` are handed over WHOLE, and `database` is spread and then has one key
removed — so a field added inside any of them is on the wire the moment it is
written, with nobody choosing it. `server/public-view-secrets.test.ts` closes
that: a sentinel planted at every path the catalogue names, absent from
`GET /api/settings`, `PUT /api/settings`, `get_setup_state` and
`connectionString(true)`; and every leaf the view puts on the wire subtracted
against a declared list, over a floor. The chain that makes it structural rather
than careful is the typecheck — no field of `AppConfig` is optional, so the
complete configuration that sweep is driven from fails `tsc --noEmit` until a new
field is filled in, and a filled-in field under a whole-travelling section then
has to be declared or named as a secret. `SECRET_PATHS` is exported for the
reason `DB_ENV` is: one table, two readers.

**And the view is a COPY** (`D34`). Those three sections travelling whole used to
mean they were the cached configuration's own objects, so writing into the view
wrote into the live pipeline — the object the engine and the poller read — with
no save and no cache invalidation. `publicView()` now returns
`structuredClone` of the whole literal, which is a rule with nothing to
remember: a new section is a copy by default. What a new section still owes is a
declaration of its leaves, because that guard points the other way.
`server/public-view-shared-objects.test.ts` walks every object in the view and
requires it to share none with `getConfig()`, names the offenders by path, and
asserts each whole-travelling section deep-equal to the configuration AND a
different object — so a copy cannot be replaced by a smaller view.

### Two credential stores, and the one rule they do NOT share

| Store | Holds | File |
|---|---|---|
| `dashboard/server/credentials.ts` | **Twelve** names. The triage model (`OPENROUTER_APIKEY`); the assistant's four providers, each on its own key (`ASSISTANT_APIKEY`, `ANTHROPIC_APIKEY`, `OPENAI_APIKEY`, `GEMINI_APIKEY`); the three chat transports (`SLACK_BOTTOKEN`, `SLACK_WEBHOOKURL`, `DISCORD_WEBHOOKURL`); enrichment (`SHODAN_APIKEY`, `ABUSEIPDB_APIKEY`, `VIRUSTOTAL_APIKEY`); and `HIBP_APIKEY`, which only the Lookup tab reads | next to `config.json`, 0600 |
| `VulnPipe/src/config/keystore.ts` | The **code analysis** engine keys | `VulnPipe/.vulnpipe/keys.json`, 0600 |

Both hold a **closed list** of variable names — accepting an arbitrary name
would turn the endpoint into a way to inject any environment variable into the
process, `PATH` included. Both take effect **hot**: everything reads
`process.env` at call time, so writing into it is enough.

**The precedence is not the same on the two halves, and it cannot be.** Both
refuse to override a variable the process already had — that is a deployment
decision, and the field is shown read-only with the reason rather than
accepting an entry that would never be used. What differs is where `.env`
lands:

| | Console | VulnPipe |
|---|---|---|
| Precedence | process environment > store — **two tiers** | real environment > store > `.env` — **three** |
| A key in `.env` | **top tier**: `locked`, the store is never applied over it, typing one is refused | **bottom tier**: the store wins, the field stays editable |
| `source` values | `environment`, `store`, `none` | `environment`, `store`, **`dotenv`**, `none` |

The console never reads `.env` itself: `npm run serve` hands it to Node as
`--env-file-if-exists=.env`, applied before any module evaluates, and in Docker
`docker compose` substitutes it into `environment:` on the host. Either way it
has become an ordinary environment variable before `snapshotRealEnv()` can
look. VulnPipe earns its third tier by calling `snapshotRealEnv()` **before**
its own `loadEnv()`, which this half has no way to do. `credentials.ts`'s
banner carried VulnPipe's three-tier sentence for its whole life; see the traps
table. **Do not flatten this back into one rule** — and if the console's
`CredentialSource` ever gains a fourth value, this table is what has to move
with it (`server/credentials-precedence.test.ts` fails until it does).

Settings are written to `dashboard/config.json` (0600 permissions, gitignored).
**Secrets never come back out of the server**: a field shows "set" or "empty",
never the value. Leaving it empty keeps the existing value, and `null` erases.

**A credential patch is all-or-nothing.** `saveCredentials` checks every name
against the closed list and against the process environment before it touches
anything: one refused entry refuses the whole patch, and the live process and
the 0600 file are left exactly as they were. See `docs/traps.md` for what the
one-pass version cost — a 409 over a pipeline already running on the new key.

The access lock is a single password (scrypt, 12 h session, 8 attempts then a
5-minute block). **It protects access, it identifies nobody**: the approver's
identity stays self-declared.

