/**
 * Onglet « Code » — l'analyse de vulnérabilités de la console.
 *
 * ============================================================================
 * CE QUI RESTE ICI, ET CE QUI EST PARTI AILLEURS
 *
 * L'écran ne fait plus qu'UNE chose : lancer une analyse et en montrer le
 * résultat. C'est le seul geste pour lequel on vient ici.
 *
 *   - la page de présentation du produit → onglet Guide, avec la
 *     documentation de toutes les autres fonctionnalités. Une plaquette
 *     commerciale au milieu d'une console d'exploitation n'avait plus de sens
 *     une fois l'outil intégré : personne n'a besoin d'être convaincu deux
 *     fois ;
 *   - les réglages (moteurs d'IA, défauts du lanceur) → onglet Réglages, avec
 *     tous les autres réglages. Deux pages de réglages dans une application,
 *     c'est une page de trop et une chance sur deux de chercher au mauvais
 *     endroit ;
 *   - le sélecteur de langue → en-tête, où il vaut pour l'écran entier.
 *
 * Il ne reste donc aucune barre d'onglets interne. Un onglet dans un onglet
 * est exactement le genre de structure qui fait perdre quelqu'un qui découvre
 * l'outil.
 *
 * ============================================================================
 * LE RAIL D'ÉTAPES N'EST PAS UNE DÉCORATION
 *
 * Il affiche la pipeline réelle et surligne l'étape en cours pendant un scan.
 * C'est le même objet qui sert de promesse avant le lancement et de repère
 * pendant l'attente : quelqu'un qui a lu « 03 — Seconde relecture » en
 * arrivant sait où il en est quand la vignette s'allume vingt secondes plus
 * tard.
 * ============================================================================
 */

import { useEffect, useMemo } from 'react';

// THE SECTION OWNS ITS STYLESHEET, and that is what keeps it off the first
// paint. `App.tsx` reaches this module through `React.lazy` because the
// analysis half weighs more than the rest of the console put together — and
// for as long as `main.tsx` imported this sheet, half of that weight was
// deferred and the other half was not. Vite emits it as the chunk's own CSS
// asset and loads it before this module runs, so there is no unstyled frame.
import './styles.css';

import { ScanLauncher } from './components/ScanLauncher.tsx';
import { EstimatePanel } from './components/EstimatePanel.tsx';
import { LiveActivity } from './components/LiveActivity.tsx';
import { ScanTimeline } from './components/ScanTimeline.tsx';
import { ReportView } from './components/ReportView.tsx';
import { UsagePanel } from './components/UsagePanel.tsx';
import { PipelineExplainer } from './components/PipelineExplainer.tsx';
import { useScan } from './lib/useScan.ts';
import { usePreferences } from './lib/preferences.ts';
import { Icon } from './components/Icon.tsx';
import { useI18n } from '../i18n/context.tsx';
import { Announce } from '../components/Guidance.tsx';
import { stepTranslations, STEP_ORDER, type StepName } from './lib/step_translations.ts';
import { promotedIndex, promotedLink, type PromotedLink } from '../lib/promoted.ts';
import { codeIncidents, type CodeIncidentsLink } from '../lib/systems.ts';
import type { AlertCase, DeclaredCode } from '../lib/types.ts';

/**
 * Rail des étapes de la pipeline.
 *
 * Les quatre étapes montrées sont celles qui parlent à quelqu'un qui ne code
 * pas ; les sept de la timeline restent disponibles plus bas.
 */
function StepRail({ currentStep }: { currentStep: StepName | null }) {
  const { locale } = useI18n();
  const translations = stepTranslations(locale);
  const shown: StepName[] = ['indexing', 'detection', 'master_review', 'report'];
  const currentIndex = currentStep ? STEP_ORDER.indexOf(currentStep) : -1;

  return (
    <div className="vp-steprail">
      {shown.map((step, index) => {
        const isCurrent = currentStep === step;
        const isDone = currentIndex > STEP_ORDER.indexOf(step);
        return (
          <div
            key={step}
            className={`vp-steprail-item${isCurrent ? ' vp-current' : ''}${isDone ? ' vp-done' : ''}`}
          >
            <span className="vp-steprail-icon">
              <Icon name={translations[step].icon} size={18} />
            </span>
            <span className="vp-steprail-label">{translations[step].label}</span>
            <span className="vp-steprail-num">{String(index + 1).padStart(2, '0')}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * A target handed over by another tab (J0.3), with the click that sent it.
 *
 * The counter is what makes a SECOND jump work. This section stays mounted
 * once opened — cutting it would kill a running scan — so the launcher below
 * would otherwise keep the target it was first rendered with.
 */
export interface ScanPrefill {
  target: string;
  n: number;
}

/**
 * J0.5 — the triage queue, as this tab may read it.
 *
 * THIS TAB DOES NOT DEPEND ON THE ALERT PIPELINE, and the prop is shaped to
 * keep that true: `App.tsx` renders the Code tab BESIDE the snapshot's error
 * screen rather than inside it, precisely so a console that cannot reach its
 * database still runs a scan. So the whole thing is optional, and a `null`
 * leaves the report exactly as it was before J0.5.
 */
export interface QueueLink {
  /** The run window the console already holds. Not re-fetched, not re-sent. */
  cases: AlertCase[];
  openCase: (alertId: string) => void;
  /**
   * J0.7 — the Alerts tab's "By system" view, which is where the alerts about
   * one piece of code are stacked beside the flaws promoted out of it.
   */
  openSystems: () => void;
}

export function VulnPipeSection({
  prefill = null,
  queue = null,
  declared = null,
}: {
  prefill?: ScanPrefill | null;
  queue?: QueueLink | null;
  /**
   * J0.9 — the service inventory, for the launcher below. `App.tsx` reads it;
   * this section only passes it on, which is what keeps the Code tab a
   * component over props rather than a second reader of the console's
   * settings.
   */
  declared?: DeclaredCode | null;
}) {
  const { state, estimate, confirm, cancelEstimate, reset } = useScan();
  const { t, c } = useI18n();
  const { preferences, update } = usePreferences();

  /**
   * Acceptation automatique d'un devis négligeable.
   *
   * Seulement si l'utilisateur a lui-même posé un plafond dans les réglages
   * (0 par défaut, donc désactivé), et seulement quand le coût HAUT de la
   * fourchette passe sous ce plafond : accepter sur l'estimation basse
   * reviendrait à dépenser plus que le montant annoncé comme négligeable.
   *
   * Un devis non chiffrable n'est jamais accepté tout seul : « inconnu » ne
   * veut pas dire « petit ».
   */
  useEffect(() => {
    if (state.phase !== 'estimated' || !state.estimate) return;
    const ceiling = preferences.autoConfirmUnderUsd;
    if (ceiling <= 0) return;
    const { usd, free } = state.estimate.cost;
    const high = free ? 0 : usd?.high;
    if (high === undefined || high === null) return;
    if (high < ceiling) void confirm();
  }, [state.phase, state.estimate, preferences.autoConfirmUnderUsd, confirm]);

  /**
   * J0.5 — which findings of THIS scan are already cases.
   *
   * Memoised on the window's identity and the run id: the snapshot is replaced
   * on every poll, so without it the walk would be redone on every render of a
   * tab that is kept mounted. The index itself only looks at cases the SERVER
   * stamped `scan_target`, so an install that has promoted nothing walks the
   * window once and stops.
   */
  const index = useMemo(
    () => (queue === null ? null : promotedIndex(queue.cases, state.runId)),
    [queue?.cases, state.runId],
  );
  const promoted: PromotedLink | null = index === null || queue === null
    ? null
    : promotedLink(index, queue.openCase);

  /**
   * J0.7 — what the queue already holds about the code this scan read.
   *
   * Memoised on the same two things the index is, and for the same reason:
   * this tab is kept mounted, the snapshot is replaced on every poll, and the
   * walk is over the whole window.
   *
   * `launchedTarget` and NOT the report header's label — `shortLabel()` keeps
   * the last two path segments, so matching on it would compare
   * `src/billing-api` against an inventory line reading `/srv/src/billing-api`
   * and find nothing, silently. A display string is not an input, the rule
   * `ScanState.launchedTarget` exists for.
   */
  const onThisCode = useMemo(
    () => (queue === null ? null : codeIncidents(queue.cases, state.launchedTarget)),
    [queue?.cases, state.launchedTarget],
  );
  const inQueue: CodeIncidentsLink | null = onThisCode === null || queue === null
    ? null
    : { incidents: onThisCode, openSystems: queue.openSystems };

  const running = state.phase === 'running';
  const busy = running || state.phase === 'estimating';
  const report = state.snapshot?.report ?? null;
  const usage = state.snapshot?.usage ?? null;
  // `interrupted` est terminal au même titre que `done` et `failed` : l'omettre
  // laisserait la timeline masquée et aucun bouton pour relancer — un écran
  // figé sur un scan que plus personne n'exécute.
  const settled = state.phase === 'done' || state.phase === 'failed' || state.phase === 'interrupted';
  const showLive = running || settled;

  return (
    <div className="vp-embed">
      {/* Le titre et l'explication sont portes par l'en-tete d'onglet, commun a
          toute la console : les repeter ici donnait deux titres empiles. Ne
          reste que le rail, qui n'est pas decoratif — il sert de promesse avant
          le lancement et de reperage pendant. */}
      <section className="vp-hero vp-hero-rail">
        <StepRail currentStep={state.currentStep} />
      </section>

      {(state.phase === 'idle' || state.phase === 'estimating') && (
        <>
          {/*
            RE-KEYED BY THE PREFILL, NOT DRIVEN BY AN EFFECT. `defaultPath` is
            an initial value: the launcher owns its field afterwards, which is
            what lets someone edit it. Remounting is therefore the honest way
            to hand it a new target, and it costs nothing — the form holds no
            state worth keeping at the moment somebody asks for another one.
            An effect writing into the field would also run after the child's
            own, the ordering trap this codebase has already paid for.
          */}
          <ScanLauncher
            key={prefill?.n ?? 0}
            onLaunch={(input) => {
              if (preferences.rememberTarget) update({ lastTarget: input.target });
              estimate(input);
            }}
            busy={busy}
            defaultPath={prefill?.target ?? (preferences.rememberTarget ? preferences.lastTarget : '')}
            // A repository URL under the "folder" tab would be explained by
            // help text about folders. The tabs constrain nothing — the server
            // recognises the form on its own — so this only picks which
            // example is shown.
            defaultKind={prefill && /^https?:\/\//i.test(prefill.target) ? 'github' : preferences.defaultKind}
            defaultMode={preferences.defaultMode}
            declared={declared}
          />
          {/* The answer to « Estimate, then analyze ». The slot is rendered at
              `idle` too, so it is already in the document when the press puts a
              sentence in it. */}
          <Announce>
            {state.phase === 'estimating' && (
              <p className="vp-banner vp-banner-info">{t.estimate.estimating}</p>
            )}
          </Announce>
          <PipelineExplainer />
          <p className="vp-section-note">
            {c.code.docsHint} · {c.code.settingsHint}
          </p>
        </>
      )}

      {/* Polite, like every other answer here: whoever pressed is waiting for
          it, and an interruption buys nothing. */}
      <Announce>
        {state.error && <p className="vp-banner vp-banner-error">{state.error}</p>}
      </Announce>

      {state.phase === 'estimated' && state.estimate && (
        <EstimatePanel
          estimate={state.estimate}
          onConfirm={() => void confirm()}
          onCancel={cancelEstimate}
        />
      )}

      {showLive && state.runId && (
        <>
          <LiveActivity
            events={state.events}
            currentStep={state.currentStep}
            running={running}
            expectedRoutes={state.estimate?.routes_selected ?? null}
          />
          <section className="vp-progress-section">
            {/* Le sur-titre affichait EXACTEMENT la meme chaine que le titre
                pendant un scan — « les grandes etapes » deux fois, l'une
                au-dessus de l'autre. Un mot repete ne nomme rien, il oblige a
                verifier que ce sont bien deux choses differentes. */}
            <h2>{running ? t.timeline.heading : t.timeline.headingDone}</h2>
            <ScanTimeline
              events={state.events}
              showTechnicalDetail
              showExplanations
              openExplanations={preferences.explanationsByDefault}
              currentStep={state.currentStep}
            />
          </section>
        </>
      )}

      {running && <PipelineExplainer currentStep={state.currentStep ?? undefined} />}

      {report && (
        <ReportView
          report={report}
          target={state.snapshot?.target ?? null}
          /*
            J0.1 — the run id, so a finding promoted into the triage queue has a
            stable identity. Two presses on one finding of one scan are then one
            case, and the same flaw found by a LATER scan can still be triaged.
          */
          scanRunId={state.runId}
          /*
            J0.1 — and the target as it was TYPED, not the header's label.
            The label is shortened for display (`/srv/src/orders-api` reads
            `src/orders-api`), and the incident card hands this string back to
            the launcher: a shortened path resolves against the service's own
            working directory, which can be a different directory that exists.
          */
          scanTarget={state.launchedTarget}
          /*
            J0.5 — the findings of this scan that are already in the queue, and
            the way to open the case. Built from the window the console already
            holds; nothing is fetched and nothing is stored.
          */
          promoted={promoted}
          /*
            J0.7 — the detections the window already holds about this code, and
            the jump to the screen that stacks them. The symmetric half of
            J0.2: it says whether these findings are hypothetical.
          */
          inQueue={inQueue}
          /*
            La couverture vient du snapshot, pas du rapport : c'est le moteur
            qui sait combien d'adresses il a lues et combien lui ont echappe.
            Chaque champ reste nullable jusqu'ici — un scan qui n'a pas dit ce
            qu'il a couvert ne doit pas se voir attribuer une couverture.
          */
          coverage={{
            mode: state.snapshot?.effective_mode ?? null,
            filesIndexed: state.snapshot?.estimate?.target.files_indexed ?? null,
            routesFound: state.snapshot?.estimate?.target.routes_found ?? null,
            routesAnalyzed: state.snapshot?.routes_analyzed ?? null,
            routesFailed: state.snapshot?.routes_failed ?? null,
          }}
        />
      )}
      {usage && <UsagePanel usage={usage} />}

      {settled && (
        <button type="button" className="vp-secondary" onClick={reset}>
          {t.restart}
        </button>
      )}
    </div>
  );
}

/**
 * Les réglages de l'analyse de code, montés dans l'onglet Réglages.
 *
 * Ils chargent eux-mêmes la liste des moteurs disponibles : les faire
 * descendre depuis l'onglet Code aurait obligé à monter cet onglet pour
 * pouvoir régler quoi que ce soit.
 */
export { VulnPipeSettings } from './components/SettingsPage.tsx';
