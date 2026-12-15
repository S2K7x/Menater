---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
---

# Writing tests here

- A test for a fix is RED before the fix. Say so in the PR.
- Never weaken, skip or delete a test to pass. A test asserting the defect is
  corrected, with the reason written where it stood.
- **Provoke the failure, never borrow it**: no assumption about UID, DNS, a
  closed port or the machine's config. Start your own listener; use a path
  under a regular file for `ENOTDIR`.
- **No sleeping**: inject the clock (`vi.advanceTimersByTimeAsync`) or the
  sleep. Count work (calls, bytes pulled, constructors), never milliseconds.
- Use real sockets when the property is the transport's (redirects, framing,
  cut connections) — a fake hands back whatever the test wrote.
- `findBy*` waits for one fact; settle React (`await act(async () => {})`)
  before asserting another property, in both directions.
- Sweeps: strip comments (and imports) before searching, assert a floor on
  what was examined, and assert exemptions in the other direction.
- Mutation check: break the line, see red, restore **from a copy of the working
  tree** (not `git checkout`), and confirm the control test count matches.
- `vitest.config.ts` points `MENATER_CONFIG`, `MENATER_CREDENTIALS`,
  `MENATER_CURSORS` and the database NAME away from the developer's install —
  keep it that way.
