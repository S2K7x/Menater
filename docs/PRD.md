# MENATER — Product requirements

Short by design: what the product is for, for whom, and how we know it works.
The how is in `docs/architecture.md`; the decisions in `DECISIONS.md`.

## Problem

A small security team receives more alerts than it can read. Most are noise;
the few that matter arrive buried among them. An LLM can triage the volume —
but an LLM reading logs is reading text **an attacker wrote**, and an LLM that
can act on what it reads is a liability. Separately, the flaws that become
tomorrow's incidents sit in code nobody has the time to review.

## Users

| Persona | Needs |
|---|---|
| **SOC analyst** (primary) | A queue sorted by what needs a human, an incident card that explains itself, a fast path to approve or reject a proposed action |
| **Approver / team lead** | To be asked before anything irreversible, with the reasons; to trust that silence never acts |
| **Detection / platform engineer** | To plug a source (Wazuh, any JSON sender) without a code change, tune what is normal, and see broken chains |
| **Developer / AppSec** | To scan a repository for access-control flaws before release, at a known price |

## Goals (MVP)

1. Triage every incoming alert through a guarded pipeline, in **shadow mode by
   default**, and make every decision auditable (hash-chained).
2. Never execute an irreversible action without explicit human approval; the
   action catalogue is closed.
3. Show what the pipeline did, including what failed and what never arrived —
   *a failure must never look like a success*.
4. Connect the two halves: a flaw can become a case, an incident can offer the
   code it is about (J0).
5. Install with `docker compose up`, no third service required.

## Non-goals

- Becoming a SIEM, a ticketing system or an EDR (we integrate, E1–E3).
- Autonomous action before the disagreement rate is measured (A2 after A1).
- An assistant that can change anything (read-only by construction).
- Guessing: no invented defaults, no fuzzy asset matching.

## MoSCoW

| Must (MVP, M0–M3) | Should (M4) | Could (later) | Won't (now) |
|---|---|---|---|
| Guarded triage, shadow mode, approvals with deadline, audit chain, ingestion (push/pull), tuning rules, Tracking, J0 links, case status & notes, scan history, roles & authenticated approver, threat model | CI integration for scans, PR comments, global search, notifications | Correlation at scale, scheduled reports, more detectors and languages | Multi-tenant, autonomous isolation |

## Success metrics

| Metric | Target |
|---|---|
| `human_disagreement_rate` over ≥ 50 alerts | measured, and below the threshold a human sets before A2 |
| Alerts lost (accepted but never cased) | 0 — the Tracking tab shows any |
| Audit chain verification | intact on every check |
| Triage latency (p95, full chain) | ≤ 30 s |
| Suite on `main` | green on every merge |
| Install from `README.md` alone | succeeds on a clean machine (beta gate) |
