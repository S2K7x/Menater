---
paths:
  - "dashboard/server/assistant/**/*.ts"
---

# Assistant and MCP endpoint

- **Read-only by construction**: the fourteen getters in `TOOLS` are the whole
  catalogue, shared by the panel and `POST /api/mcp`. Never add a verb.
- Adding or removing a tool updates the prompt's list (`prompt.ts`) and the
  MCP `instructions`; both are tested in both directions. Never state a COUNT
  in operator-facing prose.
- Every value from an alert, enrichment, a repository or the page context is
  fenced with the per-request nonce (`sanitize.ts`); nothing is deleted. Text
  derived from untrusted text is untrusted. Do not fence values that are ours
  and closed (verdicts, action names) — if everything is marked, nothing is.
- Absent observables come back `null`; never hand the model the display dash
  `'—'` or `''`.
- MCP: any `Origin` header is refused; batches ≤ 100; `tools/call` and
  `resources/read` are metered, listings and `completion/complete` are not.
