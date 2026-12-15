# MENATER — Keeping it understandable

**[DESIGN.md](DESIGN.md) governs what the console looks like. This file governs
whether it can be understood.** They do not overlap: one is colour, type, space
and voice; this one is *what competes for attention, and what does not*.

Read it before changing any screen, and before adding one.

---

## 0. The sentence the whole file reduces to

> **Everything stays available. What changes is what competes for attention.**

Nothing here is about removing features, shortening text, or "simplifying". A
console that hides a failure to look calm is worse than a cluttered one — this
product exists to expose failures that show green elsewhere, and it must not
commit that fault against itself.

The move is always the same: keep the fact, demote the explanation.

---

## 1. Why this file exists

The console had one visual weight for everything. Every panel opened with a
spaced mono kicker, an Archivo Black headline sized like the page title, and a
paragraph of explanation. So:

- the Tracking tab, whose entire content was "nothing to report", carried three
  billboards;
- the Health tab carried five;
- the Code tab put **1 400 px of prose** between the launch button and the
  report;
- the Lookup tab explained itself **three times** before you could type;
- the Settings → Engines page ran to **5 013 px** of flat stacked blocks.

None of it was wrong. Each sentence was written at a different moment, by
someone looking at one screen, and each was true. **Duplication of intent is
invisible per-file and obvious on the rendered page** — which is why the method
in §7 measures screens instead of reading components.

The result of one pass, measured (content panels, 1280 px):

| Screen | Before | After |
|---|---|---|
| Code (idle) | 3 171 px | 2 047 px |
| Workflow | 3 914 px | 2 188 px |
| Lookup | 2 609 px | 1 400 px |
| Settings → Engines | 5 013 px | 2 001 px |
| Settings → Ingestion | 2 576 px | 1 360 px |
| Alerts, per row | ~120 px | ~70 px |

**No feature was removed in any of them.**

---

## 2. Three levels, and nothing between them

| Level | What it is | Element | Where |
|---|---|---|---|
| 1 | The page title — one per screen | `h1` | `PageHead`, the three screens that hand-roll `.soc-page-head`, and the sign-in screen |
| 2 | A section inside the page | `h2` | Small display capitals, the size of a strong label |
| 3 | A block inside a section | `h3` | Quieter still; at that depth the content is the message |

**The level is the ELEMENT, not the size.** It was the size alone until C0.36:
`PageHead` rendered an `h2` and so did every section, so the page title won its
size by specificity (`.soc-panel.soc-page-head h2` at (0,2,1) over
`.soc-panel h2` at (0,1,1)) and won nothing at all in the outline — measured in
Chromium, `h1` appeared **zero** times in the whole console, and on Health the
page title was one of five peer `h2`s. A reader listing the headings of a
screen could not tell which one NAMED it.

So the page title is an `h1` and no longer has to beat anything: it is a
different element from the sections. The sizes did not move — 280 headings over
six themes, byte-identical.

**A size may stay where a level moves.** The Settings checklist is a section
and was an `h3`; it is now an `h2` carrying the level-3 size, because the
heading holds a count under a kicker that already names the block. *Promote by
meaning, not by how big you want the text* — and name the element when you do
(`.soc-setup .soc-panel-head h2`), because `.soc-panel h2` is (0,1,1).

**The one exception is the incident card**, whose rule is still an `h2`: its
four blocks are `h3` in four different wrappers, so promoting the title alone
skips level 2 and promoting them with it moves their size. ROADMAP § 7.

If a screen seems to need a fourth level, the screen is doing two jobs. Split
it, or accept that one of the two is secondary and demote it.

---

## 3. What may fold, and what may never

This is the rule the rest of the file serves. Get it wrong and the pass becomes
a lie.

### May fold — it EXPLAINS

A definition. A method note. A reservation about reliability. A how-to. A raw
log. Two audit hashes. An install procedure you run once on another machine. A
reference table. A list of published workflows. A source catalogue.

**Test:** you read it once in your life. Reading it again teaches you nothing.

### May never fold — it REPORTS

A state. A count. A failure. An incomplete-intelligence banner. An action
awaiting approval. A coverage hole. A security guarantee you re-read every time
you act on it (the password never leaves the browser).

**Test:** it can be different tomorrow, or someone acts on it today.

Filing a failure behind a silent fold reproduces exactly the defect the Tracking
tab exists to expose — **a failure that shows green**. If you are unsure which
side something falls on, it reports.

### Four obligations that come with folding

1. **Nothing is deleted.** Folded text is in the DOM and reachable by keyboard.
   "One click away" and "erased" look identical on a screenshot and are nothing
   alike for someone searching.
2. **A fold says what is inside.** `hint` carries the size — "412 characters",
   "5 steps", "two hashes", "12 fields". A fold you must open to learn whether
   it was worth opening saves nothing.
3. **A fold may be worth more than its contents.** The Lookup source catalogue
   does not say "7 sources", it says **"1 of 7 reachable"** — on an install with
   no keys that is the most useful sentence on the screen, because it says in
   advance that every answer will be *not asked* rather than *nothing found*.
4. **Abnormal opens itself.** Zero sources reachable, an unreachable engine, a
   configured tunnel: the fold opens. See §6.

### A third case the two lists do not cover — a list of CONTROLS

A list of controls EXPLAINS nothing and REPORTS nothing: it is a way of doing
something. It folds when its length is a configured ceiling rather than a
property of the screen, and then the summary's count is the whole of what keeps
it discoverable.

J0.9 is the measured case. The Code tab's launcher offers the repositories the
operator declared in the service inventory, and `normalizeInventory` accepts
**200 entries**: measured on the real console, that list is **4,893 px at
1280 px and 19,483 px at 375**, taking the launcher from 740 px to 5,492 — so
the submit button the whole page exists for is buried on an install that filled
its table in. Closed, the block costs **44 px at 1280 and 64 px at 375**,
whether the table holds three entries or two hundred.

Two things that fall out of it, and both are rules:

- **A threshold on `defaultOpen` is the wrong instrument.** A count that is
  comfortable at 1280 px is a wall at 375, so the number would be right at one
  width and wrong at another — and `Fold` freezes `defaultOpen` at mount, so a
  list that arrives asynchronously would have its threshold read against an
  empty table. One code path and a summary that counts beats both.
- **A control behind a closed `<details>` is absent from the accessibility
  tree** (§ 7's `innerText` note, measured again here: 0 buttons in the AX tree
  closed, 3 open). That is right for a disclosure and it is exactly why the
  REFUSAL beside it — *the inventory could not be read* — is never inside the
  fold. A failure never folds, and here it also could not be heard.

### An explanation must survive out of context

It is read alone, by someone who clicked a small disc, without the sentence that
used to precede it. Rewrite it if it does not stand up.

---

## 4. The primitives — reach for these before writing anything

They live in `dashboard/src/components/Guidance.tsx` and are imported by **both
halves** of the application, VulnPipe included. A second implementation under a
`vp-` prefix would be two things to learn and two to keep in step.

| Primitive | Use it for | Notes |
|---|---|---|
| `PageHead` | The one title per screen, with the Guide link | Level 1 |
| `Explain` | The circled "i": a section's explanation, one click away | Pass `term="shadow"` to read a glossary entry instead of retyping it |
| `Term` | A hard WORD, explained where it appears | Dotted underline; the word itself is the target |
| `Fold` | A piece consulted sometimes | `defaultOpen` **opens and never closes** — see §8 |
| `SectionTabs` / `SectionPanel` | A tab too long for one page | Content is hidden, never unmounted |
| `soc-quiet` | Good news, or a null result, in one line | Add `soc-quiet-ok` for the green check — §6 |
| `soc-titled` | A heading and its disc, side by side | The disc is the heading's **sibling** — §8 |
| `NothingFound` | An empty result that has to say what it covered | The pattern generalises: an absence needs a scope |
| `SectionBoundary` | Anything lazily loaded | Keeps a chunk failure inside its tab |
| `Announce` | The slot an ANSWER lands in — what a button just produced | Always in the DOM, empty or not; polite; one region per answer slot. A standing condition never goes in one — §8 |

**`Explain` vs `Term`:** `Term` dresses a word that is written on screen.
`Explain` attaches to a title, or to a value whose name is no longer written
anywhere. Both read the same catalogue; a definition exists once.

---

## 5. Words

- **Every user-facing string goes in a catalogue.** `src/i18n/console.ts` for
  the console, `src/i18n/dictionary.ts` for code analysis, `server/i18n.ts` for
  route answers. A typed catalogue refuses a key added on one side only — it
  cannot refuse a string that never asked it anything, which is how nine French
  strings survived the English-only migration.
- **English, everywhere, including strings the engine writes.** Node labels,
  guardrail messages, divergence details, database failure explanations. Those
  are the sentences read at the worst moment. (`server/engine/` still holds
  ~90 French ones — ROADMAP § 7.)
- **A pipeline identifier is never shown raw**, and a value outside its
  catalogue is rendered **as-is**, never as `undefined`. `t.handoff[x] ?? x`.
- **Vocabulary does not drift.** *Not asked* ≠ *nothing found*. *Watch-only
  mode* is what the interface calls `shadow_mode`; the Guide's search reads the
  glossary so the word people actually type still finds it.
- **Never fill a gap with a default.** Missing data is shown as missing: `—`,
  never `''`, never an invented plausible value.

---

## 6. Colour is a claim

The risk palette is the one thing an operator scanning forty rows must be able
to trust. Two rules follow.

**Green is earned, and grey is the tone of the undetermined.** Green does not
mean "nothing found", it means "everything was read and nothing found". Laid
over a partial or unknown coverage it reassures about a hole. The scan report
takes green only when coverage is known complete, orange when there is a gap,
**grey when coverage is unknown** — the first version of that very screen took
green by default on an unknown scan, rebuilding inside itself the defect it
exists to remove.

**A red nobody should act on is worse than no red.** The Workflow tab announced
"cut-over refused, 9 blocking divergences" on an install that was migrating from nothing — a
migration nobody was doing. The colour was right about the data and wrong about
the situation. **Check whether the question applies before showing the answer.**

Contrast is tooled, never judged by eye: `theme/themes.test.ts` computes the
WCAG ratios for all six themes — **text and interface both**. The focus ring was
the hole: the suite measured every colour a reader looks at and not the one a
keyboard user navigates by.

---

## 7. The method — how these defects are actually found

Reading components does not find them. All six of these did.

### Measure screens, in the browser, with a number

```js
[...document.querySelectorAll('main section.soc-panel')]
  .filter(p => p.offsetParent !== null)
  .reduce((a, p) => a + p.getBoundingClientRect().height, 0)
```

Run it per tab and per sub-tab. The tall ones are the ones to look at, and the
number is what tells you whether the change worked.

**Kill the transitions before you sample a colour.** `.soc-panel` transitions
its background on a theme swap, so reading `getComputedStyle` straight after
setting `data-theme` measures the cross-fade: a sweep did exactly that and
reported `--faint` at 1.43:1 on `dark`, a colour no palette here contains, over
a value that is really 3.33. It would have under-reported just as easily.
`page.addStyleTag({ content: '* { transition: none !important }' })` first, and
treat a number neither palette can produce as a bug in the ruler.

### An outline is WALKED, never read off the flat list

`Accessibility.getFullAXTree` is the right instrument — it is what a screen
reader is handed, not what the source says — and its `nodes` array is **not in
document order**. Demonstrated on a control page whose order was known:
`H1 H2 H3 H2 H3` came back as `h2 h2 h1 h3 h3`, with the page title fifth. On
the real Guide it put the four group labels before the `h1`, which reads as a
defect in the markup and is a defect in the ruler. Walk `childIds` from
`nodes[0]` instead. The theme cross-fade again, and the same tell: a reading
neither the markup nor the palette can produce is a bug in the instrument.

A number is also not an outline. *« No level is skipped »* passes perfectly on
a screen carrying ONE heading, which is the state the Guide was in — so the
claim needs a floor on how many headings it walked, and the way to find out
whether it has one is to run it against the unfixed screen.

### Never review an empty screen

Tracking and Workflow were blank on the test install — no database — and
reviewing them that way found nothing. Mounted with data of the right shape (a
throwaway preview page under `dashboard/`, deleted after) they gave up **four
defects in ten minutes**, including a run log that showed `ERROR` without the
reason it already held.

A preview page is three files' worth of imports and Vite serves it at
`/preview-x.html`. Delete it in the same session.

**And mount it under the real wrappers, or it is a second implementation of
the screen's chrome.** `vulnpipe/styles.css` carries no tokens and no globals
— its bare element selectors are scoped under `.vp-embed` — and `.soc-app` is
what holds the page gutter. A preview that rendered the scan report under a
`<main>` of its own measured **472 px of document at a 320 px viewport, on all
six themes, before AND after** the change being tested: an overflow that was
closed months ago, in a page nobody ships. The tell is a number identical
either side of a change that cannot have been neutral. `.soc-app > main >
.vp-embed` for that half of the product, and check `window.innerWidth` is the
width you asked for.

### A STATE you click into is a screen too

The browser sweep behind `narrow-viewport.test.tsx` walked the ten tabs and
their sub-tabs, and it was right about every one of them. The open incident
card is not a tab: it replaces the queue when you click a row, so it was in no
list and went on failing WCAG 1.4.10 for months after the pass that exists to
catch exactly that. Enumerate the states as well as the destinations — an open
case, a finished scan, a case per shape of its data — and measure them one by
one: driven case by case, **six of the seven sample cases overflowed at 320 px**
where § 7 had recorded a single number.

### Enumerate the screens you cannot reach

A screen that needs a model key, real code, a completed scan or a live database
is a screen no browser sweep covers. Nine French strings and a whole empty-state
defect lived there. **List them deliberately, or read the components.**

The **scan report** is the sharpest case, because it is also the longest screen
the product renders. Mounted with a five-finding report from a fixture — the
throwaway preview page again — its outline was `h1` · `h2` · `h2`: three
headings for 3,727 px at 1280 px and 5,857 at 320 px, with no way to reach any
of the five findings the report is about, while the EMPTY report has carried an
`h3` since it shipped. The same mount showed it scrolling sideways at 320 **and
375** px. Neither needed a key to find; both needed somebody to mount the
screen.

**An ENVIRONMENT VARIABLE is the cheapest such gate, and the easiest to
forget.** Settings → Database shows six fields read-only when `MENATER_DB_*`
names them, which is every containerised install and no development one — so
the default sweep renders the state nobody deploys. Start the console with the
variable set; the whole defect in C0.35 lived in the half of that screen a
`npm run dev` can never show.

### `innerText` is the hiding test

It returns only *rendered* text. If a heading's `innerText` contains what you
believed was hidden, assistive technology reads it too — a closed popover that
is merely positioned off-flow is still in the accessible name.

**The `offsetParent` filter below is the whole test, not tidiness.** On an
element that is NOT rendered, `innerText` falls back to `textContent` — so a
`<th>` inside the `thead` the responsive card layout hides at 375 px reports
every word of the popover it contains, and a sweep that drops the filter
reports a defect that has been fixed for months. A ruler that fires on hidden
markup is the theme cross-fade again: wrong in the direction that wastes a
night, and one edit away from being wrong in the direction that hides one.

```js
[...document.querySelectorAll('h1,h2,h3,th')]
  .filter(e => e.offsetParent && (e.innerText || '').length > 70)
```

Should return `[]` on every tab.

### A mutation that ADDS rather than REPLACES tests nothing

The fix that promoted Settings → Code analysis's five section titles was
checked with ten mutations, and one came back GREEN: *the heading wraps the
`<summary>` instead of sitting inside it*, the plausible wrong fix `CLARITY.md`
§ 8 exists to refuse. The test was sound. The MUTATION was not: it added a
wrapping heading while leaving the inner one in place, so `summary > h3` still
matched and the harness reported a hole that was not there. Written faithfully
— the inner heading removed, the wrapper added — it is red, and so is the
subtler shape beside it (the heading wrapping the chevron and the scope hint
from *inside* the summary, which is the one that makes the section announce
itself as « How findings are routed Applied on the server »).

**A mutation that does not COLLECT is not a survivor either.** The same
mistake with a louder number: folding the J0.7 block away by opening a
`<details>` and leaving the `</div>` that closed it left the file unparseable,
so one test file never ran — and the harness read `Tests 30 passed (30)` as a
survival where the control reads `39`. Its own guard looked for the word
`Tests` and found it. **Compare the total against the control**, and treat a
difference as a broken mutation rather than a finding.

**And a FLOOR chosen loose cannot see your own addition going away.** J0.9
added a fourth mount to `repeated-control-names.test.tsx`'s console-wide sweep
and raised its floors from « 3 lists, 10 rows » to 4 and 13 — and the mutation
that deletes that mount came back GREEN, because the three mounts the file was
written with already walk **4 lists and 14 rows**. A floor below the
pre-existing count is satisfied by a corpus your work is no longer in. Measure
the counts with and without your own addition, and put the measured numbers in
(5 and 17 here); `>=` still absorbs a screen that GAINS a row, and a screen
that loses one is exactly when somebody should look.

Three rules, and the last is the general one. **A mutation has to be the
alternative implementation, not the fix plus a defect** — otherwise it measures
a screen nobody would ship. And **a surviving mutation is a claim about your
test that is itself worth checking**: the first reading here would have sent a
night rewriting an assertion that was already right. Same family as a contrast
sampled during the theme cross-fade and as `getFullAXTree`'s unordered node
list — a ruler that quietly measures something else.

### The squint test

Blur the screen. The loudest thing must be the thing worth being loud. On
Alerts that is the "waiting on you" tile; on Code it is the launch button.

### Write the rule as a test

`readability.test.tsx`, `settings-readability.test.tsx`, `docs-panel.test.tsx`,
`nothing-found.test.tsx`, `trace-workflow.test.tsx`. They claim the boundary —
the raw log is folded, the incomplete-intelligence banner is not, a metric's
value is in the clear and its definition is not. Two of them read `styles.css`
directly, because jsdom applies no cascade.

**Claim the VALUE, not the header.** When the triage table went from eight
columns to five, the test asks for `critical`, `0.96` and `240 ms` — never for
the column titles. That is the only thing that separates a regrouping from a
deletion.

---

## 8. Traps that have already been paid for

| Trap | Rule |
|---|---|
| `.soc-field span` is (0,1,1); a bare modifier class is (0,1,0) and loses | **Name the element**: `.soc-field span.my-class`. This has cost the project three times; the third fix had already been *attempted* as a bare class and had never once applied |
| A rule appended at the end of `styles.css` lands after the `@media` blocks | A new rule goes **next to the one it modifies**. A stylesheet with media queries in the middle has no "end" |
| The same rule written twice, and the fix applied to the dead copy | `.soc-case-layout`'s one-column override sat at line 512, where a `grep` lands first, and again in the MOBILE block at 1123 — byte-identical, so source order decided and the first one was dead. Patching only it and rebuilding measured **not one pixel of change** (`401 335 401 386 320 386 386` at 320 px, track 389.047 px), with nothing anywhere to say why. A duplicated rule is worse than a wrong one: the wrong one answers when you edit it. Delete the copy, and write the test over **every** declaration of that property on that selector rather than over the one you edited — a list that can re-grow is covered the day it re-grows |
| A shared element styled as `.parent .child` | Name **every** parent that reuses it, responsive rules included |
| `<details open={x}>` in React is half-controlled | React re-asserts it whenever the value changes, `false` included. `Fold` freezes the initial value at mount and treats the prop as a signal that **opens and never closes**. Every real call site is "open when this becomes true, asynchronously" |
| A closed popover positioned off-flow | Still rendered, so still in the accessible name. `:not([open]) … { display: none }` |
| "Checking" treated as "broken" | The console has four diagnostic states so the undetermined is not a failure |
| The same help printed once per component instance | The provider form renders twice, so its two help paragraphs appeared twice each. Invisible in the code, obvious on screen |
| A number that skips (`04, 05, 06, 07, 10`) | Number by **reading order**, and keep it stable under a filter |
| The focus ring drawn in `--accent` | The accent is reserved for *waiting for a human*, and on two of the six themes it measures under 3:1 against the surfaces a ring lands on — 1.24:1 on Punk against the very border it replaces. A ring is an **interface** element (WCAG 1.4.11), not text: `--focus` is its own role token, and the suite measures it |
| A live region created together with its first message | Some screen readers announce it, others miss it, and « sometimes » is not a guarantee. `Announce` is a WRAPPER that is always in the DOM, so the region pre-exists the sentence |
| A live region on a STANDING condition | The console re-renders on every poll: a broken chain, a warning about a setting's value or a guarantee printed above a field would be re-announced for as long as it lasts. A permanent alarm stops being read — the rule the Tracking tab already applies to the diagnostic probe. Regions are for what APPEARED BECAUSE SOMEBODY ACTED |
| A live region holding a LINE of the answer | A region holds the answer to a request, not a fact inside it. « The analysis service is not answering » is the answer; « the "verdicts" memory could not be picked up again » is one of twelve facts in a payload that arrived perfectly, and announcing one line of a report as if it were the reply is worse than announcing none — it sounds like the whole reply |
| A live region inside a `Fold` | It can never speak. Probed in Chromium with CDP `Accessibility.getFullAXTree`: a closed `<details>`'s content is ABSENT from the accessibility tree, while `getBoundingClientRect()` still reports a height for it and `offsetParent` is not null — so both the usual rulers call it rendered. jsdom does not hide it either, so the property is asserted structurally (`closest('details')` is `null`), not by rendering. And a sentence that must be announced is usually a failure, which § 3 already keeps out of a fold |
| A heading inside a `<summary>`, and the row above read as forbidding it | The row above is about a fold's CONTENT. The summary is the disclosure CONTROL, and a heading in it is exposed whether the fold is open or closed — probed in Chromium 153 on five candidate markups, both states, before the Guide's seventeen section titles were promoted. The two facts look contradictory and are not, so the reading that matters is *where in the fold*. One trap inside it: a `<summary>` takes phrasing content **or** one heading element, so wrapping the whole summary is the shape the HTML content model prefers — and the heading is then named « 01 The Alerts tab 9 points », after its number and its point count instead of after the section. The heading goes among the spans, and the summary's own role and accessible name do not move |
| Which folds are SECTIONS, and which are not | The row above says a heading in a `<summary>` works. It does not say every fold wants one, and most do not: § 3 keeps *explanations* in folds, and an install script, a mapping table or a raw log is not a section of the screen. So after the Guide (C0.44) and the scan report (C0.45), the search that found the third instance — Settings → Code analysis, whose five folds ARE its five sections — was not « who calls `Fold` ». It is a structural predicate — and the first wording of it was not exact. « A `Fold` that is the immediate child of a `section.soc-panel` » returns the right answer off the SOURCE and over-catches off the rendered tree: the incident card's raw log and execution chain are immediate children of one too, and that panel is **already named**, by the case title above them (measured, it holds `DIV.soc-case-head, DETAILS.soc-fold, DETAILS.soc-fold`). What makes a fold its panel's title is being the panel's **ONLY** content. Read that way it returns three more, not two — the Health tab's published-workflows panel, the Lookup tab's source catalogue **and the Rules tab's test bench**, which the first sweep read and filed among the folds that correctly carry none; the Rules tab was `h1` and nothing else, one heading for five sections. C0.47 fixed all three, and `fold-sections.test.tsx` claims the predicate off the source (so a fourth is caught the day it is written) AND off the rendered tree (because the source form cannot see a panel whose single child arrives through a conditional). It leaves the nine folds that correctly carry no heading alone. The cost of getting it wrong in the other direction is measured: `Explain`'s circled "i" is a `<details>` too, so « a summary is a heading » makes every popover trigger on the screen a heading and buys noise with the same keystroke |
| A HEADING that must not look like one | The level is the element and the size may stay exactly where it was — § 2 already says so, and the Guide is the case where none of the twenty-two sizes may move. `font: inherit` and `letter-spacing: inherit` take the title's type from the summary it sits in, `inherit` rather than the summary's numbers copied, because the responsive block changes that summary's size and a copy stops following it. A kicker that is also a heading needs exactly the two properties `.soc-kicker` does not declare — `font-weight` and `line-height` — and nothing else. Measured over 6 themes x 3 widths x 3 scenes: 396 differences before/after, every one of them the tag name |
| An always-present region inside a flex container with a `gap` | It becomes an extra flex item, so the block grows by one gap when the slot is empty — and if the paragraph it wraps carried `flex-basis: 100%`, the wrapper takes its place in the line and the sentence moves. `.soc-actions`, `.vp-promote`, `.vp-fix-prompt`, `.vp-report-export` and `.vp-status-form` are all in this case: the region goes outside the row, or the change is measured and stated, never slipped in |
| A control whose whole content is an `Icon` | `Icon` keeps a captionless glyph `aria-hidden` on purpose — that is what stops « New rule » being read as « check New rule ». So a button holding an icon and nothing else has **no accessible name at all**: it reaches assistive technology as « button ». Give it an `aria-label` from the catalogue, the way `Assistant.tsx` does; do **not** give the icon a `title`, which announces the drawing beside every word it decorates. And when the control repeats per row, the label names the ROW — twenty identical « Delete » buttons name nothing, and one of them is the one that deletes. **And that last sentence is not only about icon-only controls, which is the half the sweep could not see**: `icon-controls.test.ts` says in its own header that it covers the four screens rendering repeated row controls and is *« not a claim about every screen in the console »* — a scope written as a list of destinations, which goes stale in silence. Three other lists carried a control named after its ACTION, with a word on it, so the unnamed-control sweep had nothing to say: **4x « Set it » on the setup checklist** (all nine Settings sub-tabs; they jump to three different sections), **3x « Mark as read » on Health** (three different warnings, and a notice is this console saying something is wrong), **6x « Get a key » on the Lookup catalogue** (six different third parties, and that fold opens itself when coverage is zero). The remedy EXTENDS the name and never replaces the word: WCAG 2.2 § 2.5.3 (Label in Name, level A) wants the visible text inside the accessible name, and a list whose rows are meant to be compared must not read differently per row. Write the guard over the RENDERED tree — controls grouped by the row they sit in, no name in two rows of ONE list, the container being the row's parent so two unrelated lists sharing a word are not a finding — and make it carry what it walked, or the mutation that walks nothing passes over everything |
| Two controls on one screen named the same, with the label already printed beside each | The row above is about a control repeating per ROW, where the name has to be EXTENDED because the row's name sits elsewhere in the row. This is the opposite case and it needs the opposite move: the label EXISTS, one element away, and is not attached. Three copy buttons, in three files, all named « Copy » — **Settings → Database 2**, **Ingestion → Sources 3**, and **Settings → MCP 2 once a token is generated**, where that token is shown once and never again, so the wrong press leaves a reader with the client config and no way back to the secret. Every one of them sits beside a `.soc-kicker` naming it, or inside a fold whose summary does. Attach it (`Copy: Connection string`), keep the visible word first (WCAG 2.2 § 2.5.3) — and mind that this button's word becomes « Copied » for two seconds, so a name frozen on « Copy » is a 2.5.3 failure the moment it is pressed: the word and the name come out of ONE place. Write the guard over the SCREEN, not over the list, with any pair you are keeping as a written exemption asserted in both directions; and make the label a REQUIRED field on the primitive, because the old one took it as optional and that is exactly how two anonymous copy buttons came to exist |
| A query that filters in STAGES, read from a stage that runs first | Both of this console's name sweeps harvest accessible names through a `name` matcher, which is a FUNCTION handed every candidate — and `queryAllByRole` applies that matcher at `dist/queries/role.js:168` and the `hidden` filter at **184** (`@testing-library/dom@10.4.1`). So a harvest sees controls the same query EXCLUDES. Probed on two `role="tabpanel"` siblings, one `hidden`, one button each: the query returns **1**, `isInaccessible` answers `[true, false]`, the matcher is called **2** times. It is not academic here — `SettingsPage` keeps all nine sub-sections MOUNTED and hides eight, so an unfiltered harvest reads every sub-tab as one screen (**22 controls on all eight**, against 2 to 10 filtered) and a duplicate-name sweep then calls four unrelated controls a finding. The first sweep that read it was believed for a moment precisely because its answer was identical on eight screens. One instrument, in `accessible-names.ts`, read by both — *a ruler that happens to be right on today's corpus is still the wrong ruler* |
| A long unbreakable value in a grid or flex item | A grid item has `min-width: auto`, so a 51-character connection string becomes the item's minimum and **floors the track**: the diagnostic card's single column measured 503.6 px inside a 325 px grid, and the page scrolled 529 px at 375. The one-column override written for it in the 760 px block cannot help — it chooses how many tracks there are, not how narrow one may become. Let the value break, and mind the spelling: `overflow-wrap: anywhere` and `word-break: break-all` change min-content, `break-word` does not and leaves the overflow exactly where it was. A no-wrap flex line is the same rule for a row of buttons: it is as wide as their sum. And `white-space: nowrap` manufactures the same thing out of ordinary prose: `.soc-pill` carries it, correctly, for `CRITICAL` and `ok` — then the approval head put the action catalogue's label in one, and `cut the host off the network (temporarily)` became a 329 px unbreakable word on the screen where a containment is approved. A pill that holds a PHRASE wraps (`.soc-pill.soc-pill-phrase`, both classes); the base rule stays, because making every pill wrap fixes six of seven cases not at all and lets a severity break mid-word in a forty-row table |
| A VALUE inside a heading | A heading takes the display register, and `text-transform` REWRITES what it is given. `Paste into /var/ossec/etc/ossec.conf` rendered as `PASTE INTO /VAR/OSSEC/ETC/OSSEC.CONF`, on the screen that tells an operator which file to edit — and a path is case-sensitive, so the console was naming a file that does not exist. Chromium computes an accessible name from RENDERED text, so a screen reader dictated the wrong path too. A name may take the register; a value keeps its spelling, in mono, which is what `DESIGN.md` reserves for *« this string came from the machine, and it is exact »*. Second instance after J0.4's repository URL, and the same two halves each time: the value is also the longest unbreakable token on the line, so marking it is what stops it flooring the page. One trap inside the fix: a `<summary>` or any flex container turns the sentence and the value into two COLUMNS — they share ONE flex item, or « PASTE / INTO » stacks in a column of its own |
| A whole screen replaced by its own failure | A component that IS a tab has no page head behind it. `RulesPage` returned a bare banner instead of the page, so an unreachable database left the Rules tab with **0 headings and 104 px** — against Tracking's 3 and Health's 7 on the same database, because those two are sections of a tab whose head stays on screen. Write the head once and let both branches reach it: the failure goes UNDER the screen it is a failure of, never instead of it. What does not come back with it is the editor — a rule saved against a set nobody can read is a rule nobody can see |
| Three visual levels described by two heading levels | A heading level is a size AND an outline, and a stylesheet can only hold the first half. The page title and every section under it were both `h2`, differing by a specificity race — so the console carried **no `h1` at all** and, on Health, the title was one of five peers. The level belongs to the ELEMENT; the size may stay where it was (the Settings checklist is now an `h2` at the level-3 size). Measure it the way the defect was found: CDP `Accessibility.getFullAXTree`, heading nodes and their `level` property, per tab AND per sub-tab — and check the fix introduces no SKIP, which promoting a title over `h3` children does |
| A composite role with no keyboard behind it | `role="tablist"` and `role="radiogroup"` promise ONE stop in the tab order and arrows that choose inside it, and a screen reader says so — « tab, 1 of 3 » — before anybody presses anything. Measured in Chromium: the theme grid was 6 stops of 6, the launcher's target bar 3 of 3, and every arrow key on both did nothing. Roving tabindex on the chosen member, and `components/arrow-keys.ts` for the index arithmetic rather than a copy per widget. The axis is not a detail: a horizontal bar leaves Up, Down and the page keys to the browser, a radio group answers to all four because a native one does. And `role="group"` is the honest role when you owe no keyboard — six pickers here use it, and nothing is owed there |
| A shared subhead CLASS at more than one LEVEL | A heading level belongs to the CALL SITE, never to the class that dresses it. `.soc-wf-subhead` has four: `WorkflowPanel`'s node card sits under an `h3` and is CORRECT as an `h4`, while the Rules tab's template block is a section of its screen and two others are blocks inside a section. Promoting the CLASS fixes the three that skip and breaks the one that does not — a mutation carries it — so the element is promoted per call site and the type is taken back per LEVEL. And the type is not optional: as an `h3` the class takes `line-height: 1.05` from `h1, h2, h3`, which it does not declare, and measures 16.896px → 11.088px |
| A line height read off the rule that sets it | It is a RATIO, so it is measured AFTER the size it multiplies, and reasoning from the overriding rule gives the wrong number. `.soc-panel h2` says 1.3 and the obvious reading of that is 1.3 × 16px = 20.8px; the answer is **13.728px**, because the font-size is held at 0.66rem by the line beside it. Written into a comment, that is a claim with a date on it and no test behind it |
| A specificity probe that injects its own canceller | To ask whether the parent named in a selector is load-bearing, EDIT THE SHEET. The tempting probe — inject a copy of the rule to cancel it, add the bare form beside it — gives the canceller (0,2,1) and the replacement (0,1,1), so it measures itself and answers that the parent is needed. It reported exactly that for a parent that is not, which is the answer it was built to want. The valid probe in the other direction is additive and sound: re-inject copies of the BASE rules after the candidate, which is what moving it up the sheet amounts to |
| A declaration copied from a precedent that nobody measured | `.soc-setup .soc-panel-head h2` sets three properties and one of them is dead: `.soc-panel h2` already declares the same `letter-spacing: 0.06em`, and an `em` resolves against the size the rule beside it holds, so dropping it alone changes nothing on any theme or width. Mirroring that rule copied the dead line too, until each declaration was dropped alone. *Two guards where one suffices is a line no test can fail on* — and a precedent is not a measurement |

The full table, with the story behind each, is in **CLAUDE.md**.

---

## 9. Checklist before you ship a screen change

1. Does the page still have exactly **one** level-1 title?
2. Is every new sentence a **report**? If it explains, it belongs behind
   `Explain` or a `Fold`.
3. Does every new fold **say what is inside**?
4. Does anything abnormal **open itself**?
5. Is every new string in a **catalogue**, in English?
6. Is the new class prefix **free**? `grep` before you write.
7. Did you **measure** the screen before and after?
8. Do headings and `<th>` still come back **empty** from the `innerText` sweep?
9. Does it hold at **320 px** and in a **dark** theme, with no horizontal
   overflow? 320 and not 390: that is the width WCAG 2.2 § 1.4.10 (Reflow)
   names, and what a 375 px phone becomes at 125 % zoom. Measured, three
   screens of this console passed at 390, two failed at 375 and three at
   320 — **a width that passes is not a width that has margin**. The
   marketing site has swept 320, 390, 768 and 1400 since it shipped
   (`site/check.cjs`); the console has no equivalent yet, so this one is
   still done by hand in a browser.
10. Does every sentence a **button** produces land in an `Announce`, and does
    nothing standing land in one? Two things that look like exceptions and are
    not: a line INSIDE an answer is not the answer, and a region inside a
    closed `Fold` is not in the accessibility tree at all. Both are in § 8.
11. Does every new control have an **accessible name** — including one whose
    whole content is an `Icon`, which carries none of its own? And if it
    repeats per row, does the name say **which row**? If another control on
    that same screen already has that name, does each say **what it acts on** —
    and is the label you need already printed beside it?
12. Does every **composite role** you wrote have the keyboard it announces —
    one stop in the tab order, the arrows choosing inside it? Measure it by
    counting Tab presses out of the group, and use `role="group"` when you owe
    no keyboard.
13. Is the rule you just applied **written as a test**?
14. `npm run typecheck && npm run test && npm run build`.
15. Did you record the item in **docs/BACKLOG.md**, the decision in
    **DECISIONS.md**, and the trap in **docs/traps.md**?

---

## 10. Deliberately not done — do not "fix" these

- **The triage table keeps its eight facts.** It shows five columns; severity
  sits inside *Alert*, confidence inside *AI decision*, dwell under *Received*.
  A column an analyst sorts on is not chrome.
- **The four MCP client configurations all stay, in full.** One is shown at a
  time. Offering one and calling the rest "similar" turns five minutes into an
  afternoon.
- **No per-user density preference.** That is C1.5, and it is a feature, not a
  cleanup.
- **No second navigation level.** Ten tabs in four groups, sub-tabs where a page
  is long — and no tab inside a tab inside a tab.
- **Form field help stays visible.** It is decision support at the moment of the
  decision, not background reading. What went behind the disc was help repeated
  identically per instance.

---

## Sources

The rules above are not preferences.

**Cognitive load and attention**

- Nielsen Norman Group — [Minimize Cognitive Load to Maximize Usability](https://www.nngroup.com/articles/minimize-cognitive-load/)
- Sweller — Cognitive Load Theory: intrinsic load is the subject, **extraneous
  load is the presentation**, and only the second can be removed
- CogniFit — [Working Memory, Screens, and the Science of Cognitive Load](https://blog.cognifit.com/working-memory-screens-and-the-science-of-cognitive-load/)

**Progressive disclosure**

- Interaction Design Foundation — [Progressive Disclosure](https://ixdf.org/literature/topics/progressive-disclosure)
- [Progressive Disclosure in Enterprise Design: Less Is More, Until It Isn't](https://medium.com/@theuxarchitect/progressive-disclosure-in-enterprise-design-less-is-more-until-it-isnt-01c8c6b57da9)

**Hierarchy, grouping, density**

- [The Squint Test](https://medium.com/@sifatrabbani_UX/the-squint-test-0677a08de848)
- Gestalt — [Law of Common Region](https://uxcel.com/blog/law-of-the-common-region-in-ux):
  layering regions works, and stops working when everything is boxed
- [Millers Law](https://lawsofux.com/millers-law/) and
  [why a menu does not need 7±2](https://stephaniewalter.design/blog/your-menu-doesnt-need-millers-7-plus-minus-2-rule/):
  the cost of ten visible tabs is a **decision** cost, not a memory one — so the
  remedy is categorisation, never amputation
- Linear — [A calmer interface for a product in motion](https://linear.app/now/behind-the-latest-design-refresh):
  not every element carries equal weight; navigation recedes, the task stays

**Implementation**

- [Controlled vs uncontrolled React components](https://whereisthemouse.com/both-controlled-and-uncontrolled-react-components)
- [All-caps headings and accessibility](https://www.boia.org/blog/all-caps-headings-are-they-bad-for-accessibility)
- WCAG 2.2 — [1.4.1 Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)

---

**Changing a rule in here?** Change it here first, with the reason. A rule with
no reason is a rule the next person deletes.
