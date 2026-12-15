# Roadmap

High-level direction. The phases, gates and milestones are in
[`docs/DEVELOPMENT-PLAN.md`](docs/DEVELOPMENT-PLAN.md); every item, with its
id, theme and severity, is in [`docs/BACKLOG.md`](docs/BACKLOG.md); why things
are the way they are is in [`DECISIONS.md`](DECISIONS.md). The 6,000-line
roadmap this file replaced is kept, frozen, in
[`docs/archive/ROADMAP-detail.md`](docs/archive/ROADMAP-detail.md) — code
comments that cite "ROADMAP § n" mean that file.

Positioning: an LLM-driven SOC triage pipeline that is **safe to run** —
guardrails, human-in-the-loop, shadow mode by default — and, in the same
console, a code analysis that finds the flaw before it becomes an incident.

## Done — M0 foundation, and most of M1
- Six workflows on the built-in engine; two-tier alert contract; push / pull /
  hybrid ingestion with Wazuh; enrichment; LLM decision under guardrails;
  shadow mode; human approval with a real deadline; hash-chained audit with
  one-click verification; tuning rules with history.
- Console: ten tabs, one origin, one lock; assistant and MCP endpoint
  (read-only, fenced); Lookup; six themes; English only; mobile; kill switch.
- VulnPipe: indexing, IDOR detection, arbitration, caches, estimate, persisted
  runs, fencing.
- J0 — the two halves talk: J0.1–J0.3, J0.5–J0.9 shipped; J0.4 two slices.
- Docker as the normal install; CI on real Postgres; auto-merge on green.

## Now — close M1, keep the suite green
- Confirm the M1 gate; the last J0.4 slice depends on V1.2 and moves to M2.
- Continuous: one subject per night along the weekly themes (`NIGHTLY.md`),
  drawn from `docs/BACKLOG.md`.

## Next — M2, the investigation workflow
- S1.1 case status and assignment · S1.2 investigation notes · V1.2 scan
  history and diff · J0.4 final slice · S1.5 correlation.

## Then — M3 identity and trust, M4 reach
- M3: distinct roles, authenticated approver (OIDC), asset criticality, the
  threat model.
- M4: GitHub Action and PR comment, server-synced flaw statuses, global
  search, browser notifications, density.

## Later — alpha → beta → 1.0, then evolution
- Alpha needs a human: a real model key, real alerts, ≥ 50 decisions in shadow
  mode (A1). Then beta, RC, 1.0 with SBOM and provenance.
- Autonomy under guardrails (A2–A6, never A2 before A1); scale and
  integrations (E1–E6).
