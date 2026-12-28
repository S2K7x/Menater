-- ---------------------------------------------------------------------
-- Case triage — the state a HUMAN puts on a case (S1.1).
--
-- WHAT THIS IS NOT. `CaseState` (`ingested` … `refused`, `failed`) is derived
-- from the engine's own journal: it says where the case is in the chain. It
-- cannot say whether a person has picked the case up, because nothing in the
-- journal records that. So a case awaiting a decision looks identical whether
-- nobody has opened it or an analyst has been digging into it for twenty
-- minutes — which is the collision S1.1 exists to stop: two analysts working
-- the same alert, each believing nobody else is.
--
-- WHY `open` IS A STORABLE VALUE AND NOT JUST THE ABSENCE OF A ROW. A case
-- nobody has touched has no row, and that absence IS `open` — but an analyst
-- who takes a case and then hands it back has made a decision, and a DELETE
-- would erase it. Both spellings therefore exist, and they are distinguishable:
-- a row carries `changed_at`, the absence of one does not.
--
-- WHY THERE IS NO HISTORY TABLE HERE, unlike `soc_tuning_rule`. That table's
-- header argues the history is not optional because a tuning rule decides that
-- alerts stop reaching a human — a standing, invisible effect. A triage status
-- decides nothing in the pipeline: it executes no action, suppresses no alert
-- and reaches no node. What it answers is "does somebody have this right now",
-- which is a question about the present, and an UPSERT answers it. If the
-- question ever becomes "who had it last Tuesday", that is a second table and
-- its own argument.
--
-- THE SCHEMA IS NOT APPLIED TO AN EXISTING DATABASE. Files in `sql/` run on a
-- database's FIRST start only (`docker/init-db.sh`). An install upgrading to
-- this version has runs and no `soc_case_triage`, and the console must say
-- "unknown" rather than "nobody has this case" — see `attachTriage` in
-- `server/snapshot.ts`. Applying it by hand is one `psql -f`.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS soc_case_triage (
  -- The case, by the identifier every other table keys on. No foreign key:
  -- `soc_run.alert_id` is not unique (an alert produces five runs) and
  -- `soc_ingested_alerts` holds only what passed the door, while a case the
  -- door REFUSED is exactly one somebody may want to mark closed.
  alert_id    text         PRIMARY KEY,
  status      text         NOT NULL,
  changed_at  timestamptz  NOT NULL DEFAULT now(),
  -- The provenance of the claim, not a person: the console's access lock
  -- protects access and identifies nobody (`DECISIONS.md` D13), so the one
  -- honest value today is `console_self_declared` — the same word the approver
  -- record carries, and the field S2.1 fills in when there is an identity to
  -- put in it. NOT NULL so a row can never be silently anonymous; the value is
  -- written by the server and never taken from the request.
  changed_by  text         NOT NULL,

  CONSTRAINT soc_case_triage_status_known
    CHECK (status IN ('open', 'in_progress', 'closed'))
);

-- ---------------------------------------------------------------------
-- Rights of the application role.
--
-- No DELETE: `open` is a value, so handing a case back is an UPDATE and there
-- is nothing a deletion would express that the table cannot. Removing a row
-- would un-claim a case with no record that it had ever been claimed.
-- ---------------------------------------------------------------------
REVOKE ALL ON soc_case_triage FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON soc_case_triage TO n8n_soc;
REVOKE DELETE, TRUNCATE ON soc_case_triage FROM n8n_soc;
