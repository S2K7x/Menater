/**
 * Serveur MCP VulnPipe — expose l'index de code aux nodes de détection.
 *
 * ============================================================================
 * SDK API ACTUALLY OBSERVED (probe: `node scripts/probe-mcp.mjs`)
 *   @modelcontextprotocol/sdk : 1.32.1
 *   zod                       : 4.6.7
 *
 *   - `server.tool(...)` is DEPRECATED → use
 *     `registerTool(name, { title, description, inputSchema }, cb)`.
 *   - `inputSchema` takes a **ZodRawShape** (an object of zod fields), which is
 *     what this file passes. A built `z.object({...})` is ALSO accepted as of
 *     1.32.1 and is honoured identically — measured: same published JSON
 *     schema, same refusal of a bad argument, same object handed to the
 *     handler. It used to be refused, which is why this line read « NOT a
 *     `z.object({...})` » until the 10-11 refresh. Either form works; the raw
 *     shape is kept because it is what the four tools are written in.
 *   - `client.callTool()` returns `{ content, structuredContent }`.
 *     `isError` is `undefined` on success — test `=== true`, never the
 *     truthiness of a boolean assumed to be present.
 *   - An argument-validation failure does NOT throw on the client side: it
 *     comes back as `{ isError: true, content: [{ text: "MCP error -32602: …" }] }`
 *     and the handler is never called (measured: 0 calls, for a missing
 *     required field and for a wrong type alike).
 *
 * BOTH versions above are pinned by `src/lockfile.test.ts`, which compares
 * them to the lockfile's resolutions: a dependency refresh that leaves this
 * banner behind fails there, rather than leaving four undated claims behind.
 * The zod line was NOT pinned until the 10-25 refresh moved it two minors to
 * close GHSA-mrhx-c7xc-m3w5 — and the fourth claim below is zod's refusal
 * travelling through the SDK, so it is dated by that number as much as by the
 * SDK's. Re-probed on the pair above, all four hold: the two inputSchema forms
 * publish a byte-identical JSON schema, hand the handler the same object, and
 * refuse a missing argument the same way. Note
 * what the probe could NOT tell you before that refresh — its version line
 * read `@modelcontextprotocol/sdk/package.json` through the package specifier,
 * which the SDK's exports map resolves to a nested `{"type":"module"}` marker,
 * so it printed `undefined` for every version it was ever run against.
 * ============================================================================
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import {
  buildRepoIndex,
  describeSkippedFile,
  filesIndexed,
  type RepoIndex,
} from './repo-index.ts';
import {
  ContextResolutionError,
  DEFAULT_BYTE_BUDGET,
  DEFAULT_DEPTH,
  MAX_DEPTH,
  resolveContext,
} from './resolver.ts';

export const SERVER_NAME = 'vulnpipe-indexer';
export const SERVER_VERSION = '0.2.0';

/**
 * The text block is COMPACT, and here nobody reads it at all.
 *
 * It exists for conformance: the protocol asks a tool returning structured
 * content to also return the serialised form in a text block. This server's
 * only client is `nodes/shared/mcp-client.ts`, which reads `structuredContent`
 * and nothing else — so the indentation was serialised, pushed over stdio and
 * thrown away. Measured on the fixture repository: 10,684 bytes against 7,940,
 * **−25.7%**, and −29.6% on one context bundle at the 24 kB budget. Same rule
 * as the console half of the product, which already held it in
 * `assistant/chat.ts` and did not in `assistant/mcp.ts`.
 */
function errorResult(message: string, plainLanguageSummary: string) {
  const payload = { error: message, plain_language_summary: plainLanguageSummary };
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
    structuredContent: payload,
    isError: true,
  };
}

function okResult(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
    structuredContent: payload as Record<string, unknown>,
  };
}

/**
 * Construit le serveur MCP autour d'un index déjà chargé.
 * L'index est injecté pour que les tests puissent le fabriquer en mémoire.
 */
export function createServer(index: RepoIndex): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  server.registerTool(
    'get_context',
    {
      title: 'Contexte de sécurité d’une route',
      description:
        "Renvoie le code réellement exécuté par une route HTTP : le handler, le corps des guards d'autorisation, et le corps des méthodes de service appelées, résolus à travers les fichiers. C'est l'entrée des nodes de détection.",
      inputSchema: {
        route: z.string().describe('Chemin de la route, ex. "/orders/:id"'),
        http_method: z
          .string()
          .optional()
          .describe(
            'Verbe HTTP (GET, POST...). Obligatoire si plusieurs verbes partagent la même route.'
          ),
        depth: z
          .number()
          .int()
          .min(1)
          .max(MAX_DEPTH)
          .optional()
          .describe(`Profondeur de résolution des appels (défaut ${DEFAULT_DEPTH}, max ${MAX_DEPTH}).`),
        byte_budget: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(
            `Budget de code source renvoyé, en octets (défaut ${DEFAULT_BYTE_BUDGET}). Borne le coût d'analyse en aval.`
          ),
      },
    },
    async ({ route, http_method, depth, byte_budget }) => {
      try {
        return okResult(
          resolveContext(index, {
            route,
            httpMethod: http_method,
            depth,
            byteBudget: byte_budget,
          })
        );
      } catch (error) {
        if (error instanceof ContextResolutionError) {
          return errorResult(error.message, error.plainLanguageSummary);
        }
        return errorResult(
          `Erreur interne : ${(error as Error).message}`,
          "L'analyse de cette route a échoué pour une raison technique. Le code n'a pas été examiné : ne considère pas cette route comme sûre."
        );
      }
    }
  );

  /**
   * AJOUT (hors spec) : sans ce tool, un node de détection n'a aucun moyen de
   * savoir quelles routes existent — il faudrait les lui coder en dur. C'est
   * l'amorce du parcours en Phase 3.
   */
  server.registerTool(
    'list_routes',
    {
      title: 'Lister les routes indexées',
      description:
        "Énumère toutes les routes HTTP trouvées dans le projet, avec leur contrôleur et la présence ou non d'un contrôle d'accès. Sert aux nodes de détection à savoir quoi analyser.",
      inputSchema: {
        unguarded_only: z
          .boolean()
          .optional()
          .describe("Ne renvoyer que les routes sans aucun guard d'autorisation."),
      },
    },
    async ({ unguarded_only }) => {
      const routes = index.endpoints
        .filter((e) => !unguarded_only || e.endpoint.framework_metadata.is_unguarded)
        .map((e) => ({
          route: e.endpoint.route,
          http_method: e.endpoint.http_method.toUpperCase(),
          controller: e.controller.controller,
          handler: e.endpoint.handler,
          file: e.endpoint.source.file,
          guards: e.endpoint.framework_metadata.guards,
          is_unguarded: e.endpoint.framework_metadata.is_unguarded,
        }));

      const unguardedCount = routes.filter((r) => r.is_unguarded).length;
      // `index_warnings` are notes about what WAS indexed. A file that could
      // not be opened is not one of them, and « No HTTP route was found in the
      // indexed code » is true of the index and false of the project whose
      // only controller was too large to read. The gap travels beside the
      // routes, and it is named in the summary a node reads.
      const notRead =
        index.skipped.length === 0
          ? ''
          : ` ${index.skipped.map(describeSkippedFile).join(' ')}`;
      return okResult({
        total: routes.length,
        routes,
        index_warnings: index.warnings,
        skipped_files: index.skipped,
        plain_language_summary:
          (routes.length === 0
            ? 'No HTTP route was found in the indexed code.'
            : `${routes.length} HTTP route(s) found in the project, ${unguardedCount} of them with no declared access control. Those are the ones that deserve attention first.`) +
          notRead,
      });
    }
  );

  return server;
}

/** Construit l'index depuis un dossier, puis le serveur. */
export function createServerFromDirectory(root: string): { server: McpServer; index: RepoIndex } {
  const index = buildRepoIndex(root);
  return { server: createServer(index), index };
}

/** Entrée CLI : `node --experimental-strip-types src/mcp-server/server.ts <dossier>` */
export async function main(): Promise<void> {
  const root = process.argv[2];
  if (!root) {
    console.error('usage: server.ts <dossier-du-repo-a-indexer>');
    process.exit(1);
  }
  const { server, index } = createServerFromDirectory(root);
  // stdout est réservé au protocole MCP : tout log applicatif va sur stderr.
  console.error(
    `[${SERVER_NAME}] ${filesIndexed(index)} file(s) read of ${index.files.length} listed, ` +
      `${index.classes.size} class(es), ${index.endpoints.length} route(s) indexed.`
  );
  for (const skipped of index.skipped) console.error(`[warn] ${describeSkippedFile(skipped)}`);
  for (const warning of index.warnings) console.error(`[warn] ${warning}`);
  await server.connect(new StdioServerTransport());
}

// Exécution directe uniquement (pas lors d'un import depuis les tests).
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
