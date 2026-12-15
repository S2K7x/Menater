---
paths:
  - "dashboard/src/**/*.tsx"
  - "dashboard/src/**/*.css"
---

# Screens and stylesheets (console and VulnPipe section)

Applies when you touch a component or a stylesheet under `dashboard/src/`.

- `CLARITY.md` is authoritative for what goes on a screen, `DESIGN.md` for how
  it looks. Read the checklist in `CLARITY.md` before shipping a screen change.
- **Never review an empty screen.** Mount it with data of the right shape (a
  throwaway preview page under the real wrappers `.soc-app > main > .vp-embed`,
  deleted afterwards). Some screens need a model key to reach (the scan
  report): mount them from a fixture.
- **Specificity:** `.soc-field span`, `.soc-panel h2`, `.vp-embed h3` are
  (0,1,1). A bare modifier class is (0,1,0) and loses: write
  `.soc-field span.my-class`, `.soc-panel h2.my-class`. Add a rule NEXT to the
  one it modifies, never at the end of the file (media queries sit in the
  middle). One declaration of a property per selector — a duplicate copy is
  the one that applies.
- **Class names:** check a name is free before writing it (`grep -rn`). Prefixes
  in use: `soc-`, `vp-`, `soc-ai-`, `soc-ing-`, `soc-intel-`, `soc-inv-`,
  `soc-seal-`, `soc-sys-`. Known collisions: `.vp-scope`, `.soc-sources`,
  `.soc-fold-title`, `soc-chain-`.
- **Colours:** tokens only, never a literal — six themes must follow. The focus
  ring is `--focus`, never `--accent`.
- **Machine values** (paths, URLs, routes, hashes, ids): mono, `text-transform:
  none`, `overflow-wrap: anywhere` (NOT `break-word`, which leaves min-content
  unchanged). Prose wraps at spaces.
- **Reflow:** no horizontal overflow at 320 px (WCAG 1.4.10). Grid/flex items
  need `min-width: 0` or a breakable value; measure in a real browser
  (`mobile: false`, check `innerWidth` is the width you asked for, kill
  transitions before sampling colours).
- **Headings:** one `h1` per screen (the page title), `h2` sections, `h3`
  blocks; no skipped level, including in states you click into. A fold that IS
  its panel's only content gets a heading inside its summary, among the spans.
- **Announcements:** the answer to something the user just did goes in an
  `Announce` region (`components/Guidance.tsx`) that pre-exists its sentence,
  polite. A standing condition is never in a live region. Never inside a
  closed `<details>`. A failure never folds.
- **Accessible names:** an icon-only control needs a label; a control that
  repeats per row names the row; the visible word stays in the name (WCAG
  2.5.3).
- **Composite roles keep their contract** (`tab`, `radio`): roving tabindex and
  arrow keys, a panel that exists for every tab.
- **Strings:** English, from the catalogue (`src/i18n/console.ts`,
  `src/i18n/guide.ts` for the Guide only). A pipeline identifier is never
  shown raw.
- **Requests:** only through `src/lib/api.ts` / `src/vulnpipe/lib/api.ts`
  (`call()` reads the named reason under `error`, `problems`, `detail`). Never
  `.catch(() => setX([]))`: a read that did not answer is not an empty list.
