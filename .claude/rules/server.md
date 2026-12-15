---
paths:
  - "dashboard/server/**/*.ts"
---

# Console server (`dashboard/server/`)

- **One production dependency (`pg`).** Do not add one.
- It runs under `node --experimental-strip-types`: no TypeScript parameter
  properties, no enums/namespaces; relative imports carry their `.ts`
  extension. vitest accepts what Node refuses — it breaks at startup only.
- **Bodies in:** `readBody` (256 kB cap, `BodyTooLarge` → 413, `MalformedBody`
  → 400) or `readBodyOrNull` for tolerant routes. Never map every failure to
  one value. Depth and batch counts are capped too.
- **Bodies out:** every outbound response is read through the capped reader in
  `http.ts`; dial through `fetchWithDeadline` (deadline, same-host redirects
  only, no redirect on a write). Errors through `describeFetchError` (cause, not
  "fetch failed") and `describePgError` / `describeQueryError` (`pg` can throw
  an EMPTY message).
- **Status codes:** `lib/api.ts` turns any 401 into "log in again" and a
  502/503/504 used to lose its body — an operator-fixable refusal from an
  upstream leaves as a named 409 or inside a 200 envelope, never a forwarded
  401.
- **Auth:** `PUBLIC_ROUTES` / the `/api/ingest/*` data-plane regex in
  `auth.ts`; secrets compared only through `secret-equals.ts`. The lock guards
  `/api/`, never the page.
- **Never trust the shape of a body** (`normalizeRuleInput`,
  `normalizePolicyInput` first). Every writer of a shared config section goes
  through the same sanitizer (`saveConfig` and `getConfig`).
- **Strings** the server writes are English (`server/i18n.ts`, or literal where
  produced). `server/english-only.test.ts` sweeps them.
- `pg` returns `bigint` and `count(*)` as strings: convert at the store, and
  never treat `"0"` as false.
- A cached object is shared: never mutate a snapshot between two answers.
