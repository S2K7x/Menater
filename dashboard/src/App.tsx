/**
 * MENATER — console d'orchestration.
 *
 * ============================================================================
 * SEPT DESTINATIONS, UNE SEULE APPLICATION
 *
 *   Alertes  — ce qui est déjà arrivé, trié par ce qui bloque un humain ;
 *   Code     — ce qui va arriver : les failles encore dans le code ;
 *   Suivi    — les exécutions derrière les alertes, y compris celles qui n'ont
 *              produit aucun cas ;
 *   Mesures  — les deux taux qui décident du passage en mode réel ;
 *   Santé    — le diagnostic de bout en bout du pipeline ;
 *   Guide    — la documentation de tout ce qui précède ;
 *   Réglages — tous les réglages, y compris ceux de l'analyse de code.
 *
 * ============================================================================
 * TROIS CHOIX DE STRUCTURE QUI COMPTENT
 *
 *  1. AUCUN ONGLET DANS UN ONGLET. L'analyse de code avait autrefois sa propre
 *     barre (présentation / analyse / réglages). Ses trois destinations ont
 *     rejoint celles de la console. Une hiérarchie à deux niveaux fait perdre
 *     quelqu'un qui découvre l'outil, et double les endroits où chercher.
 *
 *  2. L'ONGLET CODE RESTE MONTÉ. Il tient un scan en cours et un flux
 *     d'événements ; le démonter en changeant d'onglet couperait l'analyse.
 *     Il n'est en revanche monté qu'à la PREMIÈRE visite : une console ouverte
 *     sur la file d'alertes n'a aucune raison de réveiller le moteur.
 *
 *  3. IL EST CHARGÉ À LA DEMANDE (`lazy`). C'est la moitié du poids de
 *     l'application ; quelqu'un qui ne fait que du triage ne le télécharge
 *     jamais.
 * ============================================================================
 */

import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AlertQueue } from './components/AlertQueue.tsx';
import { SystemPanel } from './components/SystemPanel.tsx';
import { PipelineAuthority } from './components/PipelineAuthority.tsx';
import { CaseView } from './components/CaseView.tsx';
import { MetricsPanel, StatBar } from './components/MetricsPanel.tsx';
import { HealthPanel } from './components/HealthPanel.tsx';
import { TracePanel } from './components/TracePanel.tsx';
import { IngestionPanel } from './components/IngestionPanel.tsx';
import { SettingsPage } from './components/SettingsPage.tsx';
import { NoticeList } from './components/Notices.tsx';
import { RulesPage } from './components/RulesPage.tsx';
import { IntelPanel } from './components/IntelPanel.tsx';
import { Assistant } from './components/Assistant.tsx';
import { FirstRun, PageHead, SectionBoundary } from './components/Guidance.tsx';
import { Icon, type IconName } from './components/Icon.tsx';
import { SectionPanel, SectionTabs } from './components/SectionTabs.tsx';
import { Mark } from './components/Mark.tsx';
import { api, ApiError, AuthRequiredError } from './lib/api.ts';
import { DEFAULT_TAB, parseRoute, routeHash, type Tab } from './lib/route.ts';
import { consoleDictionary } from './i18n/console.ts';
import { getCurrentLocale, useI18n } from './i18n/context.tsx';
import type { ConsoleSnapshot, DeclaredCode } from './lib/types.ts';

// Chargés à la demande : l'analyse de code pèse plus lourd que tout le reste
// de la console réuni.
const VulnPipeSection = lazy(() =>
  import('./vulnpipe/VulnPipeSection.tsx').then((m) => ({ default: m.VulnPipeSection })),
);
const VulnPipeSettings = lazy(() =>
  import('./vulnpipe/VulnPipeSection.tsx').then((m) => ({ default: m.VulnPipeSettings })),
);

/**
 * The Guide, on demand too — and for a reason of a different kind.
 *
 * The Code tab is deferred because it is heavy CODE. This one is deferred
 * because it is heavy TEXT: `i18n/guide.ts` holds the seventeen sections and
 * their hundred-odd points, and that prose is read by this one screen. Named
 * here with a static `import`, the whole of it would be in the chunk the
 * browser must have before the alert queue can paint — which is where it was,
 * measured at 34,907 bytes of 488,613, plus the three figures it draws and
 * their stylesheet.
 *
 * The two halves go together and neither does anything alone: the prose has to
 * leave `i18n/console.ts` (imported by `i18n/context.tsx`, i.e. by
 * everything), and this import has to stop being static. `guide-boundary.test.ts`
 * claims both.
 */
const DocsPanel = lazy(() =>
  import('./components/DocsPanel.tsx').then((m) => ({ default: m.DocsPanel })),
);

/**
 * Onglets qui lisent le snapshot du pipeline. `code` n'en fait pas partie : il
 * a sa propre source. La liste sert aux bandeaux d'erreur et a l'ecran de
 * chargement, qui n'ont rien a dire ailleurs.
 */
const PIPELINE_TABS: Tab[] = ['queue', 'trace', 'metrics', 'health'];


/**
 * Écran de connexion.
 *
 * Il n'affiche jamais pourquoi la tentative échoue au-delà de « mot de passe
 * incorrect » : distinguer « aucun mot de passe configuré » de « mauvais mot de
 * passe » renseignerait un attaquant sur l'état de l'installation.
 */
function LoginScreen({ onSuccess }: { onSuccess: () => void }) {
  const { c } = useI18n();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
      setPassword('');
      onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : c.login.unavailable);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="soc-app soc-login">
      <div className="soc-logo" style={{ marginBottom: 26 }}>
        <span className="soc-logo-sign">
          <Mark size={30} title="MENATER" />
        </span>
        <span className="soc-logo-mark">MENATER</span>
        <span className="soc-logo-word">
          Security
          <br />
          Operations
        </span>
      </div>
      <section className="soc-panel">
        <span className="soc-kicker">{c.login.kicker}</span>
        <h1>{c.login.title}</h1>
        <form onSubmit={submit}>
          <label className="soc-field">
            <span>{c.login.password}</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus
              autoComplete="current-password"
            />
          </label>
          {error ? (
            <div className="soc-banner soc-banner-error">
              <Icon name="alert" size={16} />
              <p>{error}</p>
            </div>
          ) : null}
          <button type="submit" className="soc-primary" disabled={busy || password === ''}>
            <Icon name="lock" size={15} />
            {busy ? c.login.submitting : c.login.submit}
          </button>
        </form>
        <p className="soc-faint" style={{ marginTop: 14 }}>
          {c.login.note}
        </p>
      </section>
    </div>
  );
}

/**
 * The lockup: the mark, then the wordmark, then what the product is.
 *
 * Both halves are drawn, not loaded — nothing to download, nothing that breaks
 * offline, and both take the theme's accent from the tokens rather than from a
 * second asset somebody has to remember to redraw. The mark's `fill` is
 * `currentColor`, so switching theme in Settings recolours it with the rest of
 * the screen and no code runs.
 *
 * The word carries the accessible name; the mark is decorative beside it, so
 * a screen reader announces "MENATER" once rather than twice.
 */
function Logo() {
  return (
    <div className="soc-logo">
      <span className="soc-logo-sign">
        <Mark size={30} />
      </span>
      <span className="soc-logo-mark">MENATER</span>
      <span className="soc-logo-word">
        Security
        <br />
        Operations
      </span>
    </div>
  );
}

const DEFAULT_REFRESH_S = 20;

export function App() {
  const { c, locale } = useI18n();
  /**
   * C1.1 — the tab comes from the address bar, and goes back to it.
   *
   * Read in the initial state rather than in an effect: a deep link that
   * arrived through an effect would paint the queue first and swap, which is
   * the ordering trap this project already records for the language provider.
   */
  const [tab, setTab] = useState<Tab>(() => parseRoute(window.location.hash) ?? DEFAULT_TAB);
  /**
   * Which view of the Alerts tab is showing (J0.4).
   *
   * HERE AND NOT INSIDE THE TAB, because opening a case replaces both views
   * with the incident card: state held in the component that renders them
   * would be reset by every round trip, and somebody working through one
   * system's alerts would be sent back to the table after each one.
   */
  const [alertsView, setAlertsView] = useState<'queue' | 'systems'>('queue');
  // L'analyse de code n'est montée qu'à la première visite de son onglet. Une
  // fois montée, elle le reste : la démonter couperait un scan en cours.
  //
  // DRIVEN BY THE TAB BEING OPEN, and not by the button that opened it: a deep
  // link and the Back button reach this tab without going through `openTab`,
  // and three call sites each remembering to mount it is how two of them end
  // up not doing it.
  const [codeMounted, setCodeMounted] = useState(tab === 'code');
  // Section du Guide a deplier quand on y arrive depuis « Comment ca marche ? ».
  const [docsSection, setDocsSection] = useState<string | null>(null);
  /**
   * The value the Lookup tab should open on. Carries a counter suffix so that
   * asking for the SAME address twice still re-runs it: without it the second
   * click on the same observable would change no state and look broken.
   */
  const [intelPrefill, setIntelPrefill] = useState<{ value: string; n: number } | null>(null);
  /**
   * The target the Code tab should open on, from an incident card (J0.3).
   *
   * Same counter trick as `intelPrefill`, and it earns it twice over here: the
   * Code tab stays MOUNTED once opened, so a launcher already on screen would
   * keep the field it was rendered with. The counter re-keys it.
   */
  const [codePrefill, setCodePrefill] = useState<{ target: string; n: number } | null>(null);
  /**
   * J0.9 — the service inventory, for the Code tab's launcher.
   *
   * `null` until the tab has been opened: the Guide and the Code tab are
   * deferred because most operators never open them, and a read on every
   * console load would spend a request on a screen nobody asked for.
   */
  const [declaredCode, setDeclaredCode] = useState<DeclaredCode | null>(null);
  const [snapshot, setSnapshot] = useState<ConsoleSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // null = on ne sait pas encore ; false = verrou actif, connexion requise.
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [authEnabled, setAuthEnabled] = useState(false);
  // Évite qu'un rafraîchissement automatique arrive après le démontage et
  // écrase un état plus récent choisi par l'utilisateur.
  const alive = useRef(true);
  // Un chargement deja parti. L'horloge de rafraichissement ne l'attend pas :
  // si le snapshot met plus longtemps que la cadence a revenir — le cas
  // pendant une reconstruction froide — les demandes s'empilaient, chacune
  // ralentissant les autres, et la derniere arrivee ecrasait la plus recente.
  const pending = useRef(false);

  const load = useCallback(async (force = false) => {
    // Un rafraichissement EXPLICITE (bouton, changement de langue) prime : on
    // le laisse partir meme si l'automatique tourne encore, sinon le clic
    // n'aurait aucun effet visible.
    if (pending.current && !force) return;
    pending.current = true;
    setRefreshing(true);
    try {
      const snap = await api.snapshot(force);
      if (!alive.current) return;
      setSnapshot(snap);
      setError(null);
    } catch (err) {
      if (!alive.current) return;
      if (err instanceof AuthRequiredError) {
        // Le verrou a été activé ailleurs, ou la session a expiré : on repasse
        // par l'écran de connexion plutôt que d'afficher une erreur cryptique.
        setAuthed(false);
        setError(null);
        return;
      }
      // Catalogue relu au moment de l'echec, pas capture a la creation du
      // callback : garder `load` stable evite qu'un changement de langue
      // relance l'effet de montage — et donc un double chargement.
      setError(
        err instanceof ApiError ? err.message : consoleDictionary(getCurrentLocale()).errors.load,
      );
    } finally {
      pending.current = false;
      if (alive.current) setRefreshing(false);
    }
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const st = await api.authStatus();
      setAuthEnabled(st.enabled);
      setAuthed(st.authenticated);
      return st.authenticated;
    } catch {
      // Si le statut lui-même est injoignable, l'API est morte : on laisse
      // l'écran principal afficher son erreur plutôt que l'écran de connexion.
      setAuthed(true);
      return true;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void checkAuth().then((ok) => {
      if (ok) void load();
    });
    return () => {
      alive.current = false;
    };
  }, [checkAuth, load]);

  // Le serveur redige une partie de ce qui s'affiche : notes de chaine de
  // traitement, constats bloquants, jeu d'exemple. Changer de langue doit donc
  // RELIRE le snapshot, pas seulement retraduire les libelles — sinon la file
  // reste dans l'ancienne langue jusqu'au prochain rafraichissement.
  //
  // ==========================================================================
  // THE GUARD IS ON THE LOCALE THAT WAS READ, NOT ON THE RENDER COUNT
  //
  // `authed` is in the dependency array because the body READS it, and a guard
  // in a dependency array is a TRIGGER: it goes from `null` to `true` once per
  // page load, when the auth probe answers. A `useRef(true)` skipping the first
  // run cannot cover for that — a render count is not the fact this effect
  // needs, which is *has the locale changed since the last read*. It spent its
  // one skip on the render before the probe answered, so every page load then
  // asked for `?force=1`, i.e. the one request that deliberately walks past
  // the fifteen-second cache `snapshot.ts` keeps so that "ten open tabs do not
  // hammer the database". Measured in Chromium against a real PostgreSQL 16:
  // two full-size answers per load — 10,804 B of duplicate wire bytes and a
  // 24-29 ms rebuild at the default window, 37,508 B and 52 ms at the
  // documented 500-run ceiling — of a window the cache had just answered in
  // 3 ms. Signing in paid it twice over, since `onSuccess` already forces one.
  //
  // Holding the locale that was last read makes the effect idempotent on
  // anything that is not a locale change, so it no longer matters what else
  // ends up in the dependencies. `app-forced-reload.test.tsx` counts the reads.
  //
  // WHAT A PAGE LOAD NOW SHOWS is what an open tab shows between two polls:
  // the cache's own cadence, which the footer already names ("Last check: …",
  // "refreshing automatically every 20 s"). It is not a new staleness — the
  // mount read was already unforced, so the queue painted first has always
  // been the cached one, and `snapshot()` revalidates behind a stale answer.
  // A read that wants the REAL state still asks for it: the Refresh button,
  // the sign-in, and the injection follow-up.
  // ==========================================================================
  const loadedLocale = useRef(locale);
  useEffect(() => {
    if (loadedLocale.current === locale) return;
    loadedLocale.current = locale;
    if (authed !== false) void load(true);
  }, [locale, authed, load]);

  // La cadence vient des réglages : la changer ne doit pas demander un
  // rechargement. On suspend l'horloge sur l'onglet Code : rafraîchir des
  // alertes qu'on ne regarde pas, pendant un scan, c'est de la charge inutile
  // sur le pipeline et un rendu de plus au milieu d'un flux d'événements.
  const refreshSeconds = snapshot?.refresh_seconds ?? DEFAULT_REFRESH_S;
  useEffect(() => {
    if (authed === false || tab === 'code') return undefined;
    const timer = setInterval(() => void load(), refreshSeconds * 1000);
    return () => clearInterval(timer);
  }, [load, refreshSeconds, authed, tab]);

  /**
   * ==========================================================================
   * C1.1 — THE ADDRESS BAR AND THE TAB, AND WHICH ONE WRITES WHICH
   *
   * Two writers, one rule each, and nothing else touches the URL:
   *
   *   `goTab`      — the operator changed screen. PUSHES, so Back returns to
   *                  the screen they came from.
   *   the effect   — the URL and the screen disagree for a reason that is not
   *                  a navigation: the first paint, a fragment nobody can
   *                  read, a hand-typed spelling. REPLACES, because the
   *                  console is correcting itself and an entry per correction
   *                  would make Back a key you press without anything moving.
   *
   * BOTH COMPARE BEFORE WRITING, and that is the measured part. On Chromium
   * 1194 and on jsdom 27 alike, `history.pushState` with the URL already in
   * the bar still appends an entry — `history.length` 3 → 4 — so a writer that
   * does not compare buys the user a second Back press per re-render.
   *
   * `popstate` IS THE ONLY LISTENER. Measured on the same two: it fires for
   * Back, for Forward, and for a fragment navigation (which is what pasting a
   * link into the bar of an open tab is). `hashchange` fires for the last of
   * those three only, and only when the string actually differs, so listening
   * to both handles the common case twice.
   * ==========================================================================
   */
  const goTab = useCallback((id: Tab) => {
    if (window.location.hash !== routeHash(id)) {
      window.history.pushState(null, '', routeHash(id));
    }
    setTab(id);
  }, []);

  useEffect(() => {
    const fromUrl = () => {
      const named = parseRoute(window.location.hash);
      const tabNow = named ?? DEFAULT_TAB;
      // A fragment this version cannot read is corrected, not obeyed: a bar
      // reading `#/nonsense` over the alert queue is a screen saying
      // something untrue about itself.
      if (window.location.hash !== routeHash(tabNow)) {
        window.history.replaceState(null, '', routeHash(tabNow));
      }
      setTab(tabNow);
    };
    fromUrl();
    window.addEventListener('popstate', fromUrl);
    return () => window.removeEventListener('popstate', fromUrl);
  }, []);

  // See `codeMounted` above: the tab being open is what mounts it.
  useEffect(() => {
    if (tab === 'code') setCodeMounted(true);
  }, [tab]);

  /**
   * J0.9 — the code this team declared, read when the Code tab is opened.
   *
   * ==========================================================================
   * WHY HERE AND NOT IN THE SECTION
   *
   * `QueueLink` states the rule this follows: the Code tab takes what the
   * console already holds as a PROP, because it has to keep running a scan on
   * an install whose database is unreachable — so it is rendered beside the
   * snapshot's error screen rather than inside it, and it reads nothing of the
   * console's own for itself.
   *
   * Keyed on the TAB and not on `codeMounted`, so the list is re-read whenever
   * somebody comes back to it: the inventory is edited in Settings, two tabs
   * away, and a pick list offering a repository that was deleted a minute ago
   * is a screen lying quietly. One `GET /api/settings` per visit — measured at
   * 1,106 B on a three-entry table, below `respond.ts`'s 4 kB gzip floor, so
   * that is what travels.
   *
   * A refused read is kept AS a refusal rather than collapsed into an empty
   * table: `catalogue-unread.test.ts`'s rule, and this effect is inside the
   * corpus that sweep walks.
   * ==========================================================================
   */
  useEffect(() => {
    if (tab !== 'code') return;
    let live = true;
    api
      .settings()
      .then((payload) => {
        if (live) setDeclaredCode({ entries: payload.settings.inventory.entries, error: null });
      })
      .catch((readError: unknown) => {
        if (!live) return;
        if (readError instanceof AuthRequiredError) {
          // The same answer `load()` gives, and here it is the ONLY thing that
          // can give it: the snapshot's clock is deliberately suspended on this
          // tab, so a session that expired while somebody reads a report would
          // otherwise surface as "Authentication required." printed beside the
          // target field, on a console that is refusing every other request.
          setAuthed(false);
          return;
        }
        setDeclaredCode({
          entries: [],
          // Catalogue read at the moment of the failure, like `load()`: a
          // reason is a non-empty string either way, so the three states stay
          // distinct — a list, a table nobody filled in, and a read that did
          // not answer.
          error: readError instanceof ApiError
            ? readError.message
            : consoleDictionary(getCurrentLocale()).errors.load,
        });
      });
    return () => {
      live = false;
    };
  }, [tab]);

  /**
   * J0.5 — the queue, handed to the Code tab so a report can find the cases
   * its own button opened.
   *
   * ABOVE THE LOGIN SCREEN'S EARLY RETURN, because it is a hook: placed with
   * the other derived values below it, signing in rendered fewer hooks than
   * the previous pass and React unmounted the whole application.
   * `app-routing.test.tsx` caught it on the locked-then-signed-in path.
   *
   * Memoised because the Code tab memoises its index on this object's `cases`,
   * and a fresh literal every render would make that memo miss every time — a
   * per-request nonce in a cached prefix, rebuilt in a dependency list.
   * `openCase` is the two lines the Tracking and Health tabs already use.
   */
  const queue = useMemo(
    () => ({
      cases: snapshot?.cases ?? [],
      openCase: (id: string) => {
        setSelected(id);
        goTab('queue');
      },
      /**
       * J0.7 — the screen that stacks a system's alerts beside the flaws
       * promoted out of its code. The scan report's one jump: naming a single
       * case out of several would be a tie-break, and this is the view J0.4
       * built for the question.
       */
      openSystems: () => {
        setAlertsView('systems');
        goTab('queue');
      },
    }),
    [snapshot, goTab],
  );

  if (authed === false) {
    return (
      <LoginScreen
        onSuccess={() => {
          setAuthed(true);
          void load(true);
        }}
      />
    );
  }

  // One spelling: the Code tab reads the very array the queue does.
  const cases = queue.cases;
  const selectedCase = selected ? (cases.find((x) => x.alert_id === selected) ?? null) : null;
  const blocked = cases.filter((x) => x.state === 'awaiting_approval').length;
  const failing = snapshot ? snapshot.health.blocking_findings.length : 0;
  const lost = snapshot?.trace.counts.attention ?? 0;

  /**
   * Dix onglets, quatre groupes.
   *
   * ==========================================================================
   * POURQUOI GROUPER PLUTOT QUE RACCOURCIR
   *
   * Une barre de dix boutons identiques se parcourt en dix comparaisons : rien
   * ne dit lesquels vont ensemble, donc rien ne permet d'en ecarter huit d'un
   * coup. Ce n'est pas une limite de MEMOIRE — les libelles sont a l'ecran,
   * personne ne les retient — c'est un cout de DECISION, et le remede y est la
   * categorisation, pas l'amputation : aucun onglet ne disparait.
   *
   * Les groupes sont separes par un simple trait. Pas de titre, pas de
   * sous-menu : un second niveau de navigation redonnerait ici ce qu'on vient
   * d'economiser, et la regle « aucun onglet dans un onglet » tient toujours.
   *
   *   1. LE TRAVAIL       — ce qu'on vient faire : trier, analyser.
   *   2. LE SYSTEME       — comment il travaille, et ce qu'il a produit.
   *   3. LES OUTILS       — ce qu'on va chercher soi-meme, ponctuellement.
   *   4. LA REFERENCE     — ce qu'on ouvre rarement, et qu'on veut trouver
   *                         toujours au meme endroit.
   * ==========================================================================
   */
  const tabs: Array<{ id: Tab; label: string; icon: IconName; count?: number; group: number }> = [
    { id: 'queue', label: c.nav.alerts, icon: 'queue', count: blocked, group: 1 },
    { id: 'code', label: c.nav.code, icon: 'code', group: 1 },
    // Juste apres Code : les deux onglets qui montrent COMMENT le systeme
    // travaille, avant ceux qui montrent ce qu'il a produit.
    //
    // « Ingestion » PLUTOT QUE « Workflow ». Le mot designait la machinerie et
    // pas la question : sur ce produit il veut deja dire trois choses —
    // l'editeur n8n, les six sous-workflows, le moteur integre — et quelqu'un
    // qui cherchait « comment mes alertes arrivent » n'avait aucune raison de
    // cliquer dessus. Le graphe n'a pas disparu : il est la troisieme section
    // de l'onglet, la ou « ce qui se passe une fois l'alerte arrivee » se lit
    // dans la suite de « comment elle arrive ».
    { id: 'ingestion', label: c.nav.ingestion, icon: 'chain', group: 2 },
    // Le compteur porte les chaines rompues, les chaines a l'arret et les
    // executions rattachees a rien. C'est le seul endroit ou ces trois pannes
    // se voient : sans pastille, il faudrait penser a ouvrir l'onglet.
    { id: 'trace', label: c.nav.trace, icon: 'chain', count: lost, group: 2 },
    { id: 'metrics', label: c.nav.metrics, icon: 'activity', group: 2 },
    { id: 'rules', label: c.nav.rules, icon: 'sliders', group: 2 },
    { id: 'health', label: c.nav.health, icon: 'shield', count: failing, group: 3 },
    // No counter, and there should not be one: this tab produces nothing that
    // waits for anybody. It is a question you come and ask.
    { id: 'intel', label: c.nav.intel, icon: 'search', group: 3 },
    { id: 'docs', label: c.nav.docs, icon: 'book', group: 4 },
    { id: 'settings', label: c.nav.settings, icon: 'sliders', group: 4 },
  ];

  const openTab = (id: Tab) => {
    setDocsSection(null);
    goTab(id);
  };

  /**
   * From an alert's observable to the Lookup tab, question already asked.
   *
   * This is the smallest version of what § 2 of the roadmap calls for: the two
   * halves of the console talking. An analyst reading a case had to select an
   * address, change tab and paste it; now the case hands it over.
   */
  const lookUp = (observable: string) => {
    setIntelPrefill((prev) => ({ value: observable, n: (prev?.n ?? 0) + 1 }));
    setDocsSection(null);
    goTab('intel');
  };

  /**
   * From an alert to the code that runs on the machine it is about (J0.3).
   *
   * The other half of the pair above, and the first thing in this console that
   * carries something from the SOC side to the analysis side. It fills the
   * launcher in and stops there — a scan costs money and is a human's click,
   * so nothing is estimated and nothing is started.
   */
  const analyse = (repository: string) => {
    setCodePrefill((prev) => ({ target: repository, n: (prev?.n ?? 0) + 1 }));
    setDocsSection(null);
    goTab('code');
  };

  /**
   * « Comment ca marche ? » : on ouvre le Guide SUR la section qui explique
   * l'onglet qu'on quitte. Un lien d'aide qui atterrit en haut d'une page de
   * huit sections repliees ne repond a rien.
   */
  const openGuide = (section: string) => {
    setDocsSection(section);
    goTab('docs');
  };

  return (
    <div className="soc-app">
      <header className="soc-header">
        <Logo />

        <nav className="soc-nav" aria-label={c.nav.sections}>
          {tabs.map((entry, i) => (
            <Fragment key={entry.id}>
              {/* Purement visuel, et donc `aria-hidden` : un lecteur d'ecran
                  annonce deja dix boutons dans une region nommee, et un trait
                  de plus n'y ajoute rien. */}
              {i > 0 && tabs[i - 1]!.group !== entry.group ? (
                <span className="soc-nav-sep" aria-hidden="true" />
              ) : null}
              <button
                type="button"
                className={`soc-tab ${tab === entry.id ? 'soc-tab-active' : ''}`}
                aria-current={tab === entry.id ? 'page' : undefined}
                onClick={() => openTab(entry.id)}
              >
                <Icon name={entry.icon} size={14} />
                <span className="soc-tab-label">{entry.label}</span>
                {entry.count ? <span className="soc-tab-count soc-tab-count-alert">{entry.count}</span> : null}
              </button>
            </Fragment>
          ))}
        </nav>

        <div className="soc-header-tools">
          {/* Pas de pastille « réel » : dire en permanence que tout est
              normal n'apprend rien, et occupe la place où l'anormal devrait
              se voir. Le mode démonstration, lui, reste annoncé — par le
              bandeau au-dessus de la file et par l'onglet Santé, qui en
              donnent aussi la RAISON. */}
          {/* LE SÉLECTEUR DE LANGUE VIT DANS LES RÉGLAGES, PAS ICI.
              C'est un choix qu'on fait une fois : lui garder une place
              permanente en tête de CHAQUE écran, à côté du rafraîchissement,
              lui donnait le même poids visuel qu'une commande qu'on utilise
              vingt fois par jour. Il reste sur l'écran de connexion, où les
              Réglages ne sont pas atteignables. */}
          <button
            type="button"
            className="soc-secondary soc-icon-button"
            onClick={() => void load(true)}
            disabled={refreshing}
            aria-label={c.header.refresh}
            title={c.header.refresh}
          >
            <Icon name="refresh" size={14} />
            <span className="soc-tab-label">{refreshing ? c.header.refreshing : c.header.refresh}</span>
          </button>
          {authEnabled ? (
            <button
              type="button"
              className="soc-secondary soc-icon-button"
              aria-label={c.header.leave}
              title={c.header.leave}
              onClick={async () => {
                await api.logout().catch(() => undefined);
                setAuthed(false);
              }}
            >
              <Icon name="lock" size={14} />
              <span className="soc-tab-label">{c.header.leave}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Les deux bandeaux parlent du pipeline d'alertes : ils n'ont rien à
          dire sur l'analyse de code, la documentation ou les réglages. */}
      {/* Acquittables ensemble : sur la file, ces deux bandeaux reviennent à
          CHAQUE rafraîchissement — toutes les vingt secondes par défaut — et
          répètent un état qu'on a déjà lu. Le bandeau d'erreur, lui, n'est pas
          acquittable une fois pour toutes : son texte porte la cause, et une
          cause différente est un message différent, donc non lu. */}
      <div style={{ marginTop: 20 }}>
        <NoticeList
          notices={[
            ...(error && PIPELINE_TABS.includes(tab)
              ? [{ scope: `app.error.${tab}`, tone: 'error' as const, text: error }]
              : []),
            ...(snapshot?.health.mode === 'demo'
              && (tab === 'queue' || tab === 'trace' || tab === 'metrics')
              ? [{
                scope: 'app.demo',
                tone: 'warn' as const,
                title: c.demoBanner.title,
                text: c.demoBanner.text,
              }]
              : []),
          ]}
        />
      </div>

      {/* L'analyse de code ne lit pas le pipeline d'alertes : elle ne doit donc
          pas être prise dans l'écran d'erreur du snapshot. Elle est rendue à
          côté, et cachée — pas démontée — quand un autre onglet est actif. */}
      {codeMounted ? (
        <main hidden={tab !== 'code'}>
          <PageHead
            kicker={c.pageHead.code.kicker}
            title={c.pageHead.code.title}
            lede={c.pageHead.code.lede}
            onGuide={() => openGuide('code')}
          />
          <SectionBoundary>
            <Suspense fallback={<p className="soc-empty">{c.common.loading}</p>}>
              <VulnPipeSection prefill={codePrefill} queue={queue} declared={declaredCode} />
            </Suspense>
          </SectionBoundary>
        </main>
      ) : null}

      {tab === 'code' ? null : !snapshot && PIPELINE_TABS.includes(tab) ? (
        error ? (
          // Sans ce cas, un échec de chargement laissait « Chargement… » à
          // l'écran indéfiniment : l'utilisateur ne pouvait pas distinguer une
          // console lente d'une console morte.
          <section className="soc-panel">
            <span className="soc-kicker">{c.errors.load}</span>
            <h2>{c.errors.nothingLoaded}</h2>
            <p className="soc-muted">{c.errors.nothingLoadedLede}</p>
            <button type="button" className="soc-primary" onClick={() => void load(true)} disabled={refreshing}>
              <Icon name="refresh" size={15} />
              {refreshing ? c.common.retrying : c.common.retry}
            </button>
          </section>
        ) : (
          <p className="soc-empty">{c.common.loading}</p>
        )
      ) : (
        <main>
          {tab === 'queue' && snapshot ? (
            <>
              {selectedCase ? null : (
                <>
                  <PageHead
                    kicker={c.pageHead.alerts.kicker}
                    title={c.pageHead.alerts.title}
                    lede={c.pageHead.alerts.lede}
                    onGuide={() => openGuide('queue')}
                  >
                    {/* La reponse a « est-ce que quelque chose m'attend ? » est
                        la premiere chose qu'on vient chercher : elle est ecrite
                        en toutes lettres, pas deduite d'un compteur. */}
                    <p className={blocked > 0 ? 'soc-waiting soc-waiting-on' : 'soc-waiting'}>
                      <Icon name={blocked > 0 ? 'alert' : 'check'} size={15} />
                      {blocked > 0 ? c.queue.waitingOnYou(blocked) : c.queue.nothingWaiting}
                    </p>
                  </PageHead>
                  <FirstRun onGo={(target) => (target === 'docs' ? openGuide('overview') : openTab(target))} />
                </>
              )}
              {/*
                A5 — WHAT THE PIPELINE IS ALLOWED TO DO, AND THE ONE WAY BACK.

                Rendered beside the stat bar rather than inside the page
                header, because the header is the one part of this tab that
                disappears: the three states you can be in here are the queue,
                the by-system view and an OPEN INCIDENT CARD, and the card is
                the state somebody is in when they see the containment that
                should not have happened.

                It is on this tab and not in the application header. The header
                already records why — « saying permanently that everything is
                normal teaches nothing, and occupies the place where the
                abnormal should be seen » — and names the pattern it chose
                instead: a banner above the queue, plus the tab that gives the
                reason. This is the abnormal half of that same rule.
              */}
              <PipelineAuthority
                shadowMode={snapshot.pipeline.shadow_mode}
                onChanged={() => load(true)}
              />
              <StatBar metrics={snapshot.metrics} />
              {selectedCase ? (
                <>
                  <button
                    type="button"
                    className="soc-secondary"
                    style={{ marginBottom: 18 }}
                    onClick={() => setSelected(null)}
                  >
                    <Icon name="queue" size={14} /> {c.queue.back}
                  </button>
                  <CaseView
                    alertCase={selectedCase}
                    onRefresh={() => void load(true)}
                    onLookUp={lookUp}
                    onAnalyse={analyse}
                  />
                </>
              ) : (
                <>
                  {/*
                    J0.4 — two views of the same window, and they answer
                    different questions: the table says what to work on next,
                    the system view says what one asset is carrying.

                    NO COUNTER ON EITHER TAB, although `SectionTabs`'s first
                    rule asks for one on anything hidden that needs action.
                    What needs action here is "n waiting on you", and it is
                    written in the page header thirty pixels above, visible
                    whichever view is open — a second copy of it on the bar
                    would be the same thing said twice on one screen.
                  */}
                  <SectionTabs
                    items={[
                      { id: 'queue', label: c.systems.viewQueue, icon: 'queue' },
                      { id: 'systems', label: c.systems.viewSystems, icon: 'chip' },
                    ]}
                    active={alertsView}
                    onChange={setAlertsView}
                    label={c.systems.viewsLabel}
                  />
                  <SectionPanel id="queue" active={alertsView === 'queue'}>
                    <AlertQueue cases={cases} selectedId={selected} onSelect={setSelected} />
                  </SectionPanel>
                  <SectionPanel id="systems" active={alertsView === 'systems'}>
                    <SystemPanel cases={cases} onSelect={setSelected} onAnalyse={analyse} />
                  </SectionPanel>
                </>
              )}
            </>
          ) : null}

          {/* L'onglet Ingestion ne lit PAS le snapshot : il decrit comment les
              alertes entrent et ce qui les traite, pas ce qui en est sorti. Il
              reste donc consultable quand n8n — ou la base — est injoignable,
              ce qui est precisement le moment ou on veut comprendre comment le
              systeme est cable. */}
          {tab === 'ingestion' ? <IngestionPanel onGuide={() => openGuide('sources')} /> : null}

          {tab === 'trace' && snapshot ? (
            <>
              <PageHead
                kicker={c.pageHead.trace.kicker}
                title={c.pageHead.trace.title}
                lede={c.pageHead.trace.lede}
                onGuide={() => openGuide('trace')}
              />
              <TracePanel
                trace={snapshot.trace}
                onOpenCase={(id) => {
                  setSelected(id);
                  goTab('queue');
                }}
                onRefresh={() => void load(true)}
              />
            </>
          ) : null}

          {tab === 'metrics' && snapshot ? (
            <>
              <PageHead
                kicker={c.pageHead.metrics.kicker}
                title={c.pageHead.metrics.title}
                lede={c.pageHead.metrics.lede}
                onGuide={() => openGuide('metrics')}
              />
              <MetricsPanel metrics={snapshot.metrics} />
            </>
          ) : null}

          {tab === 'health' && snapshot ? (
            <>
              <PageHead
                kicker={c.pageHead.health.kicker}
                title={c.pageHead.health.title}
                lede={c.pageHead.health.lede}
                onGuide={() => openGuide('health')}
              />
              <HealthPanel
                health={snapshot.health}
                onRefresh={() => void load(true)}
                onOpenCase={(id) => {
                  setSelected(id);
                  goTab('queue');
                }}
              />
            </>
          ) : null}

          {tab === 'intel' ? (
            <>
              <PageHead
                kicker={c.pageHead.intel.kicker}
                title={c.pageHead.intel.title}
                lede={c.pageHead.intel.lede}
                onGuide={() => openGuide('intel')}
              />
              {/* Its own boundary: it reaches five third-party services, and a
                  failure in there must not unmount the console around it. */}
              <SectionBoundary>
                <IntelPanel prefill={intelPrefill} />
              </SectionBoundary>
            </>
          ) : null}

          {/* Its own boundary and its own fallback, like the Code tab: a chunk
              that fails to arrive must stay inside this tab rather than
              unmounting the console around it. */}
          {tab === 'docs' ? (
            <SectionBoundary>
              <Suspense fallback={<p className="soc-empty">{c.common.loading}</p>}>
                <DocsPanel openSection={docsSection} />
              </Suspense>
            </SectionBoundary>
          ) : null}

          {/* Les règles ont leur propre source — la base — et ne lisent pas le
              snapshot : elles ne doivent donc pas être prises dans l'écran de
              chargement ni le bandeau d'erreur du pipeline. */}
          {tab === 'rules' ? (
            <SectionBoundary>
              <RulesPage />
            </SectionBoundary>
          ) : null}

          {tab === 'settings' ? (
            <SettingsPage
              onChanged={() => {
                void checkAuth();
                void load(true);
              }}
              /* Settings cannot know this: nothing tells the console a source
                 exists until it sends something. Demo cases are invented, so
                 they would tick the box on an install that has never received
                 an alert. */
              alertsSeen={snapshot?.health.mode !== 'demo' && cases.length > 0}
              codeSection={
                <SectionBoundary>
                  <Suspense fallback={<p className="soc-empty">{c.common.loading}</p>}>
                    <VulnPipeSettings />
                  </Suspense>
                </SectionBoundary>
              }
            />
          ) : null}
        </main>
      )}

      {/*
        The assistant lives OUTSIDE <main>: it follows the operator from tab to
        tab, and the page context it receives is what saves it from asking
        "which alert?" when a case is already open.

        It stays mounted, like the Code tab and for the same reason:
        unmounting it on a tab change would lose the conversation in progress —
        and the next question is usually about the screen just opened.
      */}
      <Assistant
        page={{ tab, alert_id: selected ?? undefined }}
        onOpenGuide={() => openGuide('assistant')}
      />

      <footer className="soc-footer">
        <p>{c.header.footer}</p>
        {snapshot ? (
          <p>
            {c.header.lastCheck(new Date(snapshot.health.checked_at).toLocaleTimeString())} ·{' '}
            {c.header.autoRefresh(refreshSeconds)}
          </p>
        ) : null}
      </footer>
    </div>
  );
}
