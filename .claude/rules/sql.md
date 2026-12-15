---
paths:
  - "sql/**"
  - "docker/**"
---

# Schema and Docker init

- `sql/` runs only on a database's FIRST start. A change to an existing stack
  needs a manual `psql` — say so in the PR and in `docs/architecture.md`.
- Every table the application touches is granted to `n8n_soc` (the role name
  is historic and real). `soc_audit_log` is append-only and immutable: never
  write a migration that rewrites it.
- Never split a SQL file on `;` without stripping comments first.
- Inserts that must be race-safe use `ON CONFLICT`, never `WHERE NOT EXISTS`.
- `pg_isready` checks use `-h localhost` (the init server listens on the
  socket only).
