-- ---------------------------------------------------------------------
-- Investigation notes — what a human WROTE about a case (S1.2).
--
-- WHAT THIS IS, BESIDE `soc_case_triage`. That table answers "does somebody
-- have this case right now", a question about the present, with one row per
-- case and an UPSERT. This one answers "what has anybody worked out about it",
-- which is a question about the past — so it is many rows per case, it is
-- APPEND-ONLY, and the grant is what enforces that rather than a convention:
-- `SELECT, INSERT` and nothing else. The argument `40-case-triage.sql` makes
-- against a history table does NOT carry across (`DECISIONS.md` D30's last
-- sentence): there, the history would duplicate a fact about the present; here,
-- a note IS the history, and an UPDATE would let somebody rewrite what an
-- analyst concluded while an incident was open.
--
-- WHY `id` IS A `bigserial` AND NOT A TIMESTAMP KEY. Two notes written in the
-- same millisecond are two notes, and `created_at` alone cannot order them.
-- The read is `ORDER BY created_at, id`, so the sequence breaks the tie and
-- the card renders the same story every time. `pg` hands a `bigserial` back as
-- a STRING (see `docs/traps.md`), which is what the store keeps it as:
-- `Number()` on it would silently lose precision above 2^53.
--
-- WHY THE BODY IS CAPPED IN THE DATABASE AND NOT ONLY AT THE ROUTE. The route
-- cap and this CHECK are the same number read from two places, and
-- `case-notes.test.ts` asserts they agree in both directions: a cap raised on
-- one side only is either a refusal of a body the database would have taken,
-- or a 500 from Postgres on a body the route accepted. The number itself
-- bounds a table nothing can clean — `readBody`'s 256 kB cap is per REQUEST,
-- and says nothing about how many requests a table with no DELETE will hold.
--
-- THE SCHEMA IS NOT APPLIED TO AN EXISTING DATABASE. Files in `sql/` run on a
-- database's FIRST start only (`docker/init-db.sh`). An install upgrading to
-- this version has runs and no `soc_case_note`, and the notes route must say
-- that it could not READ rather than answer "no notes" — see `server/
-- case-notes.ts`. Applying it by hand is one `psql -f`.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS soc_case_note (
  -- The order the notes are read in, and the tie-break `created_at` cannot be.
  id          bigserial    PRIMARY KEY,
  -- The case, by the identifier every other table keys on. No foreign key, for
  -- the reason `40-case-triage.sql` gives: `soc_run.alert_id` is not unique and
  -- `soc_ingested_alerts` holds only what passed the door.
  alert_id    text         NOT NULL,
  body        text         NOT NULL,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  -- The provenance of the note, not a person: the console's access lock
  -- protects access and identifies nobody (`DECISIONS.md` D13), so the one
  -- honest value today is `console_self_declared`, written by the server and
  -- never taken from the request. S2.1 is what puts an analyst in it.
  created_by  text         NOT NULL,

  -- A note with nothing in it is not a note, and the same two numbers are
  -- declared in `server/case-notes.ts`. `char_length`, not `length` of bytes:
  -- the route measures characters too, so an accented note is not refused for
  -- being accented.
  CONSTRAINT soc_case_note_body_bounded
    CHECK (char_length(body) BETWEEN 1 AND 4000)
);

-- The one read this table has: every note of one case, oldest first. The index
-- carries the sort so the read does not, and `id` is in it because it is the
-- tie-break, not decoration.
CREATE INDEX IF NOT EXISTS soc_case_note_by_case
  ON soc_case_note (alert_id, created_at, id);

-- ---------------------------------------------------------------------
-- Rights of the application role.
--
-- APPEND-ONLY IS A GRANT HERE, NOT A HABIT. No UPDATE: a note is what somebody
-- concluded at a moment, and editing it would rewrite the record of a human
-- decision while the incident it belongs to is still open. No DELETE, for the
-- same reason `soc_case_triage` has none. `soc_audit_log` is the stricter
-- cousin — it has a trigger as well — and this table does not claim that
-- strength: it claims only that the application cannot change what it wrote.
-- ---------------------------------------------------------------------
REVOKE ALL ON soc_case_note FROM PUBLIC;
GRANT SELECT, INSERT ON soc_case_note TO n8n_soc;
GRANT USAGE ON SEQUENCE soc_case_note_id_seq TO n8n_soc;
REVOKE UPDATE, DELETE, TRUNCATE ON soc_case_note FROM n8n_soc;
