/**
 * Catalogue des messages produits par le SERVEUR de la console.
 *
 * ============================================================================
 * POURQUOI LE SERVEUR AUSSI
 *
 * Traduire seulement l'interface donne un écran à moitié anglais : les
 * libellés de colonnes changent de langue, mais « Node « Validate Alert Schema »
 * absent : la chaîne est rompue » reste en français, et c'est précisément la
 * phrase que quelqu'un doit comprendre pour réparer son installation.
 *
 * Le diagnostic, les notes de chaîne de traitement et le jeu de démonstration
 * sont donc rédigés ici, dans les deux langues, et rendus dans celle que le
 * client demande (`?locale=`).
 *
 * ============================================================================
 * TYPÉ, COMME LE CATALOGUE DE L'INTERFACE
 *
 * Une clé ajoutée d'un seul côté ne compile pas. C'est le seul garde-fou qui
 * tienne : personne ne relit deux fois mille lignes de messages d'erreur.
 * ============================================================================
 */

export const LOCALES = ['en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

/** Normalise ce qui arrive de la requête. Tout le reste retombe sur le défaut. */
export function normalizeLocale(raw: unknown): Locale {
  return typeof raw === 'string' && (LOCALES as readonly string[]).includes(raw)
    ? (raw as Locale)
    : DEFAULT_LOCALE;
}

export interface ServerMessages {
  /** Refus d'écriture sur les variables de pipeline. */
  variables: {
    unknownKeys: (keys: string) => string;
    notANumber: (key: string, value: string) => string;
  };
  /**
   * Groupes du diagnostic : ils servent de titres de section à l'écran.
   *
   * This list IS the list `diagnostics.ts` uses, and
   * `diagnostics-groups.test.ts` compares the two. It carried four more —
   * Access, Workflows, Chaining, Configuration — for as long as it existed:
   * the n8n-era report that produced them is gone, and nothing could say so.
   * The orphan sweep could not, either: it searches the bare leaf NAME across
   * the source, and those four are ordinary words that appear everywhere.
   */
  groups: {
    contract: string;
    credentials: string;
    executions: string;
    database: string;
    ingestion: string;
  };

  diag: {
    dbLabel: string;
    dbNotConfigured: string;
    dbReachable: (host: string, name: string) => string;
    dbRemedy: string;

    schemaLabel: string;
    schemaOk: (count: number) => string;
    schemaMissing: (tables: string) => string;
    schemaRemedy: string;

    modelKeyLabel: string;
    modelKeySet: (source: string) => string;
    modelKeyMissing: string;
    modelKeyRemedy: string;

    slackLabel: string;
    shodanLabel: string;
    abuseLabel: string;
    vtLabel: string;
    credSet: (source: string) => string;
    credMissing: string;

    contractLabel: (workflow: string) => string;
    contractOk: (count: number) => string;
    contractMissing: (nodes: string) => string;
    contractNoWorkflow: string;
    contractRemedy: string;

    execLabel: string;
    execSeen: (count: number) => string;
    execNone: string;
    execNoStore: string;

    webhookLabel: string;
    webhookSkipped: string;
    webhookClosed: string;
    webhookRemedy: string;
    webhookNoSecret: string;
    webhookSecretRemedy: string;
    webhookOk: string;
    webhookUnexpected: (status: number, reason: string) => string;
  };

  /** Notes de la chaîne de traitement, reconstruites depuis les exécutions. */
  stages: {
    received: string;
    rejected: (errors: string) => string;
    dedupUnavailable: (error: string) => string;
    sources: (ok: string, degraded: boolean) => string;
    noneLabel: string;
    /** Verdicts du modèle, en clair. Inconnu = rendu tel quel. */
    verdicts: Record<string, string>;
    decision: (verdict: string, confidence: number | null, fallback: boolean) => string;
    awaitingApproval: string;
    approved: (who: string) => string;
    /**
     * Issue du routage, en clair.
     *
     * Le pipeline produit des identifiants (`shadow_logged`, `auto_closed`).
     * Les afficher tels quels dans la chaîne de traitement demandait au
     * lecteur de deviner : la table ci-dessous les traduit, et tout ce qui
     * n'y figure pas est rendu tel quel — inventer serait pire.
     */
    outcomes: Record<string, string>;
    auditSealed: (row: number) => string;
    auditLost: (failure: string) => string;
    errorHandled: (code: string) => string;
    unknown: string;
  };

  /**
   * Jeu d'exemple.
   *
   * Ses phrases sont ici pour la même raison que les autres : quelqu'un qui
   * découvre l'outil en anglais tombe d'abord dessus, et un écran de
   * démonstration à moitié français ne démontre rien.
   */
  demo: {
    isolateIntent: (host: string, minutes: number) => string;
    isolateBlast: (host: string, minutes: number) => string;
    isolateRollback: (minutes: number) => string;
    fileServerBlast: (minutes: number, seats: number) => string;
    shortRollback: string;
    triggerContainment: (action: string) => string;
    triggerConfidence: (value: number) => string;
    triggerBelow: (value: number, floor: number) => string;
    triggerNeedsHuman: string;
    escalateIntent: string;
    escalateBlast: string;
    escalateRollback: string;
    approvedReason: string;
    cappedConfidence: (value: number, sources: string) => string;
    forcedNeedsHuman: (floor: number) => string;
    fallbackReasoning: string;
    modelUnavailable: (attempts: number) => string;
    auditWriteFailed: (attempts: number) => string;
  };

  /** Réponses des routes : tests de connexion, approbations, injection. */
  api: {
    authRequired: string;
    tooManyAttempts: (seconds: number) => string;
    wrongPassword: string;
    passwordFirst: string;
    /** Says WHAT is wrong with the inventory, never just "invalid". */
    inventoryRefused: (problems: string[]) => string;
    /** Says WHY the policy was refused, in the policy door's own words. */
    ingestionRefused: (reason: string) => string;
    hostMissing: string;
    /**
     * Refuses the REQUEST, and says nothing about the network: the value named
     * no port, so nothing was dialled and there is nothing to report about a
     * machine.
     */
    portInvalid: (value: string) => string;
    portCaveat: string;
    caseNotFound: (id: string) => string;
    /**
     * S1.1 — the triage status was refused because the console cannot see the
     * case. It names the CONSEQUENCE, because "not found" alone leaves open
     * whether the status was written anyway.
     */
    triageUnknownCase: (id: string) => string;
    /** The word was none of the three a triage status can be, and which. */
    triageStatusInvalid: (allowed: string[]) => string;
    /** No database means a triage status has nowhere to be written. */
    triageNoDatabase: string;
    /** The write reached the database and the database refused it. */
    triageFailed: (error: string) => string;
    /**
     * S1.2 — the note was blank, or nothing but whitespace.
     *
     * It names what was written, which is NOTHING, because a note silently
     * dropped is a note the analyst believes is on the card.
     */
    noteEmpty: string;
    /** The note was longer than the cap: the measurement, and the cap. */
    noteTooLong: (chars: number, cap: number) => string;
    /** The case already holds as many notes as it may: the count, and the cap. */
    noteCapReached: (held: number, cap: number) => string;
    /** No database means a note has nowhere to be written. */
    noteNoDatabase: string;
    /**
     * No database means the notes cannot be READ, which is not "no notes" —
     * the same distinction `rulesNoDatabase` draws one screen over.
     */
    notesNoDatabase: string;
    /** The write reached the database and the database refused it. */
    noteFailed: (error: string) => string;
    /** The read reached the database and the database refused it. */
    notesUnreadable: (error: string) => string;
    ruleNotFound: (id: string) => string;
    /** No database means the rules cannot be READ, which is not "no rules". */
    rulesNoDatabase: string;
    simulateNoEngine: string;
    simulateStarted: (scenario: string, status: string) => string;
    /** The pipeline refused the injected alert: its status, and its own reason. */
    simulateRefused: (scenario: string, status: number, detail: string | null) => string;
    /** J0.1 — no database means a promoted finding has nowhere to go. */
    promoteNoEngine: string;
    /** The body was not the shape the route needs, and which part. */
    promoteInvalid: (errors: string[]) => string;
    /** The finding entered the pipeline: the run's own status. */
    promoteStarted: (what: string, status: string) => string;
    /** The pipeline refused it: its status, and its own reason. */
    promoteRefused: (what: string, status: number, detail: string | null) => string;
    /** The engine threw before the pipeline could answer at all. */
    promoteFailed: (what: string, error: string) => string;
    approverRequired: string;
    /** The answer was neither of the two words a decision can be. */
    approvalDecisionInvalid: string;
    engineUnavailable: string;
    approvalUnknownToken: string;
    approvalFailed: (error: string) => string;
    approvalSent: string;
    unknownRoute: string;
    /**
     * The body was refused for its SIZE, before anything read it — so the
     * sentence says nothing about what it contained.
     */
    bodyTooLarge: (limit: string) => string;
    /**
     * The body arrived and does not parse. Same rule as the size refusal: it
     * says what WE refused, never what the body should have held.
     */
    bodyNotJson: string;
    /** The body parses and is not an object — `null`, a number, a string. */
    bodyNotAnObject: string;
    replayUnknownCase: (id: string) => string;
    replayNoPayload: (id: string) => string;
    replaySent: (id: string) => string;
    replayRefused: (status: number, detail: string | null) => string;
    replayUnreachable: (error: string) => string;

    /* --- S1.3: the audit chain's own verification ------------------------ */
    /** No database means there is no chain, which is not an intact one. */
    chainNoDatabase: string;
    /**
     * The walk could not be made. `cause` already carries `describePgError`'s
     * sentence, so this adds the CONSEQUENCE and never re-describes the fault:
     * describing it twice prints one cause under two prefixes.
     */
    chainUnreadable: (cause: string) => string;
    /** Nothing has been audited yet. Not a verified chain — an empty table. */
    chainEmpty: string;
    /** Every row walked matches, and the walk was the whole table. */
    chainIntact: (checked: number) => string;
    /** Every row walked matches, and the walk was NOT the whole table. */
    chainPartial: (checked: number, total: number) => string;
    /**
     * Rows that no longer match. Says how much of the table was walked,
     * because "3 rows are wrong" means something different over 2,644 rows
     * and over the most recent 50,000 of a million.
     */
    chainBroken: (broken: number, checked: number, complete: boolean) => string;
  };

  /** État lisible de la source de données, affiché dans l'onglet Santé. */
  health: {
    forcedDemo: string;
    noDatabase: string;
    auditLostRows: (n: number) => string;
    noRecentRuns: string;
    unreachable: (error: string) => string;
    casesRebuilt: (count: number) => string;
    auditOk: string;
    auditUnknownInDemo: string;
    /** Constats bloquants : ils restent affichés tant qu'ils sont observés. */
    findingNoAudit: string;
    findingModelUnavailable: string;
    findingReplay: string;
    findingBrokenChains: (n: number) => string;
    findingStalledChains: (n: number) => string;
    findingOrphanRuns: (n: number) => string;
    /**
     * S1.1 — the triage table could not be read, so no case on the queue can
     * say whether somebody already has it. Carries pg's own cause.
     */
    findingTriageUnreadable: (cause: string) => string;
  };
}

/* ==========================================================================
 * FRANÇAIS
 * ========================================================================== */


/* ==========================================================================
 * ENGLISH
 * ========================================================================== */

/**
 * A count an operator reads out loud. Grouped, because these are the only
 * numbers in this catalogue that run to six digits \u2014 the rest count broken
 * chains, and `12` needs no separator.
 */
const n = (value: number): string => value.toLocaleString('en-US');

const EN: ServerMessages = {
  variables: {
    unknownKeys: (keys) =>
      `Unknown variable(s): ${keys}. A key no workflow reads would look like a setting that applies — and it would not.`,
    notANumber: (key, value) => `"${key}" expects a number, got "${value}".`,
  },
  groups: {
    contract: 'Console contract',
    credentials: 'Credentials',
    executions: 'Runs',
    database: 'Database',
    ingestion: 'Pipeline entry point',
  },

  diag: {
    dbLabel: 'Database',
    dbNotConfigured:
      'No coordinates: the engine is not mounted, so every alert dies before it '
      + 'is triaged \u2014 and the failure shows only inside a webhook reply.',
    dbReachable: (host, name) => `Reachable \u2014 ${host}, database \u201c${name}\u201d.`,
    dbRemedy: 'Settings \u2192 Database, or MENATER_DB_* in the environment.',

    schemaLabel: 'SQL schema applied',
    schemaOk: (count) => `The ${count} tables the pipeline writes are present.`,
    schemaMissing: (tables) =>
      `Missing: ${tables}. Runs, audit or deduplication will fail at write time.`,
    schemaRemedy:
      'The sql/ files run on the database\u2019s FIRST start only. On an existing '
      + 'stack, apply them by hand with psql.',

    modelKeyLabel: 'Triage model key',
    modelKeySet: (source) => `Set (from the ${source}).`,
    modelKeyMissing:
      'Absent: every alert takes the fail-safe verdict \u2014 needs_human, '
      + 'confidence 0, escalate. The pipeline runs and nothing is triaged.',
    modelKeyRemedy: 'Settings \u2192 Credentials, or OPENROUTER_APIKEY in the environment.',

    slackLabel: 'Slack (approvals, escalation)',
    shodanLabel: 'Shodan (enrichment)',
    abuseLabel: 'AbuseIPDB (enrichment)',
    vtLabel: 'VirusTotal (enrichment)',
    credSet: (source) => `Set (from the ${source}).`,
    // A WARNING, never a failure: a pipeline with no threat-intelligence key
    // still triages, it just triages on less.
    credMissing: 'Absent: this source is never queried, and says so on the case.',

    contractLabel: (workflow) => `${workflow} \u2014 nodes the console reads`,
    contractOk: (count) => `The ${count} node outputs the console builds a case from are present.`,
    contractMissing: (nodes) =>
      `Missing: ${nodes}. The console would show cases with pieces absent rather than an error.`,
    contractNoWorkflow: 'Workflow not registered in the engine.',
    contractRemedy:
      'A node id was renamed in server/engine/workflows/ without updating '
      + 'NODE_CONTRACT in server/engine/cases.ts. The two must move together.',

    execLabel: 'History',
    execSeen: (count) => `${count} recent run(s) in the journal.`,
    execNone: 'No run yet: real health cannot be judged.',
    execNoStore: 'No database: the run journal cannot be read.',

    webhookLabel: 'Entry point /api/ingest',
    webhookSkipped: 'Probe disabled for this diagnostic.',
    webhookClosed: 'The entry point is closed: no alert can come in.',
    webhookRemedy: 'Settings \u2192 Ingestion, after setting a shared secret.',
    webhookNoSecret:
      'No shared secret: the entry point stays CLOSED rather than open to '
      + 'everyone. An alert is what triggers isolating a machine.',
    webhookSecretRemedy: 'Set a shared secret in Settings \u2192 Ingestion.',
    // 400 IS THE PASS: the probe is invalid on purpose, so a rejection proves
    // the route, the secret, the normalizer and the validator all work.
    webhookOk: 'The probe was rejected as invalid, which is the expected answer: the path works end to end.',
    webhookUnexpected: (status, reason) =>
      `Unexpected answer: HTTP ${status}${reason ? ` (${reason})` : ''}. `
      + 'An invalid probe should be refused with a 400.',
  },

  stages: {
    received: 'alert received and validated',
    rejected: (errors) => `rejected: ${errors}`,
    dedupUnavailable: (error) => `deduplication unavailable: ${error}`,
    sources: (ok, degraded) => `sources queried: ${ok}${degraded ? ' — incomplete intelligence' : ''}`,
    noneLabel: 'none',
    verdicts: {
      true_positive: 'real threat',
      false_positive: 'false alarm',
      needs_human: 'human decision required',
    },
    decision: (verdict, confidence, fallback) =>
      `${verdict}${confidence === null ? '' : ` (confidence ${confidence})`}${fallback ? ' — fallback verdict' : ''}`,
    awaitingApproval: 'waiting on a human approval',
    approved: (who) => `accepted by ${who}`,
    outcomes: {
      shadow_logged: 'decision logged, nothing was run (watch-only mode)',
      auto_closed: 'alert closed automatically: nothing to do',
      ticket_created: 'ticket raised for an analyst',
      timeout_escalated: 'expired with no answer: escalated, nothing was run',
      approved: 'approval accepted by a human',
      rejected: 'approval declined by a human',
      isolate_host_temporary: 'host cut off the network, temporarily',
      escalated: 'escalated to an analyst',
      // Nobody was asked, so nothing waited. Distinct on purpose from
      // `approval_request_failed`: "we chose not to ask" and "we could not
      // ask" call for different fixes.
      not_notified: 'below your notification threshold: no approval asked, nothing was run',
      approval_request_failed: 'approval request could not be posted: escalated, nothing was run',
    },
    auditSealed: (row) => `audit row #${row} sealed`,
    auditLost: (failure) => `audit write LOST: ${failure}`,
    errorHandled: (code) => `technical incident handled: ${code}`,
    unknown: 'step with no detail',
  },

  demo: {
    isolateIntent: (host, minutes) =>
      `Temporarily cut ${host} off the network for ${minutes} minutes (network quarantine: the machine stays powered on and reachable from the console).`,
    isolateBlast: (host, minutes) =>
      `${host} loses all network connectivity for ${minutes} min: user sessions dropped, hosted services unreachable, monitoring failing on that host. No other host affected. No data touched.`,
    isolateRollback: (minutes) =>
      `Automatic revert when the ${minutes} min timer expires, with no action needed. Immediate manual revert: POST /api/isolate/revert with the alert id (effective in under 30 s).`,
    fileServerBlast: (minutes, seats) =>
      `File server: shares unavailable to roughly ${seats} desks for ${minutes} min. No data deleted.`,
    shortRollback: 'Automatic revert when the timer expires. Immediate manual revert possible.',
    triggerContainment: (action) => `containment action proposed (${action})`,
    triggerConfidence: (value) => `confidence ${value} after capping`,
    triggerBelow: (value, floor) => `confidence ${value} below the ${floor} threshold`,
    triggerNeedsHuman: '“human decision” verdict',
    escalateIntent: 'Escalate the alert to a senior analyst, with the full context.',
    escalateBlast: 'No technical impact. Costs analyst time.',
    escalateRollback: 'Close the escalation. No side effect.',
    approvedReason:
      'Confirmed with the workstation: the file was indeed executed. Isolating for the duration of the clean-up.',
    cappedConfidence: (value, sources) =>
      `confidence capped at ${value} (incomplete intelligence: ${sources})`,
    forcedNeedsHuman: (floor) => `verdict forced to “human decision” (confidence < ${floor})`,
    fallbackReasoning:
      'Verdict forced by the pipeline: the model is unreachable or erroring. No analysis available for this alert.',
    modelUnavailable: (attempts) =>
      `Model unreachable after ${attempts} attempts — fallback “human decision” verdict issued.`,
    auditWriteFailed: (attempts) =>
      `AUDIT WRITE LOST after ${attempts} attempts. The decision was made with no trace: a compliance incident, to be replayed.`,
  },

  api: {
    authRequired: 'Authentication required.',
    tooManyAttempts: (seconds) => `Too many attempts. Try again in ${seconds} s.`,
    wrongPassword: 'Wrong password.',
    passwordFirst: 'Set a password before turning the lock on, or the console becomes unreachable.',
    // The whole list, not the first problem: fixing a pasted inventory one
    // round trip per line is how somebody gives up on the screen.
    inventoryRefused: (problems) => `Service inventory not saved. ${problems.join(' ')}`,
    // The REASON is `normalizePolicyInput`'s, verbatim — `PUT /api/ingestion/policy`
    // answers that same sentence, and a second wording here is how the two
    // start disagreeing. What this adds is the consequence: nothing was saved.
    ingestionRefused: (reason) => `Ingestion policy not saved. ${reason}`,
    hostMissing: 'Host missing.',
    // "nothing was dialled" is the half this sentence exists for: the old
    // answer was "nothing is listening on this port", which sent somebody to
    // look at a database the console had never contacted.
    portInvalid: (value) =>
      `"${value}" is not a port number: nothing was dialled. Give a whole number between 1 and 65535.`,
    portCaveat:
      'The port answers. That verifies neither the credentials nor that the tables exist \u2014 run the connectivity test on the Health tab for that.',
    caseNotFound: (id) => `Case ${id} not found.`,
    // WHY THE WINDOW IS NAMED: the console reads a bounded number of recent
    // runs, so a case can be real and still invisible here. Saying only "not
    // found" would send somebody looking for a mapping bug at the sender.
    triageUnknownCase: (id) =>
      `Case ${id} is not in the console’s current window: no triage status was written.`,
    // The three words, listed. A refusal that does not say what it would have
    // accepted is a refusal somebody has to guess their way out of.
    triageStatusInvalid: (allowed) =>
      `Triage status must be one of: ${allowed.join(', ')}. Nothing was written.`,
    triageNoDatabase:
      'No database configured: there is nowhere to record who is working on this case. '
      // WHERE TO FIX IT, like `rulesNoDatabase` and `simulateNoEngine` above.
      + 'Settings → Database.',
    triageFailed: (error) =>
      `The triage status was not written: ${error}`,
    // WHAT WAS WRITTEN, named: "invalid" alone leaves open whether a blank note
    // was stored as a blank note.
    noteEmpty:
      'An investigation note cannot be empty. Nothing was written.',
    // BOTH NUMBERS. A refusal that gives only the limit makes the writer guess
    // how far over they are, on a body they cannot see the length of.
    noteTooLong: (chars, cap) =>
      `This note is ${chars} characters and the limit is ${cap}. Nothing was written.`,
    // THE COUNT, because the ceiling is per CASE and the reader has to know it
    // is this case that is full and not the console.
    noteCapReached: (held, cap) =>
      `This case already holds ${held} investigation notes, which is the limit of ${cap}. `
      + 'Nothing was written.',
    noteNoDatabase:
      'No database configured: there is nowhere to record an investigation note. '
      // WHERE TO FIX IT, like `triageNoDatabase` above.
      + 'Settings → Database.',
    notesNoDatabase:
      'No database configured: the investigation notes cannot be read. An empty list '
      + 'would read as "no notes", which is not the same thing. Settings → Database.',
    noteFailed: (error) =>
      `The investigation note was not written: ${error}`,
    // NOT an empty list. The same refusal `rulesNoDatabase` makes, for a read
    // that reached the database and came back with a cause.
    notesUnreadable: (error) =>
      `The investigation notes could not be read, so this case may have notes that are `
      + `not shown: ${error}`,
    ruleNotFound: (id) => `Rule ${id} not found.`,
    rulesNoDatabase:
      'No database configured: the rules cannot be read. An empty list would read '
      // WHERE TO FIX IT, like `simulateNoEngine` just below — same missing
      // database, and that key has ended this way since it was written.
      + 'as "no rules", which is not the same thing. Settings → Database.',
    simulateNoEngine:
      'No database configured: the built-in engine is not mounted, so the test alert '
      + 'has nowhere to go. Settings → Database.',
    simulateStarted: (scenario, status) =>
      `Scenario "${scenario}" injected into the console pipeline (${status}).`,
    simulateRefused: (scenario, status, detail) => {
      // The reason the pipeline WROTE, or the plain statement that it wrote
      // none — never a placeholder standing in for one.
      const why = detail ? ` — ${detail}.` : ', with no reason recorded.';
      if (status === 0) {
        return `Scenario "${scenario}" reached no answer in the pipeline: the run broke `
          + `before deciding${detail ? ` — ${detail}.` : '.'}`;
      }
      // A DUPLICATE IS NOT A MALFUNCTION. The `burst` scenario exists to show
      // deduplication working, so the sentence says what happened rather than
      // reading like a breakage — while still refusing to claim a chain
      // started, because none did.
      if (status === 200) {
        return `Scenario "${scenario}": already seen, so no second chain was started${why}`;
      }
      return `Scenario "${scenario}" was not accepted: the pipeline answered ${status}${why}`;
    },
    promoteNoEngine:
      'No database configured: the built-in engine is not mounted, so this finding has '
      + 'nowhere to go. Settings → Database.',
    promoteInvalid: (errors) =>
      `This finding could not be turned into an alert: ${errors.join('; ')}.`,
    promoteStarted: (what, status) =>
      `"${what}" entered the triage queue (${status}). It is now an alert like any other: `
      + 'enriched, decided under the guardrails, and audited.',
    promoteRefused: (what, status, detail) => {
      // Same rule as `simulateRefused`: the reason the pipeline WROTE, or the
      // plain statement that it wrote none. Never a placeholder standing in.
      const why = detail ? ` — ${detail}.` : ', with no reason recorded.';
      if (status === 0) {
        return `"${what}" reached no answer in the pipeline: the run broke before `
          + `deciding${detail ? ` — ${detail}.` : '.'}`;
      }
      // A DUPLICATE IS NOT A MALFUNCTION, and here it is the ordinary answer to
      // pressing the button twice on one finding of one scan. It says what
      // happened instead of reading like a breakage, and it still refuses to
      // claim a chain started, because none did.
      if (status === 200) {
        return `"${what}" was already sent from this scan, so no second case was opened${why}`;
      }
      return `"${what}" was not accepted: the pipeline answered ${status}${why}`;
    },
    promoteFailed: (what, error) =>
      `"${what}" could not be sent: the engine failed before the pipeline answered — `
      + `${error}. Nothing entered the queue.`,
    approverRequired: 'Your identifier is required: it is logged with the decision.',
    // NOT forwarded as a silence. Says which two words are the answer, and
    // that the question is still open — the approval was not spent.
    approvalDecisionInvalid:
      'The decision must be "approve" or "reject". Nothing was recorded, and '
      + 'the approval is still waiting for an answer.',
    engineUnavailable:
      'The engine is not started: no database is configured, so there is no run to answer.',
    approvalUnknownToken:
      'That approval is not open any more \u2014 it was already answered, or it '
      + 'timed out. The first answer stands; nothing was lost.',
    approvalFailed: (error) =>
      `The decision could not be recorded: ${error}. Without it the run will time `
      + 'out and the alert will be escalated.',
    approvalSent: 'Decision relayed to the pipeline.',
    unknownRoute: 'Unknown route.',
    // NOT a verdict on the body. It was refused before being read, so naming
    // a missing field here would state a diagnosis nobody made — which is
    // what the three routes that swallowed this refusal used to do.
    bodyTooLarge: (limit) =>
      `Request body over ${limit}. It was refused before being read, so nothing `
      + 'here is a statement about what it contained.',
    // NOT "invalid": the sender is told which half is wrong, because the two
    // have different fixes — a truncated or form-encoded body on one side, a
    // client posting a bare value on the other. V8's own message names an
    // offset in a buffer nobody else can see, so it is not forwarded.
    bodyNotJson:
      'The request body is not valid JSON. Nothing in it was read, so nothing '
      + 'here is a statement about what it contained.',
    bodyNotAnObject:
      'The request body must be a JSON object. It parsed, and a value with no '
      + 'fields is not something any route here can read.',
    replayUnknownCase: (id) =>
      `Case ${id} is outside the execution window: the console does not hold its original payload.`,
    replayNoPayload: (id) =>
      `Case ${id} never went through ingestion: its original payload is unknown, and the console will not replay an alert reconstructed from memory.`,
    replaySent: (id) => `Alert replayed under id ${id}.`,
    replayRefused: (status, detail) => {
      const why = detail ? ` — ${detail}.` : ', with no reason recorded.';
      if (status === 0) {
        return `The replay reached no answer in the pipeline: the run broke before `
          + `deciding${detail ? ` — ${detail}.` : '.'}`;
      }
      // Replaying under the ORIGINAL id is the documented way to test
      // deduplication: answering 200 is that test passing, not a failure.
      if (status === 200) {
        return `Already seen: deduplication kept it, so nothing was replayed${why}`;
      }
      return `The replay was not accepted: the pipeline answered ${status}${why}`;
    },
    replayUnreachable: (error) =>
      `The entry point did not answer: ${error}. Nothing was replayed.`,

    chainNoDatabase:
      'No database configured: there is no audit chain to verify. Settings \u2192 Database.',
    chainUnreadable: (cause) => `${cause}. Nothing was verified.`,
    chainEmpty:
      'No decision has been audited yet, so there is no chain to verify. This is an empty '
      + 'table, not a verified one.',
    chainIntact: (checked) =>
      `Chain intact: ${n(checked)} audit row${checked === 1 ? '' : 's'} recomputed from the `
      + 'first, every link and every row hash matches.',
    chainPartial: (checked, total) =>
      `No mismatch in the ${n(checked)} most recent of ${n(total)} audit rows. The rows below `
      + 'that were NOT walked: this check is bounded so that it always answers, and what it '
      + 'did not read it does not vouch for. Verify the whole table with '
      + "`SELECT * FROM soc_audit_verify_chain() WHERE status <> 'ok';`.",
    chainBroken: (broken, checked, complete) =>
      `${n(broken)} of the ${n(checked)} audit row${checked === 1 ? '' : 's'} walked no longer `
      + `match the sealed chain${complete ? '' : ' (and the older rows were not walked)'}. `
      + 'The table is append-only: these rows cannot be repaired, only accounted for.',
  },

  health: {
    forcedDemo: 'Sample data forced in the settings.',
    noDatabase:
      'No database configured: the engine is not mounted, so the console has no '
      + 'runs to read. Set the coordinates in Settings \u2192 Database. The sample '
      + 'set below is there so the screens are legible \u2014 none of it is yours.',
    auditLostRows: (n) =>
      `${n} case${n === 1 ? '' : 's'} with no committed audit row: `
      + `${n === 1 ? 'that decision is' : 'those decisions are'} not traceable.`,
    noRecentRuns: 'The pipeline answers, but no recent run carries an alert.',
    unreachable: (error) => `Pipeline unreachable: ${error}`,
    casesRebuilt: (count) => `${count} case(s) rebuilt`,
    auditOk: 'No database error seen in recent runs',
    auditUnknownInDemo: 'Unknown on sample data',
    findingNoAudit:
      'At least one case was handled with no audit row: a decision made without a trace, to be replayed.',
    findingModelUnavailable:
      'The model was unreachable on at least one case: a fallback verdict was issued, with no real analysis.',
    findingReplay:
      'Replay required — traces were lost. The Tracking tab lists them and replays them without opening the database.',
    findingBrokenChains: (n) =>
      `${n} broken chain(s): a step finished as "success" without handing over. See the Tracking tab.`,
    findingStalledChains: (n) =>
      `${n} chain(s) with no news for over five minutes, and not waiting for an approval. See the Tracking tab.`,
    findingOrphanRuns: (n) =>
      `${n} run(s) attached to no alert: they appear in no case at all. See the Tracking tab.`,
    // IT NAMES THE FIRST THING TO TRY, because the overwhelmingly likely cause
    // is an install that upgraded: `sql/` runs on a database's first start
    // only, so the table is simply not there yet.
    findingTriageUnreadable: (cause) =>
      `The case triage table could not be read, so no case can say whether somebody is `
      + `already working on it — ${cause}. If this install predates the triage table, `
      + `apply sql/40-case-triage.sql to the database.`,
  },
};

const CATALOGUE: Record<Locale, ServerMessages> = { en: EN };

export function messages(locale: Locale): ServerMessages {
  return CATALOGUE[locale] ?? EN;
}
