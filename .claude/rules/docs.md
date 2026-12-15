---
paths:
  - "*.md"
  - "docs/**/*.md"
---

# Project documents

- The pipeline structure (D16): `ROADMAP.md` (short direction),
  `docs/DEVELOPMENT-PLAN.md` (phases, gates, milestones, *Next concrete
  action*), `docs/BACKLOG.md` (the single reservoir, ids), `DECISIONS.md`
  (append rows, never edit old ones), `CHANGELOG.md` (one line per merged
  change), `docs/nightly-log/YYYY-MM-DD.md` (one file per night + index row).
- `docs/archive/ROADMAP-detail.md` is frozen: do not add to it.
- `CLAUDE.md` stays short (< 250 lines, D17). Long-form goes in
  `docs/architecture.md`, traps in `docs/traps.md`.
- Operator documents (`README.md`, `dashboard/README.md`, `VulnPipe/README.md`,
  `integrations/wazuh/README.md`, `.env.example`s, `docker-compose.yml`) must
  not name n8n, even inside an identifier (`n8n-removed.test.ts`); the role
  `n8n_soc` is the one exemption. History files may.
- Do not put test COUNTS in operator documents; `npm test` prints them.
- Documentation describing an unimplemented intention is worse than none:
  check the code before writing a claim.
