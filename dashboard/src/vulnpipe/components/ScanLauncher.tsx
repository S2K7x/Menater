/**
 * Formulaire de lancement d'un scan.
 *
 * Écrit pour quelqu'un qui ne code pas : pas de `repo_path`, pas de
 * `commit_sha`, pas de `full_scan`. Des questions en français, et le
 * vocabulaire technique traduit dans l'aide de chaque champ.
 *
 * ============================================================================
 * TROIS CIBLES, UN SEUL CHAMP
 *
 * On ne demande plus « le dossier de ton projet » mais « ce que tu veux
 * vérifier », avec trois formes acceptées : un dossier, un fichier seul, ou
 * l'adresse d'un dépôt GitHub.
 *
 * Le choix de la forme se fait par des onglets plutôt que par une détection
 * silencieuse : c'est le même champ texte derrière, mais l'utilisateur voit
 * qu'il A LE DROIT de coller un lien GitHub. Une capacité que rien n'annonce
 * n'existe pas pour celui qui l'ignore.
 *
 * Le serveur, lui, reconnaît la forme tout seul (`scan-target.ts`) : les
 * onglets n'ajoutent aucune contrainte, ils ne font qu'adapter l'exemple et
 * l'aide affichés.
 * ============================================================================
 */

import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';

import { useI18n } from '../../i18n/context.tsx';
import { arrowTarget } from '../../components/arrow-keys.ts';
import { Fold } from '../../components/Guidance.tsx';
import type { DeclaredCode } from '../../lib/types.ts';
import { Icon, type IconName } from './Icon.tsx';

export type TargetKind = 'directory' | 'file' | 'github';

const TARGET_KINDS: TargetKind[] = ['directory', 'file', 'github'];
const TARGET_ICONS: Record<TargetKind, IconName> = {
  directory: 'folder',
  file: 'file',
  github: 'globe',
};

export interface ScanLauncherProps {
  onLaunch: (input: {
    target: string;
    commitSha?: string;
    mode: 'full_scan' | 'incremental_scan';
  }) => void;
  busy?: boolean;
  /** Chemin proposé par défaut (dernière cible mémorisée, ou exemple). */
  defaultPath?: string;
  /** Onglet de cible présélectionné, depuis les réglages. */
  defaultKind?: TargetKind;
  /** Étendue présélectionnée, depuis les réglages. */
  defaultMode?: 'full_scan' | 'incremental_scan';
  /**
   * J0.9 — the service inventory, read by `App.tsx` when this tab is opened.
   *
   * Optional, and absent leaves this form exactly as it was: the same shape
   * `QueueLink` has, for the same reason — the Code tab must still run a scan
   * on a console that cannot reach anything else.
   */
  declared?: DeclaredCode | null;
}


export function ScanLauncher({
  onLaunch,
  busy,
  defaultPath = '',
  defaultKind = 'directory',
  defaultMode = 'full_scan',
  declared = null,
}: ScanLauncherProps) {
  const { t } = useI18n();
  const [kind, setKind] = useState<TargetKind>(defaultKind);
  const [target, setTarget] = useState(defaultPath);
  const [mode, setMode] = useState<'full_scan' | 'incremental_scan'>(defaultMode);
  const [commitSha, setCommitSha] = useState('');
  const [touched, setTouched] = useState(false);
  const bar = useRef<HTMLDivElement>(null);

  const invalid = touched && target.trim().length === 0;

  /**
   * The arrows choose a target form; Tab goes on to the field.
   *
   * ==========================================================================
   * THE DEFECT THIS FIXES
   *
   * `role="tab"` announces a contract — one stop in the tab order, the arrows
   * choosing inside it — and this bar declared it while implementing none of
   * it: measured in Chromium, three stops out of three, and no arrow key did
   * anything. So the three forms sat between the keyboard and the field they
   * describe, and the key a screen reader had just promised was dead.
   *
   * The same four keys as the console's own tab bar, for the same reason: this
   * one is horizontal, and Up, Down and the page keys belong to the form that
   * scrolls under it. Automatic activation, because switching a tab here only
   * rewrites the question and the example below — it is what a click does.
   * ==========================================================================
   */
  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, from: number) => {
    const to = arrowTarget(event.key, from, TARGET_KINDS.length, 'horizontal');
    if (to === null) return;
    event.preventDefault();
    if (to === from) return;
    setKind(TARGET_KINDS[to]);
    bar.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };

  /**
   * J0.9 — a declared repository fills the box. It launches nothing.
   *
   * ==========================================================================
   * THE STRING IS THE OPERATOR'S, CHARACTER FOR CHARACTER
   *
   * `repository` is what they typed into the inventory, and it is an INPUT:
   * `classifyTarget` tests the disk first and resolves a relative path against
   * the service's own working directory, so a path that arrives re-cased or
   * shortened reaches a different directory that exists, with no error — the
   * defect `ScanState.launchedTarget` was added for. Nothing here trims, cases
   * or abbreviates it; the display rules are in the stylesheet, where
   * `.vp-declared-repo` undoes the capitals this sheet gives its own prose.
   *
   * ==========================================================================
   * THE FORM TAB MOVES ONLY WHERE THE VALUE DECIDES IT
   *
   * A `http(s)` address is unambiguously the github form, and that is the one
   * thing the string settles — the same test `App.tsx` applies to an incident
   * card's prefill. A path is a file or a folder and we do not guess which:
   * the server recognises the form on its own (`scan-target.ts`) and the tabs
   * constrain nothing, so the tab is left alone unless it would otherwise
   * describe the value as something it is not. Which is exactly the `github`
   * tab under a path, and nothing else.
   * ==========================================================================
   */
  const pick = (repository: string) => {
    setTarget(repository);
    if (/^https?:\/\//i.test(repository)) setKind('github');
    else if (kind === 'github') setKind('directory');
  };

  return (
    <form
      className="vp-launcher"
      onSubmit={(submitEvent) => {
        submitEvent.preventDefault();
        setTouched(true);
        if (target.trim().length === 0) return;
        onLaunch({ target: target.trim(), commitSha: commitSha.trim() || undefined, mode });
      }}
    >
      <span className="vp-kicker">{t.launcher.kicker}</span>
      <h2>{t.launcher.title}</h2>

      <div className="vp-target-tabs" role="tablist" aria-label={t.launcher.title} ref={bar}>
        {TARGET_KINDS.map((id, index) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={kind === id}
            // Roving tabindex: the bar is one stop, and it is the selected form.
            tabIndex={kind === id ? 0 : -1}
            className={kind === id ? 'vp-target-tab vp-target-tab-active' : 'vp-target-tab'}
            onClick={() => setKind(id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
            disabled={busy}
          >
            <Icon name={TARGET_ICONS[id]} size={16} />
            {t.launcher.tabs[id]}
          </button>
        ))}
      </div>

      <label htmlFor="vp-target">
        <strong>{t.launcher.question[kind]}</strong>
        <span className="vp-field-help">{t.launcher.help[kind]}</span>
      </label>
      <input
        id="vp-target"
        value={target}
        placeholder={t.launcher.placeholder[kind]}
        onChange={(changeEvent) => setTarget(changeEvent.target.value)}
        onBlur={() => setTouched(true)}
        disabled={busy}
        aria-invalid={invalid}
        aria-describedby={invalid ? 'vp-target-error' : undefined}
      />
      {invalid && (
        <p id="vp-target-error" className="vp-field-error" role="alert">
          {t.launcher.missingTarget}
        </p>
      )}

      {/* J0.9 — the inventory could not be read. SAID, never collapsed into
          "the table is empty": the two call for different things, and this one
          carries the server's own sentence. A BLANK reason is not a reason, so
          an empty string renders nothing — `lib/api.ts`'s own rule, and an
          empty banner says less than no banner. */}
      {declared?.error ? (
        <p className="vp-notice" role="note">
          {t.launcher.declaredUnread(declared.error)}
        </p>
      ) : null}

      {/* J0.9 — the code this team declared. One press fills the box above.
          Each button names ITS row (the service AND the repository), because
          twenty buttons reading "Use this" name nothing — CLARITY.md § 8 —
          and both words are visible inside it, so the accessible name
          contains the visible label (WCAG 2.2 § 2.5.3). Measured in Chromium:
          "Billing API /SRV/src/Billing-API".

          FOLDED, AND THE SUMMARY IS WHAT ANNOUNCES IT. `normalizeInventory`
          accepts 200 entries, and measured on the real console that list is
          4,893 px at 1280 px and 19,483 px at 375 — the launcher goes from 740
          to 5,492 px, so the submit button this page exists for is buried.
          A threshold on `defaultOpen` would be a number that is right at one
          width and wrong at another. What the summary owes is the count: a
          capability nothing announces does not exist for whoever does not know
          it is there, and "3 services" is the announcement. */}
      {declared && declared.entries.length > 0 ? (
        <div className="vp-declared">
          <Fold
            title={t.launcher.declaredTitle}
            hint={t.launcher.declaredCount(declared.entries.length)}
          >
            <span className="vp-field-help">{t.launcher.declaredHelp}</span>
            <ul className="vp-declared-list">
              {declared.entries.map((entry, index) => (
                <li key={index}>
                  <button
                    type="button"
                    className="vp-declared-item"
                    onClick={() => pick(entry.repository)}
                    disabled={busy}
                  >
                    <span className="vp-declared-service">{entry.service}</span>
                    <span className="vp-declared-repo">{entry.repository}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Fold>
        </div>
      ) : null}

      {/* Le choix de l'étendue n'a de sens que sur un projet versionné : sur un
          fichier seul, il n'y a rien à comparer. */}
      {kind !== 'file' && (
        <fieldset className="vp-mode">
          <legend>{t.launcher.scopeLegend}</legend>

          <label className="vp-radio">
            <input
              type="radio"
              name="mode"
              checked={mode === 'full_scan'}
              onChange={() => setMode('full_scan')}
              disabled={busy}
            />
            <span>
              <strong>{t.launcher.fullTitle}</strong>
              <span className="vp-field-help">{t.launcher.fullHelp}</span>
            </span>
          </label>

          <label className="vp-radio">
            <input
              type="radio"
              name="mode"
              checked={mode === 'incremental_scan'}
              onChange={() => setMode('incremental_scan')}
              disabled={busy}
            />
            <span>
              <strong>{t.launcher.incrementalTitle}</strong>
              <span className="vp-field-help">{t.launcher.incrementalHelp}</span>
            </span>
          </label>
        </fieldset>
      )}

      {mode === 'incremental_scan' && kind !== 'file' && (
        <>
          <label htmlFor="vp-commit">
            <strong>{t.launcher.commitLabel}</strong>
            <span className="vp-field-help">{t.launcher.commitHelp}</span>
          </label>
          <input
            id="vp-commit"
            value={commitSha}
            placeholder={t.launcher.commitPlaceholder}
            onChange={(changeEvent) => setCommitSha(changeEvent.target.value)}
            disabled={busy}
          />
        </>
      )}

      <button type="submit" className="vp-primary" disabled={busy}>
        {busy ? t.launcher.submitBusy : t.launcher.submit}
      </button>
      <p className="vp-field-help">{t.launcher.reassurance}</p>
    </form>
  );
}
