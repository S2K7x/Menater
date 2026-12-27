# MENATER — threat model

The Phase 4 deliverable of `docs/DEVELOPMENT-PLAN.md`, and its exit gate is not
*« a threat model exists »*: it is **each threat linked to the control that
answers it and the test that enforces that control**. So every row below names a
file, a symbol declared in that file, and a test file that runs in CI.

Those links are checked. `dashboard/server/threat-model.test.ts` parses this
document on every `npm test` and fails if a control file has moved, if a symbol
it names is no longer declared, if a test file has gone, or if a test it leans
on is not collected by its half's vitest configuration. **A reference in this
document is therefore a measurement, not a claim** — which is the only way a
document like this is worth more than nothing a year after it is written
(`.claude/rules/docs.md`).

**What this document is not.** It is not a pentest report and it is not a
statement that MENATER is secure. § 5 is the list of what is NOT covered, with
the backlog id of each, and it is deliberately the longest section to read
carefully.

---

## 1. What is worth attacking

| Asset | Why it is worth something | Where it lives |
|---|---|---|
| The power to isolate a machine | The one irreversible thing this product can do. `isolate_host_temporary` cuts a host off the network | `04-Action-Routing`, the approval path |
| The audit log | The product's **only** tamper evidence: who decided what, and who approved it | `soc_audit_log`, hash-chained in the database |
| The alert corpus | Logs, observables and verdicts — an attacker who reads it learns what the SOC saw and what it missed | `soc_run`, `soc_run_step`, the snapshot cache |
| The credentials the console holds | Twelve managed credentials: model keys, chat webhooks (the URL *is* the credential), the database password, the ingestion secret, the MCP token | `config.json`, the credential store, the environment |
| Analysed source code | A scan reads a repository that is not ours, and sends excerpts of it to a model | VulnPipe's indexer and prompts |
| The console's availability | A SOC console that is down during an incident is the incident | both services |

## 2. The adversaries this model takes seriously

1. **Whoever authored the log.** A security log is a record of an adversarial
   interaction: the attacker chose the user agent, the filename, the process
   name and the host. They do not need any access to this console to put text
   into it — they only need to be detected. **This is the adversary this
   product is shaped around**, and most of § 4 answers them.
2. **Whoever authored the scanned repository.** The same, on the other half:
   VulnPipe reads code to find flaws in it, so the code it reads is hostile
   input by construction.
3. **Anything that can open a socket to the published port.** Three doors sit
   outside the console's human lock by design (§ 3), and through a tunnel they
   face the Internet.
4. **A web page the operator happens to open.** The browser is a confused
   deputy: it holds the session and will send it wherever a page asks.

**Explicitly NOT in this model:** an operator who already holds the console
password. A shared password identifies nobody, and `server/auth.ts` says so in
its own header; distinguishing analysts from approvers is `S1.7` and `S2.1`,
and until those land, *everything behind the lock is one trust level*. This is
why approval identity is declarative and why the interface says it is.

## 3. The ways in

`requiresAuth` in `dashboard/server/auth.ts` is three lines, and they are the
whole boundary: a path outside the `/api/` namespace is served without a
session, a path matching the ingestion data plane is exempt, and anything in
`PUBLIC_ROUTES` is exempt. Everything else needs the console session.

This table is re-derived from that source on every run, **in both directions**:
a sixth exempt path cannot be added without this document gaining a row, and a
row cannot claim a door is locked when the code lets it through.

| Path | What may reach it | What authenticates it | Human lock |
|---|---|---|---|
| `/` | A browser. Serves the built interface — the login screen is a component inside it, so the lock may not cover it | nothing, by design: the bundle carries nothing an unauthenticated visitor could not read in this repository | no |
| `/assets/` | A browser, for the fingerprinted build output | nothing, same argument | no |
| `/api/auth/status` | A browser, to learn whether a password is set at all | nothing — it answers booleans, never the hash | no |
| `/api/auth/login` | A browser. Rate-limited per address | the console password (scrypt), throttled | no |
| `/api/auth/logout` | A browser | nothing to protect: it destroys a session | no |
| `/api/webhook/soc/alert` | The legacy single alert entry point. An appliance, holding no browser session | a shared secret, compared through `secretEquals`. Closed by default, and an EMPTY secret closes the door rather than opening it | no |
| `/api/ingest/:source` | The per-source alert entry point. Same argument | the same shared secret | no |
| `/api/ingest/sources` | The install snippets an operator reads. **Deliberately not the data plane**, which is why the regex carries a `(?!sources$)` | the console session | yes |
| `/api/mcp` | An MCP client — not a browser, so no session exists to check. Off by default | a bearer token, compared through `secretEquals`, plus the rebinding guard of T-11 | no |
| `/api/snapshot` | Every screen of the console polls it: queue, metrics, health, trace | the console session | yes |
| `/api/settings` | The settings screen | the console session | yes |
| `/api/approvals/:runId/resume` | Approving or rejecting the action a run is waiting on | the console session. **The approver is self-declared**: the lock protects access, it identifies nobody | yes |
| `/api/workflows/variables` | The control that leaves watch-only mode | the console session | yes |

**The `/api/mcp` row's `no` is about the session only, and the distinction
matters.** That endpoint is exempt from the console session — an MCP client has
no cookie to send — and it is refused without its own bearer token (T-12) and
without passing the rebinding guard (T-11). The column answers one question,
*does the console session gate this path*, because that is the question
`auth.ts` answers and the only one this table can be checked against.

## 4. The threats

Read the control column as *file → the symbols in it that do the work*. Every
test named runs in `npm test` on one of the two halves.

| Id | Threat | Control | Test |
|---|---|---|---|
| T-01 | A log line instructs the triage model — the one model call that can propose cutting a machine off the network | `dashboard/server/assistant/sanitize.ts` → `newFence`, `fenced`, `scrub`; `dashboard/server/engine/transforms/decision.ts` → `buildAlertBlock`, `DECISION_SYSTEM` | `dashboard/server/engine/transforms/decision-system.test.ts` |
| T-02 | The same text instructs the console's assistant, or the model of an MCP client reading our answers | `dashboard/server/assistant/sanitize.ts` → `fenceFields`, `UNTRUSTED_ALERT_FIELDS`, `UNTRUSTED_APPROVAL_FIELDS` | `dashboard/server/assistant/assistant.test.ts` |
| T-03 | `host` — the one observable the door neither validates nor caps — travels unmarked into six tool replies and into the three sentences the console composes around a containment proposal | `dashboard/server/assistant/tools.ts` → `alertRow`, `recorded` | `dashboard/server/assistant/untrusted-host.test.ts` |
| T-04 | An address the door REFUSED is still delivered: the case is built from the pre-validation payload, so a rejected `source_ip` carrying prose reaches a model whole | `dashboard/server/assistant/tools.ts` → `alertRow`; `dashboard/server/engine/transforms/ingestion.ts` → `isAddressLiteral`, `validateAlertSchema` | `dashboard/server/assistant/unvalidated-address.test.ts` |
| T-05 | The alert id — raw sender text, required, uncharted — is interpolated into prose the console wrote, inside the block that declares the fencing contract | `dashboard/server/assistant/mcp.ts` → `alertIdNote`; `dashboard/server/assistant/prompt.ts` → `volatileSystemPrompt` | `dashboard/server/assistant/untrusted-alert-id.test.ts` |
| T-06 | A third-party enrichment answer instructs the model. It is not ours either, and it arrives *because* of the attacker's observable | `dashboard/server/assistant/sanitize.ts` → `fenceEnrichment` | `dashboard/server/engine/transforms/decision-system.test.ts` |
| T-07 | Scanned repository code instructs the analysis model — by construction, since reading hostile code is the feature | `VulnPipe/src/shared/untrusted.ts` → `fenceSource`, `UNTRUSTED_CONTRACT`, `fenceNotice` | `VulnPipe/src/prompt-injection.test.ts`, `VulnPipe/src/shared/untrusted.test.ts` |
| T-08 | The console's data is read with no session at all | `dashboard/server/auth.ts` → `requiresAuth`, `API_NAMESPACE`, `PUBLIC_ROUTES`, `INGEST_PATH` | `dashboard/server/auth.test.ts`, `dashboard/server/app-locked.test.ts` |
| T-09 | A forged alert is pushed at the ingestion door — which leads to a model call, an approval request, and possibly an isolation | `dashboard/server/webhook.ts` → `handleAlert`; `dashboard/server/secret-equals.ts` → `secretEquals` | `dashboard/server/webhook.test.ts`, `dashboard/server/refused-ingest.test.ts` |
| T-10 | The console password is guessed, or a wrong-length secret is cheaper to refuse than a right-length one | `dashboard/server/auth.ts` → `throttle`; `dashboard/server/config.ts` → `hashPassword`, `verifyPassword`; `dashboard/server/secret-equals.ts` → `secretEquals` | `dashboard/server/auth-throttle.test.ts`, `dashboard/server/secret-equals.test.ts` |
| T-11 | A web page uses the operator's own browser as a tunnel into the MCP endpoint (DNS rebinding) | `dashboard/server/assistant/mcp.ts` → `originAllowed` | `dashboard/server/assistant/mcp-origin.test.ts` |
| T-12 | The MCP endpoint — alert data, on a published port — is reached without its bearer token | `dashboard/server/assistant/mcp.ts` → `mcpRoutes`; `dashboard/server/secret-equals.ts` → `secretEquals` | `dashboard/server/assistant/mcp.test.ts` |
| T-13 | A body large enough to exhaust the heap, at a door that holds no credential | `dashboard/server/respond.ts` → `readBody`, `BodyTooLarge`, `MalformedBody` | `dashboard/server/body-limit.test.ts`, `dashboard/server/malformed-body.test.ts` |
| T-14 | A body nested deep enough to overflow the stack — `JSON.parse` accepts what `JSON.stringify` cannot survive, and the byte cap says nothing about depth | `dashboard/server/engine/transforms/normalize.ts` → `MAX_PAYLOAD_DEPTH`, `PayloadTooDeep` | `dashboard/server/payload-depth.test.ts` |
| T-15 | One JSON-RPC request amplified into many by its batch array, landing on the methods the rate limiter deliberately does not count | `dashboard/server/assistant/mcp.ts` → `MAX_BATCH_MESSAGES`, `rateLimited` | `dashboard/server/assistant/mcp.test.ts` |
| T-16 | Something we dialled answers without end — a log source, a model provider, a chat webhook — and the console dies growing the heap | `dashboard/server/http.ts` → `readCapped`, `MAX_ANSWER_BYTES`, `ResponseTooLarge` | `dashboard/server/outbound-cap.test.ts` |
| T-17 | A tuning rule's regular expression stops the console. The pattern and subject caps are not a defence: `(a+)+$` is six characters and 15.7 s at 30 | `dashboard/server/engine/transforms/bounded-regex.ts` → `boundedRegexMatch`, `RULE_BUDGET_MS`, `REQUEST_BUDGET_MS` | `dashboard/server/engine/transforms/bounded-regex.test.ts` |
| T-18 | A redirect carries a credential to a host nobody named. Every secret this console sends travels in a header, and `fetch` strips exactly one of them across an origin | `dashboard/server/http.ts` → `fetchWithDeadline` | `dashboard/server/http.test.ts`, `VulnPipe/src/nodes/shared/llm/redirect.test.ts` |
| T-19 | A stored secret is handed back to the browser that may write it | `dashboard/server/config.ts` → `publicView`, `SECRET_PATHS`, `connectionString` | `dashboard/server/pipeline-behaviour-store.test.ts`, `dashboard/server/app.test.ts` |
| T-20 | An internal address is handed to a third-party reputation service — telling a stranger what is inside the network | `dashboard/server/address.ts` → `isPrivateAddress` | `dashboard/server/address.test.ts`, `dashboard/server/diagnostics-address.test.ts` |
| T-21 | The audit log is altered after the fact, or a row is deleted. It is the only evidence of who approved what | `sql/05-audit-log.sql` → `soc_audit_log`, `soc_audit_seal`, `soc_audit_immutable`, `soc_audit_verify_chain`; `dashboard/server/audit-chain.ts` → `verifyAuditChain`, `chainOutcome` | `dashboard/server/audit-chain.test.ts`, `dashboard/server/engine/audit-record.test.ts` |
| T-22 | An irreversible action is executed without a human — by a model answer out of the catalogue, by a verdict that does not earn it, or because a missing setting defaulted to permissive | `dashboard/server/engine/transforms/domain.ts` → `ACTIONS`, `isolationTarget`; `dashboard/server/engine/transforms/decision.ts` → `validateDecision`, `finalizeDecision`, `readShadowMode` | `dashboard/server/engine/transforms/transforms.test.ts`, `dashboard/server/engine/decision-chain.test.ts` |
| T-23 | Silence is read as approval: nobody answers the approval request, and the action goes ahead | `dashboard/server/engine/scheduler.ts` → `WaitScheduler`, `SWEEP_INTERVAL_MS` | `dashboard/server/engine/scheduler.test.ts`, `dashboard/server/engine/engine.test.ts` |
| T-24 | A crash replays a step that already happened — a second isolation, a second notification, a second audit row | `dashboard/server/engine/types.ts` → `NODE_EFFECTS`; `dashboard/server/engine/engine.ts` → `IndeterminateError` | `dashboard/server/engine/replay-policy.test.ts` |
| T-25 | A request reads a file outside the built interface, or a missing asset is answered with the index page instead of a 404 | `dashboard/server/static.ts` → `serveStatic`, `underBuildDir` | `dashboard/server/static.test.ts`, `dashboard/server/app-locked.test.ts` |
| T-26 | A scan target escapes the project it was pointed at, or a repository URL reaches `git` as something other than a URL | `VulnPipe/src/orchestration/scan-target.ts` → `classifyTarget`, `resolveTarget`, `findProjectRoot` | `VulnPipe/src/orchestration/scan-target.test.ts` |
| T-27 | A source file large enough to exhaust the indexer, in a repository chosen by whoever asked for the scan | `VulnPipe/src/indexer/indexer.ts` → `SourceTooLargeError` | `VulnPipe/src/indexer/source-too-large.test.ts` |

### The four shapes those twenty-seven fall into

- **T-01 to T-07 are one threat with seven surfaces.** Untrusted text reaches a
  model. The control is always the same — a per-request nonce fence, invariant
  contract text first and volatile text after — and every one of these rows was
  a *measured defect* before it was a control: the fence existed and did not
  reach the next field over. That is trap family 3 (*the mirror of a rule is not
  the rule*), and it is why the tests for these are written as **subtractions**
  — no page value, no prompt argument, no tool reply field survives
  fence-stripping — rather than as lists of field names.
- **T-08 to T-12 are the doors.** Each is a credential or a boundary check at a
  path that holds no session. The recurring failure here is not a missing
  check: it is a check that *reads* like one. T-11's guard compared two headers
  the attacker supplies, so the one request shape it existed for was the shape
  it passed.
- **T-13 to T-17 are caps**, and the lesson they share is that a cap bounds
  exactly the dimension it is written on: bytes do not bound depth (T-14),
  bytes do not bound a batch count (T-15), a pattern length does not bound
  backtracking (T-17).
- **T-18 to T-27 are the product's own promises.** No irreversible action
  without a human, silence is never consent, nothing is replayed that might
  have happened, and the audit log is evidence. These are not defences against
  an outsider; they are the reasons an operator is allowed to run an LLM in
  front of a containment action at all.

## 5. What is NOT covered

The honest half. Each line carries the backlog id that owns it, and none of
them is closed by anything above.

| Id | Not covered | Why it is still open |
|---|---|---|
| `B-08` | **DNS rebinding reaches the rest of the API.** T-11 closes `/api/mcp`. Every other route is answered to a browser whose `Origin` nothing checks, and no header can tell a rebound request apart — the defence needs an expected-host *configuration*, which is a human's choice | severity `high`, `human: yes` |
| `S1.7`, `S2.1` | **There is one trust level behind the lock.** A shared password identifies nobody, so *who approved this isolation* is declarative. Distinct roles (read / analyst / approver) and an authenticated approver identity are M3 | needs a role model and an IdP choice |
| `B-03` | **`alert_id` is unconstrained at the door** — no charset, no length, no normalisation — and three readers rest on it. T-05 fences it where it reaches a model; it is still raw sender text everywhere else | open, `med` |
| `B-10` | **`finding_id` travels unfenced**, because the model has to echo it back for the answer to be usable | open, `low` |
| `B-13` | **A scan target nobody authenticated.** The card and the launcher accept a repository without asking who may read it | `human: yes`, three options written down |
| `B-15` | **The analysis relay has no deadline on either hop** — the one path in the console that bypasses `fetchWithDeadline`'s deadline half | open; the number is a human's |
| `B-37` | **Five of the six `SECRET_PATHS` have no claim on them.** T-19's control is a whitelist, which is the right shape, and the only assertion that a secret does not come back out covers `webhook.secret`, incidentally, inside a test about something else | new, found writing this document |
| `A1` | **No measurement of how often the model is wrong.** `human_disagreement_rate` over ≥ 50 real alerts is the Phase 2 gate, and the reason `shadow_mode` is `true` by default until it exists | `human: yes` — needs a key and real operators |
| `D18` | **Nothing offline notices the next published advisory.** `npm audit` is deliberately not in CI; the floors in `lockfile.test.ts` refuse a regression and cannot refuse a discovery, which four nights have now measured | a decision, not a night |
| — | **No review by anybody but this project.** Every measurement above was taken by the people who wrote the code | stated so it is not mistaken for an audit |

## 6. How this document is kept honest

`dashboard/server/threat-model.test.ts`, on every run of the console suite:

1. The threat table parses, and **has at least twenty rows** — a parse that
   reads nothing fails rather than passing over nothing.
2. Every row names at least one control file, one symbol and one test.
3. Every control file exists; every symbol is **declared** in one of its row's
   files (comments stripped first, so a mention is not a declaration).
4. Every test file exists **and is collected** by its half's vitest
   configuration, read out of `vitest.config.ts` rather than remembered.
5. § 3 is a subtraction over `auth.ts`'s own three rules, asserted in both
   directions, with a floor on the catalogue it read.

What it does **not** do, and what no offline test can: say whether a control
actually works. That is what the test files themselves are for, and why this
document names them instead of describing them.

---

*Written 2026-12-27 (`B-TM1`). Amend a row when the code moves; the guard will
tell you which one.*
