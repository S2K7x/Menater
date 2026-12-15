---
paths:
  - "VulnPipe/**/*.ts"
  - "dashboard/src/vulnpipe/**"
---

# VulnPipe (code analysis)

- See `VulnPipe/CLAUDE.md` for the service's own architecture.
- Repository code is attacker-controlled text: everything interpolated into a
  prompt is fenced (`src/shared/untrusted.ts`); cache keys are taken over the
  question with the fence markers removed.
- **Never add a new detection type on your own initiative** — that is a
  project, decided by a human (backlog V2.1).
- Cache keys carry the exact text shown to the model, the provider, the model
  and the output schema. In doubt, the cache stays silent.
- Model adapters: classify the status before parsing; read the body as text;
  the three body states (unread / empty / present) are three sentences;
  `describeFetchError`'s vocabulary matches the console's (tested).
- Prices are computed from the prompt actually built (`idorSystemPrompt(...)`),
  never from a fragment constant.
- Node 22 (tree-sitter compiles from source against Node 24's headers).
- The VulnPipe stylesheet carries no tokens and no globals; its element
  selectors are scoped under `.vp-embed`.
