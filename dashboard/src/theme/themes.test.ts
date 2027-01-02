/**
 * Tests des thèmes.
 *
 * ============================================================================
 * CE QU'ILS PROTÈGENT — TROIS DUPLICATIONS QUI DÉRIVENT EN SILENCE
 *
 * La palette est écrite à quatre endroits, et chacun a une raison d'exister :
 *
 *   - `themes.css` : la vérité, appliquée avant le premier peint ;
 *   - `ThemePicker.tsx` : l'aperçu, qui doit montrer un thème NON appliqué et
 *     ne peut donc pas lire les jetons courants ;
 *   - `index.html` : le script d'amorçage, qui s'exécute avant tout module et
 *     ne peut donc rien importer ;
 *   - `site/shared.css` : le site de présentation, hors du paquet, qui rejoue
 *     les six palettes jeton pour jeton et n'a aucune suite à lui.
 *
 * Aucune de ces copies ne casse bruyamment quand elle diverge. Un jeton
 * oublié dans un thème donne du texte gris clair sur fond crème — illisible,
 * mais uniquement sur l'écran concerné. Un aperçu périmé ment sans erreur. Une
 * clé de stockage désaccordée fait « oublier » le thème à chaque visite, ce
 * qui se lit comme un sélecteur cassé.
 *
 * D'où ces tests : ils comparent les trois copies entre elles.
 * ============================================================================
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { DEFAULT_THEME, THEMES, THEME_STORAGE_KEY, type ThemeId } from './context.tsx';
import { THEME_SWATCHES } from './ThemePicker.tsx';

const root = join(import.meta.dirname, '..', '..');
const css = readFileSync(join(root, 'src', 'theme', 'themes.css'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');

/**
 * La QUATRIÈME copie de la palette : le site de présentation.
 *
 * `site/shared.css` réécrit les six palettes jeton pour jeton, et son propre
 * commentaire dit pourquoi : « cette palette est celle de la console, jeton
 * pour jeton — en retirer un ici les ferait diverger ». Rien ne vérifiait cette
 * phrase. Elle est vérifiée ici, parce que le site est hors du paquet et n'a
 * donc aucune suite à lui : un jeton ajouté d'un seul côté est exactement la
 * dérive silencieuse que ce fichier existe pour attraper.
 */
const siteCss = readFileSync(join(root, '..', 'site', 'shared.css'), 'utf8');

/** Every sheet that draws a focus indicator: both halves, the Guide's figures, and the site. */
const SHEETS = [
  ['src/styles.css', readFileSync(join(root, 'src', 'styles.css'), 'utf8')],
  ['src/vulnpipe/styles.css', readFileSync(join(root, 'src', 'vulnpipe', 'styles.css'), 'utf8')],
  // The code-analysis figures the Guide draws. Their own sheet since the Code
  // tab's stylesheet left the render-blocking path; a sheet outside this list
  // is a sweep that under-reads, which is worse than no sweep.
  ['src/vulnpipe/diagrams.css', readFileSync(join(root, 'src', 'vulnpipe', 'diagrams.css'), 'utf8')],
  ['site/shared.css', siteCss],
] as const;

/** Les jetons de couleur qu'un thème DOIT définir, tous sans exception. */
const REQUIRED_TOKENS = [
  '--bg', '--surface', '--surface-2', '--panel', '--hero',
  '--fg', '--muted', '--faint',
  '--line', '--line-strong',
  '--accent', '--accent-dim', '--accent-fg',
  // The focus ring. Its own token because it is NOT the accent: on two themes
  // the accent cannot be seen where a ring is drawn. See the contrast test.
  '--focus',
  '--red', '--red-bg', '--orange', '--orange-bg',
  '--green', '--green-bg', '--blue', '--blue-bg', '--grey',
  '--shadow',
];

/** Extrait le bloc de déclarations d'un thème depuis la feuille de style. */
function blockFor(theme: ThemeId): string {
  // Le thème par défaut partage son bloc avec `:root`.
  const selector = theme === DEFAULT_THEME
    ? String.raw`:root,\s*\[data-theme='grayed'\]`
    : String.raw`\[data-theme='${theme}'\]`;
  const match = css.match(new RegExp(`${selector}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`aucun bloc pour le thème « ${theme} » dans themes.css`);
  return match[1];
}

function tokensOf(theme: ThemeId): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of blockFor(theme).split('\n')) {
    const m = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*(.+?);\s*$/i);
    if (m) out.set(m[1], m[2].trim());
  }
  return out;
}

describe('chaque thème définit la palette entière', () => {
  it.each(THEMES)('%s', (theme) => {
    const tokens = tokensOf(theme);
    const missing = REQUIRED_TOKENS.filter((t) => !tokens.has(t));
    // Hériter un jeton du thème gris produit un accident invisible : un
    // `--faint` sombre resté sur le fond crème d'Acme, par exemple.
    expect(missing, `jetons manquants dans « ${theme} »`).toEqual([]);
  });

  it('aucun thème ne définit de jeton hors de la liste connue', () => {
    for (const theme of THEMES) {
      const extra = [...tokensOf(theme).keys()].filter((t) => !REQUIRED_TOKENS.includes(t));
      expect(extra, `jetons inattendus dans « ${theme} »`).toEqual([]);
    }
  });
});

describe('le site de présentation porte la MÊME palette', () => {
  /** Les déclarations d'une palette du site (`[data-palette='x']`). */
  function siteTokensOf(theme: ThemeId): Map<string, string> {
    const selector = theme === DEFAULT_THEME
      ? String.raw`:root,\s*\[data-palette='grayed'\]`
      : String.raw`\[data-palette='${theme}'\]`;
    const match = siteCss.match(new RegExp(`${selector}\\s*\\{([^}]*)\\}`));
    if (!match) throw new Error(`aucune palette « ${theme} » dans site/shared.css`);
    const out = new Map<string, string>();
    for (const m of match[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
      out.set(m[1], m[2].trim());
    }
    return out;
  }

  it.each(THEMES)('%s : jeton pour jeton', (theme) => {
    const site = siteTokensOf(theme);
    for (const token of REQUIRED_TOKENS) {
      // Comparaison sur la VALEUR, pas sur la frappe : `--shadow` s'écrit
      // `rgba(0,0,0,.55)` ici et `rgba(0, 0, 0, 0.55)` là. Espaces retirés,
      // zéro de tête d'une décimale retiré — deux façons d'écrire la même
      // couleur ne sont pas une dérive de palette.
      const strip = (v: string | undefined) =>
        v?.replace(/\s+/g, '').replace(/\b0\./g, '.').toLowerCase();
      expect(strip(site.get(token)), `${token} dans « ${theme} »`)
        .toBe(strip(tokensOf(theme).get(token)));
    }
  });
});

describe('l’aperçu du sélecteur ne ment pas', () => {
  it.each(THEMES)('%s : les trois couleurs viennent bien de themes.css', (theme) => {
    const tokens = tokensOf(theme);
    const swatch = THEME_SWATCHES[theme];
    expect(swatch.bg.toLowerCase()).toBe(tokens.get('--bg'));
    expect(swatch.accent.toLowerCase()).toBe(tokens.get('--accent'));
    expect(swatch.fg.toLowerCase()).toBe(tokens.get('--fg'));
  });

  it('couvre exactement les thèmes existants, ni plus ni moins', () => {
    expect(Object.keys(THEME_SWATCHES).sort()).toEqual([...THEMES].sort());
  });
});

describe('le script d’amorçage reste accordé au module', () => {
  it('utilise la même clé de stockage', () => {
    expect(html).toContain(`'${THEME_STORAGE_KEY}'`);
  });

  it('connaît exactement la même liste de thèmes', () => {
    const list = html.match(/\[((?:\s*'[a-z]+',?)+)\]\.indexOf\(t\)/);
    expect(list, 'liste des thèmes introuvable dans le script d’amorçage').toBeTruthy();
    const parsed = [...list![1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]);
    expect(parsed).toEqual([...THEMES]);
  });

  it('retombe sur le thème par défaut, pas sur une valeur inventée', () => {
    expect(html).toContain(`t = '${DEFAULT_THEME}'`);
  });
});

/** Luminance relative WCAG d'une couleur `#rrggbb`. */
function luminance(hex: string): number {
  const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Rapport de contraste WCAG entre deux couleurs `#rrggbb`. */
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('lisibilité', () => {
  it.each(THEMES)('%s : le texte reste lisible sur le fond', (theme) => {
    const t = tokensOf(theme);
    // 4.5 est le seuil WCAG AA pour du texte courant.
    expect(ratio(t.get('--fg')!, t.get('--bg')!)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(t.get('--fg')!, t.get('--surface')!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(THEMES)('%s : le texte reste lisible sur la surface EN CREUX', (theme) => {
    const t = tokensOf(theme);
    // DÉFAUT RÉEL, ATTRAPÉ TROP TARD. `--hero` était décrit comme « le fond le
    // plus contrasté », donc posé en quasi-noir sur le thème clair — où il
    // valait exactement `--fg`. Contraste 1,00:1, à huit endroits de
    // l'application, tous invisibles à la relecture du CSS.
    expect(ratio(t.get('--fg')!, t.get('--hero')!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(THEMES)('%s : le texte posé sur l’accent reste lisible', (theme) => {
    const t = tokensOf(theme);
    // C'EST LE PIÈGE DES THÈMES : `--accent-fg` suit le contraste de l'accent,
    // pas celui du fond. Un accent jaune vif avec un `--accent-fg` blanc hérité
    // du thème sombre donne un bouton dont on ne lit plus le libellé.
    // 4.5 aussi : ces libellés sont de petites capitales, pas des titres.
    expect(ratio(t.get('--accent-fg')!, t.get('--accent')!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(THEMES)('%s : la palette de RISQUE reste lisible sur les panneaux', (theme) => {
    const t = tokensOf(theme);
    // LE TEST LE PLUS IMPORTANT DU FICHIER.
    //
    // Le rouge dit « critique ou échec », l'orange « à regarder », le vert
    // « traité ». Un analyste qui balaie quarante lignes se fie à la couleur
    // avant de lire le texte. Une palette transposée telle quelle depuis une
    // affiche donne des pastels ravissants et illisibles : le rouge d'échec
    // d'Attck était tombé à 2,5:1 sur son propre fond de panneau — sur
    // l'écran qui en dépend le plus.
    for (const role of ['--red', '--orange', '--green', '--blue'] as const) {
      expect(ratio(t.get(role)!, t.get('--surface')!), `${role} sur --surface`)
        .toBeGreaterThanOrEqual(4.5);
      // Chaque couleur sert aussi de texte DANS sa propre pastille.
      expect(ratio(t.get(role)!, t.get(`${role}-bg`)!), `${role} sur ${role}-bg`)
        .toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(THEMES)('%s : le texte secondaire reste lisible sur les panneaux', (theme) => {
    const t = tokensOf(theme);
    expect(ratio(t.get('--muted')!, t.get('--surface')!)).toBeGreaterThanOrEqual(4.5);
    // `--grey` et `--faint` portent des mentions accessoires : seuil des
    // grands textes, 3:1. En dessous, l'information cesse d'être consultable.
    expect(ratio(t.get('--grey')!, t.get('--surface')!)).toBeGreaterThanOrEqual(3);
    expect(ratio(t.get('--faint')!, t.get('--surface')!)).toBeGreaterThanOrEqual(3);
  });

  it.each(THEMES)('%s : le texte discret reste au-dessus du seuil des grands textes', (theme) => {
    const t = tokensOf(theme);
    // `--faint` sert aux mentions secondaires. 3:1 est le seuil AA des textes
    // de grande taille ; en dessous, l'information cesse d'être consultable
    // pour une partie des utilisateurs.
    expect(ratio(t.get('--faint')!, t.get('--bg')!)).toBeGreaterThanOrEqual(3);
  });
});

/* ==========================================================================
 * L'ANNEAU DE MISE AU POINT
 * ========================================================================== */

/**
 * Le seul repère de quelqu'un qui navigue au clavier, et la seule couleur du
 * produit dont personne ne mesurait le contraste.
 *
 * ============================================================================
 * LE DÉFAUT QUE CECI CORRIGE
 *
 * Les treize règles qui dessinent une mise au point — les quatre champs de la
 * console, les cinq `<summary>`, les contrôles de VulnPipe — la dessinaient
 * toutes en `var(--accent)`. Mesuré sur les six palettes, l'accent passe sous
 * le plancher WCAG 1.4.11 (3:1 pour un élément d'interface) sur DEUX d'entre
 * elles :
 *
 *   punk : 1,24:1 contre `--line`, 1,61 sur `--surface`, 2,58 sur `--hero`
 *   dark : 2,75:1 contre `--line`, 2,91 sur `--surface-2`
 *
 * Sur punk, l'accent est un rouge sombre (#c31f1b) posé sur du kaki : tabuler
 * dans un champ ne changeait rien de visible — et les quatre champs de la
 * console SUPPRIMENT en plus l'anneau du navigateur (`outline: none`), donc il
 * n'y avait pas de repli.
 *
 * `--focus` est un RÔLE, comme `--accent-fg` : sa valeur suit le contraste des
 * surfaces sur lesquelles l'anneau est dessiné, pas l'identité du thème. Quatre
 * thèmes gardent leur accent, qui mesure bien ; punk et dark prennent leur
 * couleur de texte.
 * ============================================================================
 */
describe('l’anneau de mise au point se voit sur les six palettes', () => {
  // Les surfaces sur lesquelles un anneau peut atterrir, plus la bordure qu'il
  // remplace sur les champs de saisie : c'est CE CHANGEMENT qui doit se voir.
  const BEHIND = ['--bg', '--surface', '--surface-2', '--panel', '--hero', '--line'] as const;

  it.each(THEMES)('%s : `--focus` tient le seuil des éléments d’interface', (theme) => {
    const t = tokensOf(theme);
    for (const behind of BEHIND) {
      // 3:1 — WCAG 1.4.11, le seuil des éléments non textuels. Un anneau est
      // exactement ça : une information portée par la seule couleur.
      expect(ratio(t.get('--focus')!, t.get(behind)!), `--focus sur ${behind}`)
        .toBeGreaterThanOrEqual(3);
    }
  });

  /**
   * Et la règle est écrite ici, pas seulement appliquée : l'accent est réservé
   * à « quelque chose attend un humain » (règle 4 de `styles.css`), et sur deux
   * thèmes il ne se voit pas. Une quatorzième règle écrite en `var(--accent)`
   * repasserait sous le plancher sans que rien ne casse.
   */
  it('aucune règle de mise au point ne dessine en `var(--accent)`', () => {
    const offenders: string[] = [];
    for (const [name, sheet] of SHEETS) {
      // Chaque bloc `sélecteur { déclarations }` de la feuille.
      for (const m of sheet.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        const selector = m[1];
        if (!selector.includes(':focus')) continue;
        if (!m[2].includes('var(--accent)')) continue;
        offenders.push(`${name} — ${selector.trim().split('\n').pop()!.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

/* ==========================================================================
 * THE PILLS — A TONE THAT PAINTS NO GROUND IS MEASURED AGAINST ITS ANCESTORS
 * ========================================================================== */

/**
 * `B-31` and `B-34`. A pill is small uppercase text (0.66rem, 10.56 px on the
 * real build), so WCAG AA asks 4.5:1 of it — the same threshold the risk
 * palette above already holds `--red` on `--red-bg` to.
 *
 * Four of the six tones paint a ground of their own and are measured there.
 * `.soc-pill-neutral` painted NONE, so its ratio was a property of whatever
 * happened to be behind the row:
 *
 *   the triage table at 1280 px  (`--surface`)   3.62 punk · 3.62 blued · 4.05 attck · 4.43 grayed · 4.70 dark · 5.25 acme
 *   that row under the pointer   (`--surface-2`) 2.97 blued · 3.00 punk · 3.34 attck · 3.88 grayed · 4.08 dark · 4.25 acme
 *   the card-mode row at 320 px  (`--panel`)     4.75 punk … 6.23 attck
 *
 * Under the pointer it is under AA on ALL SIX themes, including the two that
 * pass at rest — and hovering a queue row is not a state, it is how the thing
 * is used.
 *
 * One word — « Received », « Closed », « Running », « Awaiting » — three
 * readings, and the only one any sweep ever took is the one that passes: the
 * narrow-viewport pass measures 320 px, where `.soc-queue tr` paints `--panel`.
 *
 * `.soc-wf-effect-pure` is the second shape of the same defect: it DOES paint a
 * ground, but `--surface-2` is not the surface it sits on (the node inspector
 * is `--panel`), and `--muted` on `--surface-2` is 3.79 punk · 3.85 blued ·
 * 4.36 attck · 4.45 grayed.
 *
 * So the rule is not « the neutral pill needs a background ». It is that a
 * tone's PAIR is measured, on the six palettes, whatever the tone: every rule
 * of the pill family that sets a `color` sets a `background` in the same rule,
 * and the two clear 4.5:1 everywhere. Inheriting the ground from an ancestor is
 * what put three different numbers on one word.
 */
describe('a pill carries its own ground, measured on the six palettes', () => {
  /** Every stylesheet of the application, read off disk — not a list to maintain. */
  function appSheets(): [string, string][] {
    const out: [string, string][] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(rel);
        else if (entry.name.endsWith('.css')) out.push([rel, readFileSync(join(root, rel), 'utf8')]);
      }
    };
    walk('src');
    return out;
  }

  /** Comments first: `styles.css` names `.soc-pill` in prose, with braces around it. */
  const strip = (sheet: string) => sheet.replace(/\/\*[\s\S]*?\*\//g, '');

  type PillRule = { sheet: string; selector: string; color?: string; background?: string };

  /** Every rule whose selector names the pill family, in every sheet. */
  function pillRules(): PillRule[] {
    const out: PillRule[] = [];
    for (const [name, sheet] of appSheets()) {
      for (const m of strip(sheet).matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
        const selector = m[1].trim().split('\n').pop()!.trim();
        if (!selector.includes('soc-pill')) continue;
        const colour = /(?:^|[;{\s])color:\s*var\((--[a-z0-9-]+)\)/.exec(m[2]);
        const ground = /(?:^|[;{\s])background:\s*var\((--[a-z0-9-]+)\)/.exec(m[2]);
        out.push({
          sheet: name,
          selector,
          ...(colour ? { color: colour[1] } : {}),
          ...(ground ? { background: ground[1] } : {}),
        });
      }
    }
    return out;
  }

  const RULES = pillRules();
  const TONES = RULES.filter((r) => r.color);

  it('the sweep read the sheets and the rules', () => {
    // A sweep that finds nothing must not pass. Five sheets today, and nine
    // tone rules: six `.soc-pill-*` and the three `.soc-wf-effect-*`.
    expect(appSheets().length, 'stylesheets read').toBeGreaterThanOrEqual(5);
    expect(RULES.length, 'rules of the pill family').toBeGreaterThanOrEqual(11);
    expect(TONES.length, 'tones measured').toBeGreaterThanOrEqual(9);
  });

  it('every tone declares its ground in the rule that declares its colour', () => {
    // THE DEFECT ITSELF. The ground belongs in the SAME rule: a pair split
    // across two selectors is a pair nothing can measure, which is how
    // `.soc-pill-neutral` came to be read against four different surfaces.
    const groundless = TONES.filter((r) => !r.background).map((r) => `${r.sheet} — ${r.selector}`);
    expect(groundless, 'tones with no ground of their own').toEqual([]);
  });

  it.each(THEMES)('%s: every tone/ground pair holds the AA threshold', (theme) => {
    const t = tokensOf(theme);
    const under: string[] = [];
    for (const r of TONES) {
      if (!r.background) continue;
      const fg = t.get(r.color!);
      const bg = t.get(r.background);
      expect(fg, `${r.color} missing from « ${theme} »`).toBeTruthy();
      expect(bg, `${r.background} missing from « ${theme} »`).toBeTruthy();
      const read = ratio(fg!, bg!);
      // 4.5 — AA for ordinary text. A pill is 10.56 px, not a large text.
      if (read < 4.5) under.push(`${r.selector}: ${r.color} on ${r.background} = ${read.toFixed(2)}`);
    }
    expect(under, `pairs under 4.5:1 in « ${theme} »`).toEqual([]);
  });

  it('a rule of the family carries BOTH declarations or NEITHER', () => {
    // The exemption, asserted in the other direction. What this sweep does not
    // measure are the layout rules — `.soc-pill` itself, `.soc-pill-phrase`,
    // the credential label's override. A rule painting a ground without naming
    // the text colour would sit outside the claim above while changing what the
    // text sits on, so it is refused here.
    const half = RULES.filter((r) => !r.color && r.background).map((r) => `${r.sheet} — ${r.selector}`);
    expect(half, 'a ground with no colour').toEqual([]);
  });

  it('every severity of the model has a measured tone', () => {
    // `severityClass()` builds `soc-pill-${severity}`, so a fifth severity would
    // render a class no rule defines: text on no ground, under no contrast
    // claim at all, because there would be no pair to measure.
    const types = readFileSync(join(root, 'src', 'lib', 'types.ts'), 'utf8');
    const union = /export type Severity =([^;]+);/.exec(types);
    expect(union, 'the Severity union was not found').toBeTruthy();
    const severities = [...union![1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(severities.length, 'severities read').toBeGreaterThanOrEqual(4);
    const toned = new Set(
      TONES.flatMap((r) => [...r.selector.matchAll(/\.soc-pill-([a-z0-9-]+)/g)].map((m) => m[1])),
    );
    expect(severities.filter((s) => !toned.has(s)), 'severities with no tone').toEqual([]);
  });
});

/**
 * A QUEUE ROW PAINTS FOUR GROUNDS, AND THE SWEEP ABOVE REACHES NONE OF THEM
 * UNLESS THE TEXT IS A PILL.
 *
 * `B-31` is the rule — *a tone's PAIR is measured, whatever the tone* — and
 * the instrument that enforces it is keyed on the word `soc-pill` in a
 * selector. `.soc-claim`, S1.1's marker for a case somebody has, is not a
 * pill: it carries text of its own on whatever the row paints, which is the
 * identical shape and outside the identical sweep. Measured, it is not
 * academic — `B-36` is the same hole one element over (`.soc-subtab-hint`,
 * `--muted` on `--surface-2`), and the mutation that puts `--faint` back into
 * this rule SURVIVED the whole console suite while the browser read **80
 * readings under AA** over six themes and two widths.
 *
 * So the pair is claimed here, and BOTH SIDES ARE READ OFF THE SHEET: the
 * marker's colour out of its own rule, and the grounds out of the four rules
 * that really paint a row — at rest (`.soc-panel`), under the pointer
 * (`tr:hover`), selected (`tr[aria-selected]`) and in card mode at 320 px,
 * where the responsive block gives every row a background of its own. A guard
 * that spelt either side itself would agree with whatever it was written
 * beside.
 *
 * What this does NOT buy is the general instrument: nothing here sweeps the
 * family of small badges that are not pills. That is written down rather than
 * implied — `B-42`.
 */
describe('a marker inside a queue row is measured against every ground the row paints', () => {
  const sheet = readFileSync(join(root, 'src', 'styles.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');

  /** The `color` a rule sets, read out of the sheet by its selector. */
  function colourOf(selector: string): string {
    const rule = new RegExp(`(^|\\})\\s*${selector.replace(/[.[\]()*+?^$|\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm')
      .exec(sheet);
    expect(rule, `no rule for « ${selector} » in src/styles.css`).toBeTruthy();
    const colour = /(?:^|[;{\s])color:\s*var\((--[a-z0-9-]+)\)/.exec(rule![2]);
    expect(colour, `« ${selector} » sets no colour token`).toBeTruthy();
    return colour![1];
  }

  /** The `background` a rule sets, same reading, same sheet. */
  function groundOf(selector: string): string {
    const rule = new RegExp(`${selector.replace(/[.[\]()*+?^$|\\'=]/g, '\\$&')}\\s*\\{([^}]*)\\}`)
      .exec(sheet);
    expect(rule, `no rule for « ${selector} » in src/styles.css`).toBeTruthy();
    const ground = /(?:^|[;{\s])background:\s*var\((--[a-z0-9-]+)\)/.exec(rule![1]);
    expect(ground, `« ${selector} » paints no ground`).toBeTruthy();
    return ground![1];
  }

  const GROUNDS: Array<[string, string]> = [
    ['at rest, on the panel', groundOf('.soc-panel')],
    ['under the pointer', groundOf('.soc-queue tbody tr:hover')],
    ['selected', groundOf(".soc-queue tbody tr[aria-selected='true']")],
    // The responsive block. Matched on the `margin-bottom` beside it, because
    // `.soc-queue tr` also appears in the display rule one line above.
    ['in card mode at 320 px', (() => {
      const m = /\.soc-queue tr \{([^}]*margin-bottom[^}]*)\}/.exec(sheet);
      expect(m, 'the narrow-width row rule was not found').toBeTruthy();
      const g = /background:\s*var\((--[a-z0-9-]+)\)/.exec(m![1]);
      expect(g, 'the narrow-width row paints no ground').toBeTruthy();
      return g![1];
    })()],
  ];

  it('the sweep found the marker and all four grounds', () => {
    // A sweep that finds nothing must not pass, and three grounds is the
    // number that let `B-31` sit under AA for months.
    expect(GROUNDS.length, 'grounds a queue row can paint').toBe(4);
    expect(new Set(GROUNDS.map(([, g]) => g)).size, 'distinct grounds').toBeGreaterThanOrEqual(3);
    expect(colourOf('.soc-claim')).toMatch(/^--/);
  });

  it.each(THEMES)('%s: the claim clears AA on every one of them', (theme) => {
    const t = tokensOf(theme);
    const fg = t.get(colourOf('.soc-claim'));
    expect(fg, `${colourOf('.soc-claim')} missing from « ${theme} »`).toBeTruthy();
    const under: string[] = [];
    for (const [where, token] of GROUNDS) {
      const bg = t.get(token);
      expect(bg, `${token} missing from « ${theme} »`).toBeTruthy();
      const read = ratio(fg!, bg!);
      // 10.56 px uppercase mono: ordinary text, so AA asks 4.5.
      if (read < 4.5) under.push(`.soc-claim ${where} (${token}) = ${read.toFixed(2)}`);
    }
    expect(under, `readings under 4.5:1 in « ${theme} »`).toEqual([]);
  });
});
