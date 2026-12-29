/**
 * B-37 — the six `SECRET_PATHS`, and what reaches a reader that is not this
 * server.
 *
 * ============================================================================
 * THE READER IS A LOGGED-IN OPERATOR, WHICH IS THE POINT
 *
 * `config.ts`'s rule 1 does not say a secret is kept from an attacker; it says
 * "the browser can WRITE an API key, it can never READ it back — not even the
 * legitimate user. That is what makes a tab left open, or a browser cache,
 * harmless." So the lock is ON in these tests and the session is real: every
 * claim below is about what the console hands to somebody who has every right
 * to be there.
 *
 * ============================================================================
 * THIS FILE GUARDS A WHITELIST, AND A WHITELIST FAILS DIFFERENTLY
 *
 * `publicView()` is built field by field and pairs each secret with a
 * "set / not set" boolean. That shape is right, and it is why writing the
 * threat model found a MISSING GUARD here rather than a defect: a secret
 * cannot leak by somebody forgetting to delete it from a copy. It can only
 * leak by somebody ADDING it.
 *
 * So no claim in this file is red against the tree it was written on, and
 * saying otherwise would be the first trap family applied to a test file.
 * What is red is every mutation that adds the field: a seventh secret with no
 * companion boolean, a secret path misspelt, a new field inside one of the
 * three sections that travel WHOLE, a mask removed. The mutation table is in
 * the night's own file.
 *
 * ============================================================================
 * THE TWO DIRECTIONS, AND WHY BOTH ARE NEEDED
 *
 * FORWARD — a distinctive value is planted at every path `SECRET_PATHS`
 * names, read out of the catalogue rather than spelt here, and no response
 * carries it. Driven through the REAL handler, because what matters is what
 * leaves over the socket and not what a function returns: `GET /api/settings`,
 * `PUT /api/settings` and the assistant's `get_setup_state`, which is the
 * second reader of `publicView()` and the one that hands the result to a
 * model. Its control is the same search over the STORED configuration, where
 * all six must be found — a search that cannot see a secret where one is
 * proves nothing where one is not.
 *
 * BACKWARD — the forward direction cannot see a secret nobody put in the
 * catalogue, and three sections of the view travel whole (`ingestion`,
 * `console`, `inventory`; `database` is spread and then has one key removed,
 * which is a blacklist inside the whitelist). So every LEAF the browser
 * receives is subtracted against a declared list, in both directions and over
 * a floor. The chain that makes "a seventh secret cannot be added without a
 * claim" structurally true is: `AppConfig` has no optional field, so
 * `COMPLETE` below fails `tsc --noEmit` until a new field is filled in; a
 * filled-in field reaches the wire if its section travels whole; and a leaf on
 * the wire that nobody declared fails here.
 *
 * ============================================================================
 * THE SECOND READER OF THE SAME CATALOGUE
 *
 * `saveConfig` reads `SECRET_PATHS` too, for rule 2 — an empty field keeps the
 * stored secret, `null` erases it. It is claimed here because it is the same
 * table, and because it is what a misspelt path breaks SILENTLY: the loop
 * writes a key the section does not have, the stored secret is never carried
 * forward, and saving Settings without retyping a token erases it. The typed
 * `as [keyof AppConfig, string]` cast in that loop means `tsc` cannot see it.
 * ============================================================================
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRATCH = mkdtempSync(join(tmpdir(), 'menater-public-view-'));
process.env.MENATER_CONFIG = join(SCRATCH, 'config.json');
process.env.MENATER_CREDENTIALS = join(SCRATCH, 'credentials.json');

/**
 * THE DATABASE VARIABLES ARE SET SO THE VIEW IS AT ITS WIDEST.
 *
 * `meta.from_env.database` is `{ field: VARIABLE }` for the fields a variable
 * is naming RIGHT NOW, so with none set it is an empty object and contributes
 * no leaf at all — six paths the backward sweep would never examine. The
 * password variable carries the planted sentinel rather than a value of its
 * own, because `applyEnvOverrides` wins over the file: a different value here
 * would quietly replace the secret this file is about.
 *
 * `MENATER_DB_NAME` is left exactly as `vitest.config.ts` sets it
 * (`server/suite-isolation.test.ts` owns that lock, and it is the one that
 * keeps a run off a developer's journal). Nothing here dials a database.
 */
const SECRET_PREFIX = 'MENATER-PLANTED-SECRET';
const plantedFor = (path: string) => `${SECRET_PREFIX}-${path.replace(/\./g, '-')}`;

process.env.MENATER_DB_HOST = 'db.example.invalid';
process.env.MENATER_DB_PORT = '5432';
process.env.MENATER_DB_USER = 'menater';
process.env.MENATER_DB_PASSWORD = plantedFor('database.password');
process.env.MENATER_DB_SSL = 'true';

// Imported AFTER the paths above: every one of them is resolved at module load.
const { handleRequest } = await import('./app.ts');
const {
  SECRET_PATHS, DB_ENV, connectionString, getConfig, hashPassword, publicView, saveConfig,
} = await import('./config.ts');
const { TOOL_BY_NAME } = await import('./assistant/tools.ts');
type AppConfig = Awaited<ReturnType<typeof getConfig>>;

afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

/**
 * A configuration with EVERY field of `AppConfig` filled in.
 *
 * Typed, and that is the instrument rather than documentation: no field of
 * `AppConfig`, `IngestionPolicy`, `PullSource` or `InventoryEntry` is
 * optional, so adding one to any of them fails `tsc --noEmit` here until
 * somebody writes a value — and a value is what the backward sweep then sees
 * on the wire. The arrays hold one entry each for the same reason the database
 * variables are set above: an empty array contributes no leaf.
 *
 * The secret fields hold a placeholder, not a sentinel. `plant()` overwrites
 * them from `SECRET_PATHS`, so the six sentinels are the catalogue's and not
 * this literal's.
 */
const COMPLETE: AppConfig = {
  variables: {
    'pipeline.shadowMode': true,
    'approval.timeoutMinutes': 30,
  },
  webhook: { mode: 'on', secret: 'placeholder' },
  ingestion: {
    delivery: 'hybrid',
    fastLane: ['critical', 'high'],
    pull: {
      enabled: true,
      intervalSeconds: 60,
      batchSize: 100,
      overlapSeconds: 30,
      sources: [{
        source: 'wazuh',
        enabled: true,
        url: 'https://siem.example.invalid/alerts',
        cursorParam: 'since',
        authHeader: 'Authorization',
        // A pull source names the CREDENTIAL that fills its header, never the
        // value. That is the premise `publicView`'s own comment states about
        // this section travelling whole, so the sweep declares it by name.
        authCredential: 'wazuh_api',
        itemsPath: 'data',
      }],
    },
  },
  tunnel: { token: 'placeholder', hostname: 'soc.example.invalid' },
  console: { refreshSeconds: 20, executionWindow: 120, forceDemo: false },
  // The lock is ON, and the hash is a real scrypt derivation of `PASSWORD`, so
  // the login below is the real one. `plant()` then overwrites both fields.
  auth: { enabled: true, salt: '', hash: '' },
  database: {
    preset: 'custom',
    host: 'db.example.invalid',
    port: 5432,
    database: 'menater',
    user: 'menater',
    password: 'placeholder',
    ssl: true,
  },
  assistant: {
    enabled: true,
    provider: 'openrouter',
    model: 'some-model',
    maxSteps: 6,
    mcpEnabled: true,
    mcpToken: 'placeholder',
  },
  inventory: {
    entries: [{
      service: 'Billing API',
      identifiers: ['billing-01.corp'],
      repository: '/srv/src/billing',
    }],
  },
};

/**
 * Installs `COMPLETE` and then writes one sentinel per catalogue entry.
 *
 * Returns what it planted so a claim can name the path that leaked rather
 * than reporting that "a string was found".
 */
function install(): void {
  const complete = structuredClone(COMPLETE);
  Object.assign(complete.auth, hashPassword(PASSWORD));
  saveConfig(complete);
}

function plant(): Map<string, string> {
  install();
  const planted = new Map<string, string>();
  for (const path of SECRET_PATHS) {
    const [section, key] = path.split('.') as [keyof AppConfig, string];
    const value = plantedFor(path);
    (getConfig()[section] as Record<string, unknown>)[key] = value;
    planted.set(path, value);
  }
  return planted;
}

/** Which paths of a planted configuration a body hands back out. */
const leaked = (body: string, planted: Map<string, string>): string[] =>
  [...planted].filter(([, value]) => body.includes(value)).map(([path]) => path);

interface Captured { status: number; body: string; headers: Record<string, string> }

/** Drives the real handler, exactly as a socket delivers the request. */
async function call(
  method: string, url: string, payload?: unknown, headers: Record<string, string> = {},
): Promise<Captured> {
  const raw = payload === undefined ? null : JSON.stringify(payload);
  const captured: Captured = { status: 0, body: '', headers: {} };
  const req: any = {
    method, url, headers, socket: { remoteAddress: '127.0.0.1' },
    async *[Symbol.asyncIterator]() {
      if (raw !== null) yield Buffer.from(raw, 'utf8');
    },
  };
  const res: any = {
    req,
    headersSent: false,
    writeHead(status: number, sent: Record<string, string> = {}) {
      captured.status = status;
      captured.headers = sent;
      res.headersSent = true;
    },
    end(chunk?: Buffer | string) {
      if (chunk) captured.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    },
    setHeader() {},
  };
  await handleRequest(req, res);
  return captured;
}

/** The console password this suite's stored hash is a scrypt derivation of. */
const PASSWORD = 'the-console-password-for-this-suite';

/**
 * The cookie of an operator who really logged in.
 *
 * Minted ONCE and before any sentinel is planted, because `plant()` overwrites
 * `auth.salt` and `auth.hash` — the two inputs `verifyPassword` needs — with
 * strings no password derives to. The session lives in `auth.ts`'s own map and
 * is keyed by its token, so it outlives the configuration the login read.
 */
let COOKIE = '';
const asOperator = () => ({ cookie: COOKIE });

/** `get_setup_state`, the second reader of `publicView()`, as a model gets it. */
async function setupState(): Promise<string> {
  const tool = TOOL_BY_NAME.get('get_setup_state');
  expect(tool, 'get_setup_state is the second reader of publicView(); it must exist').toBeTruthy();
  const fence = { nonce: 'test-nonce' } as any;
  return JSON.stringify(await tool!.run({}, { locale: 'en', fence } as any));
}

/**
 * Every leaf of an object, by PATH, with array indices collapsed to `[]`.
 *
 * It walks the parsed JSON rather than the returned object on purpose: that is
 * what the browser receives, and it is the only corpus in which
 * `database.password: undefined` is correctly absent.
 */
function leafPaths(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((e) => leafPaths(e, `${path}[]`));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .flatMap(([k, v]) => leafPaths(v, path === '' ? k : `${path}.${k}`));
  }
  return [path];
}

const wireView = () => JSON.parse(JSON.stringify(publicView()));

/**
 * THE SECRETS THE ENVIRONMENT OWNS, and the exemption the two erase claims
 * below need — DERIVED, never spelt.
 *
 * `applyEnvOverrides` makes the six `DB_ENV` variables win over the file at
 * every moment, so with `MENATER_DB_PASSWORD` set, `database.password` cannot
 * be erased or emptied from the interface. That is correct and deliberate (a
 * deployment decision must not be masked by a `config.json` written once), and
 * the screen is told about it — see the claim below that names the variable.
 *
 * Read out of `DB_ENV` and `process.env` so a seventh database variable, or a
 * run with none set, moves this list on its own.
 */
const envOwned = (): string[] => SECRET_PATHS.filter((path) => {
  const [section, key] = path.split('.');
  return section === 'database'
    && key in DB_ENV
    && (process.env[DB_ENV[key as keyof typeof DB_ENV]] ?? '') !== '';
});

/** The secrets a human can really clear from the Settings screen. */
const operatorOwned = (): string[] => SECRET_PATHS.filter((p) => !envOwned().includes(p));

/** Erases, through the product's own way of erasing: rule 2's explicit `null`. */
function erase(paths: readonly string[]): void {
  const patch: Record<string, Record<string, null>> = {};
  for (const path of paths) {
    const [section, key] = path.split('.');
    (patch[section] ??= {})[key] = null;
  }
  saveConfig(patch);
}

beforeAll(async () => {
  // INSTALLED, NOT PLANTED: `plant()` would overwrite the salt and the hash
  // with strings no password derives to, and there would be no way in.
  install();
  const login = await call('POST', '/api/auth/login', { password: PASSWORD });
  expect(login.status, 'the suite must be able to log in, or it measures a refusal').toBe(200);
  const setCookie = login.headers['Set-Cookie'];
  expect(setCookie, 'the login must hand back a session cookie').toBeTruthy();
  COOKIE = String(setCookie).split(';')[0]!;
});

beforeEach(() => { plant(); });

/* -------------------------------------------------------------------------
   A — the catalogue itself
   ------------------------------------------------------------------------- */

describe('the secret catalogue', () => {
  /**
   * A FLOOR, because every claim below iterates it. A catalogue cut to one
   * entry would leave the sweeps green over almost nothing, which is the
   * failure 12-27 measured on a document that did not exist.
   */
  it('names at least the six secrets this console holds today', () => {
    expect(SECRET_PATHS.length).toBeGreaterThanOrEqual(6);
    expect([...SECRET_PATHS].sort()).toEqual([
      'assistant.mcpToken', 'auth.hash', 'auth.salt',
      'database.password', 'tunnel.token', 'webhook.secret',
    ]);
  });

  it('spells every entry as one section and one key, with no duplicate', () => {
    for (const path of SECRET_PATHS) {
      expect(path.split('.'), `${path} must be section.key`).toHaveLength(2);
    }
    expect(new Set(SECRET_PATHS).size).toBe(SECRET_PATHS.length);
  });

  /**
   * THE TYPO CLAIM, and the reason it is not the typecheck's.
   *
   * `saveConfig` reads these paths through `as [keyof AppConfig, string]` — a
   * cast — so `assistant.mcpTokn` compiles. It would then write a junk key,
   * leave rule 2 unable to carry the real token forward, and leave the field
   * it was supposed to name protected by nothing at all.
   */
  it('names a string field that already exists on a complete configuration', () => {
    const complete = structuredClone(COMPLETE) as unknown as Record<string, unknown>;
    const missing: string[] = [];
    for (const path of SECRET_PATHS) {
      const [section, key] = path.split('.');
      const held = complete[section] as Record<string, unknown> | undefined;
      if (held === undefined || typeof held !== 'object') { missing.push(`${path} (no section ${section})`); continue; }
      if (!(key in held)) { missing.push(`${path} (section ${section} has no key ${key})`); continue; }
      if (typeof held[key] !== 'string') missing.push(`${path} (not a string)`);
    }
    expect(missing).toEqual([]);
  });
});

/* -------------------------------------------------------------------------
   B — forward: no planted secret leaves the server
   ------------------------------------------------------------------------- */

describe('a planted secret does not come back out', () => {
  /**
   * THE CONTROL FOR EVERY CLAIM IN THIS BLOCK.
   *
   * `leaked()` searching a body is only evidence when it can find what it is
   * looking for. Here it is pointed at the STORED configuration, where all six
   * really are, and must report all six.
   */
  it('is found in the stored configuration, which is what makes the searches below mean something', () => {
    const planted = plant();
    expect(planted.size).toBe(SECRET_PATHS.length);
    expect(leaked(JSON.stringify(getConfig()), planted).sort())
      .toEqual([...SECRET_PATHS].sort());
  });

  it('does not reach GET /api/settings', async () => {
    const planted = plant();
    const r = await call('GET', '/api/settings', undefined, asOperator());

    expect(r.status).toBe(200);
    expect(leaked(r.body, planted)).toEqual([]);
  });

  /**
   * The write route answers with the view too, so it is a second egress point
   * and not the same one. A save that echoed what it stored would be the leak
   * in its most natural form.
   */
  it('does not reach the answer PUT /api/settings gives', async () => {
    const planted = plant();
    const r = await call(
      'PUT', '/api/settings', { console: { refreshSeconds: 45 } }, asOperator());

    expect(r.status).toBe(200);
    expect(leaked(r.body, planted)).toEqual([]);
  });

  /**
   * THE READER THAT MATTERS MOST, because its consumer is a model and the
   * assistant's own header says so: "a model that has never seen a key cannot
   * be talked into repeating one." `tools.ts` reads the same `publicView()`.
   */
  it('does not reach the assistant and the MCP endpoint through get_setup_state', async () => {
    const planted = plant();
    expect(leaked(await setupState(), planted)).toEqual([]);
  });

  it('does not reach publicView() by any field, under any section', () => {
    const planted = plant();
    expect(leaked(JSON.stringify(publicView()), planted)).toEqual([]);
  });

  /**
   * `connectionString` is T-19's third control and it ships in both settings
   * responses. The unmasked form is asserted to CARRY the password, or the
   * claim above it would pass on a console with no password at all.
   */
  it('is masked in the connection string the settings routes hand back', async () => {
    const planted = plant();
    const password = planted.get('database.password')!;

    expect(connectionString(true)).not.toContain(password);
    expect(connectionString(true)).toContain('********');
    expect(connectionString(false)).toContain(encodeURIComponent(password));

    const r = await call('GET', '/api/settings', undefined, asOperator());
    expect(JSON.parse(r.body).connection_string).toBe(connectionString(true));
  });

  /**
   * The one place the whitelist subtracts instead of selecting: `database` is
   * spread whole and `password` is then set to `undefined`. Claimed on the
   * WIRE, where `undefined` means the key is gone, and against the stored
   * configuration, where it must still be there.
   */
  it('leaves no database.password key on the wire at all', () => {
    expect(Object.keys(wireView().database)).not.toContain('password');
    expect(Object.keys(getConfig().database)).toContain('password');
  });
});

/* -------------------------------------------------------------------------
   C — the companion boolean, in both directions
   ------------------------------------------------------------------------- */

/**
 * What the screen is told instead of the value, declared as a TABLE so the
 * subtraction below can run in both directions. A seventh secret added to the
 * catalogue with no row here fails the first claim; a row here naming a path
 * the catalogue has dropped fails it too.
 */
const COMPANION: Record<string, [section: string, field: string]> = {
  'webhook.secret': ['webhook', 'secretSet'],
  'tunnel.token': ['tunnel', 'tokenSet'],
  'auth.hash': ['auth', 'passwordSet'],
  // The salt is not a credential anybody types, so it shares the password's
  // boolean rather than earning one: scrypt needs both, and "a password is
  // set" is the only fact a screen can act on.
  'auth.salt': ['auth', 'passwordSet'],
  'database.password': ['database', 'passwordSet'],
  'assistant.mcpToken': ['assistant', 'mcpTokenSet'],
};

describe('what the screen is told instead of the value', () => {
  it('declares one for every secret, and none for anything else', () => {
    expect(Object.keys(COMPANION).sort()).toEqual([...SECRET_PATHS].sort());
  });

  it('answers true for every secret that is set', () => {
    plant();
    const wrong: string[] = [];
    for (const [path, [section, field]] of Object.entries(COMPANION)) {
      const held = wireView()[section] as Record<string, unknown>;
      if (held?.[field] !== true) wrong.push(`${path} -> ${section}.${field} = ${JSON.stringify(held?.[field])}`);
    }
    expect(wrong).toEqual([]);
  });

  /**
   * And the other state, which is the one an operator acts on: a console that
   * reports a token as set when there is none sends somebody looking for a
   * configuration problem that is really a missing key.
   */
  it('answers false for every secret a human can clear', () => {
    const clearable = operatorOwned();
    // A floor, because the exemption is derived: a run that found every path
    // env-owned would assert over nothing at all.
    expect(clearable.length).toBeGreaterThanOrEqual(5);
    erase(clearable);

    const wrong: string[] = [];
    for (const path of clearable) {
      const [section, field] = COMPANION[path]!;
      const held = wireView()[section] as Record<string, unknown>;
      if (held?.[field] !== false) {
        wrong.push(`${path} -> ${section}.${field} = ${JSON.stringify(held?.[field])}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  /**
   * AND THE ONE A HUMAN CANNOT, which is not a defect but the deliberate
   * precedence: `MENATER_DB_PASSWORD` wins over the file at every moment, so
   * the field stays set however it is cleared from the screen. What makes that
   * honest rather than baffling is `meta.from_env` naming the variable that
   * owns it — the screen then shows the field read-only instead of offering an
   * input the server will refuse.
   */
  it('keeps saying set for a database password the environment owns, and names the variable', () => {
    const owned = envOwned();
    expect(owned).toEqual(['database.password']);

    erase(SECRET_PATHS);

    expect(wireView().database.passwordSet).toBe(true);
    expect(wireView().meta.from_env.database.password).toBe(DB_ENV.password);
    expect(getConfig().database.password).toBe(plantedFor('database.password'));
  });
});

/* -------------------------------------------------------------------------
   D — backward: the wire's leaves are a closed catalogue
   ------------------------------------------------------------------------- */

/**
 * EVERY VALUE THE BROWSER IS ALLOWED TO RECEIVE, by path.
 *
 * This is the half the forward direction cannot do: it reads `SECRET_PATHS`,
 * so it is blind to a secret nobody put there — and `ingestion`, `console` and
 * `inventory` are handed over WHOLE, so a field added inside one of them is on
 * the wire the moment it is written. Measured against the built view: 47
 * leaves, 46 distinct paths (`ingestion.fastLane[]` is the repeat).
 *
 * The six under `meta.from_env.database` are variable NAMES and not values —
 * they are read out of `DB_ENV`, the table `applyEnvOverrides` reads too, so
 * a seventh variable cannot be added without this list learning its name.
 */
const WIRE_PATHS: string[] = [
  'webhook.mode', 'webhook.secretSet',

  'ingestion.delivery', 'ingestion.fastLane[]',
  'ingestion.pull.enabled', 'ingestion.pull.intervalSeconds',
  'ingestion.pull.batchSize', 'ingestion.pull.overlapSeconds',
  'ingestion.pull.sources[].source', 'ingestion.pull.sources[].enabled',
  'ingestion.pull.sources[].url', 'ingestion.pull.sources[].cursorParam',
  'ingestion.pull.sources[].authHeader',
  // The NAME of the managed credential, never its value.
  'ingestion.pull.sources[].authCredential',
  'ingestion.pull.sources[].itemsPath',

  'tunnel.hostname', 'tunnel.tokenSet',

  'console.refreshSeconds', 'console.executionWindow', 'console.forceDemo',

  'inventory.entries[].service', 'inventory.entries[].identifiers[]',
  'inventory.entries[].repository',

  'auth.enabled', 'auth.passwordSet',

  'database.preset', 'database.host', 'database.port', 'database.database',
  'database.user', 'database.ssl', 'database.passwordSet',

  'assistant.enabled', 'assistant.provider', 'assistant.model',
  'assistant.maxSteps', 'assistant.mcpEnabled', 'assistant.mcpTokenSet',

  'meta.config_path', 'meta.config_exists',
  ...Object.keys(DB_ENV).map((f) => `meta.from_env.database.${f}`),
];

/**
 * The nine sections of the view. `variables` is deliberately not one of them:
 * the pipeline variables have their own route (`/api/workflows/variables`),
 * and the engine reads them from `config.variables` on every execution.
 */
const WIRE_SECTIONS = [
  'webhook', 'ingestion', 'tunnel', 'console', 'inventory',
  'auth', 'database', 'assistant', 'meta',
];

describe('the values the browser receives', () => {
  it('are a closed list, with nothing on the wire that is not declared', () => {
    const leaves = leafPaths(wireView());

    // The floor: a view built from a stunted configuration walks fewer leaves,
    // and a sweep that examined almost nothing must not pass.
    expect(leaves.length).toBeGreaterThanOrEqual(47);
    expect(new Set(leaves).size).toBeGreaterThanOrEqual(46);

    const undeclared = [...new Set(leaves)].filter((p) => !WIRE_PATHS.includes(p));
    expect(undeclared).toEqual([]);
  });

  /**
   * THE OTHER DIRECTION, so the list cannot rot. A path removed from the view
   * and left declared here would widen the sweep's exemptions silently, which
   * is how an "every X except …" guard stops being one.
   */
  it('really hold every path this list declares', () => {
    const leaves = new Set(leafPaths(wireView()));
    expect(WIRE_PATHS.filter((p) => !leaves.has(p))).toEqual([]);
    expect(new Set(WIRE_PATHS).size).toBe(WIRE_PATHS.length);
  });

  it('come in the sections this list declares, and in no others', () => {
    expect(Object.keys(publicView()).sort()).toEqual([...WIRE_SECTIONS].sort());
    expect(WIRE_SECTIONS).not.toContain('variables');
    expect(Object.keys(publicView())).not.toContain('variables');
  });

  /**
   * `meta.from_env` says WHICH VARIABLE owns a field, so that a filled-in
   * field can be shown read-only with its variable named. Every value it
   * carries must therefore be one of `DB_ENV`'s names — a value slipping in
   * here would be the database password, under a key called `password`.
   */
  it('name a variable under meta.from_env, never a value', () => {
    const named = wireView().meta.from_env.database as Record<string, string>;
    expect(Object.keys(named).sort()).toEqual(Object.keys(DB_ENV).sort());
    expect(Object.values(named).sort()).toEqual(Object.values(DB_ENV).sort());
  });
});

/* -------------------------------------------------------------------------
   E — the catalogue's second reader: rule 2
   ------------------------------------------------------------------------- */

describe('rule 2 — an empty secret field clears nothing', () => {
  /**
   * The form hands back an empty string for every secret nobody retyped,
   * because rule 1 means nobody CAN retype what they cannot read. Reading that
   * as "erase" loses the configuration on every save — and a misspelt path in
   * `SECRET_PATHS` is exactly how that would start happening to one field
   * while the other five stayed safe.
   */
  it('keeps every stored secret when the patch carries an empty string', () => {
    const planted = plant();
    const patch: Record<string, Record<string, string>> = {};
    for (const path of SECRET_PATHS) {
      const [section, key] = path.split('.');
      (patch[section] ??= {})[key] = '';
    }
    saveConfig(patch);

    const lost: string[] = [];
    for (const [path, value] of planted) {
      const [section, key] = path.split('.') as [keyof AppConfig, string];
      if ((getConfig()[section] as Record<string, unknown>)[key] !== value) lost.push(path);
    }
    expect(lost).toEqual([]);
    // Non-vacuity: an empty patch reaching a path the loop never visited would
    // leave the value in place for the wrong reason.
    expect(Object.keys(patch).length).toBeGreaterThanOrEqual(4);
  });

  it('erases a stored secret when the patch carries null, for every path a human owns', () => {
    plant();
    const clearable = operatorOwned();
    expect(clearable.length).toBeGreaterThanOrEqual(5);
    erase(clearable);

    const kept: string[] = [];
    for (const path of clearable) {
      const [section, key] = path.split('.') as [keyof AppConfig, string];
      if ((getConfig()[section] as Record<string, unknown>)[key] !== '') kept.push(path);
    }
    expect(kept).toEqual([]);
  });
});
