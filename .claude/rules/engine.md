---
paths:
  - "dashboard/server/engine/**/*.ts"
---

# Workflow engine and workflows

- Workflows are typed TypeScript definitions; input/output shapes in
  `transforms/domain.ts`. The node catalogue is closed — do not add a node type
  for a transport concern (the poller lives outside the engine).
- **Every non-`pure` node has a wired `error` port.** No node is retried;
  `NODE_EFFECTS` decides replay (`write` is never replayed —
  `IndeterminateError`).
- **`cases.ts` reads exact node ids AND field names** (`NODE_CONTRACT`, also the
  SQL projection). A rename or a new field read must update the contract; the
  projection is checked in both directions. Prove a reader with
  `pipeline-to-case.test.ts` (real workflows, real engine), not a hand fixture
  — and drive live mode when the branch only exists out of shadow mode.
- A junction (e.g. `audit-record`) is fed by transforms that STATE the outcome,
  never by an I/O node's transport receipt.
- `respond` nodes are the sender's answer: `Engine.responseOf()` reads it;
  every door that starts `01-ingestion` (webhook, `injectAlert`, the poller)
  must report what the pipeline decided, not that it started.
- The approval timeout takes the `timeout` port and executes nothing.
- Untrusted text going to the model is fenced (`UNTRUSTED_ALERT_FIELDS`,
  `newFence`), the system prompt is argument-free, the nonce is in the user
  turn.
