/**
 * Index repo-wide — la couche que la spec de la Phase 2 suppose acquise mais
 * qui n'existait pas.
 *
 * La Phase 1 indexait un fichier à la fois, et uniquement les classes décorées
 * `@Controller`. La `symbol_table` qu'elle produit liste des SITES D'APPEL
 * (« quelqu'un appelle OrderService::findById »), jamais des DÉFINITIONS.
 * Pour résoudre `findById`, il faut d'abord avoir lu `order.service.ts`.
 *
 * Ce module parcourt un dossier, indexe tous les `.ts`, et construit les deux
 * tables dont le resolver a besoin :
 *   - `classes`   : nom de classe -> définitions (plusieurs = collision réelle)
 *   - `endpoints` : (méthode HTTP, route) -> endpoint + contrôleur porteur
 */

import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import {
  indexFile,
  PARSE_LIMIT_CHARS,
  SourceTooLargeError,
  type ClassDefinition,
  type ControllerIndex,
  type Endpoint,
} from '../indexer/indexer.ts';

/** Dossiers qu'on ne parcourt jamais : ni du code applicatif, ni du code à scanner. */
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next']);

/** Fichiers de test : hors surface d'attaque, et ils polluent la résolution de noms. */
const TEST_FILE_PATTERN = /\.(test|spec)\.tsx?$/;

export interface IndexedEndpoint {
  endpoint: Endpoint;
  controller: ControllerIndex;
}

/**
 * A source file that was listed and could not be read.
 *
 * It travels in a field of its own rather than inside `warnings`, because the
 * two are not the same kind of fact. A warning is a NOTE about what was
 * indexed — an ambiguous class name, a partial parse — and a reader may
 * reasonably show the first few of them. A skipped file is a HOLE in the
 * index: its classes are missing, its routes are never listed, never resolved
 * and never analysed, and no cap on a list of notes may drop it.
 */
export interface SkippedFile {
  /** Path relative to the index root, with `/` separators. */
  file: string;
  /** Length in UTF-16 code units when the size is what refused it, `null` otherwise. */
  chars: number | null;
  /** The parser's limit, carried so a reader needs no constant of its own. */
  limit: number;
  /** The raw message the read failed with. Kept whole; never the sentence shown. */
  reason: string;
}

export interface RepoIndex {
  root: string;
  /** Every source file LISTED under the root — including the ones not read. */
  files: string[];
  /** Nom de classe -> définitions. Longueur > 1 = ambiguïté réelle à signaler. */
  classes: Map<string, ClassDefinition[]>;
  endpoints: IndexedEndpoint[];
  warnings: string[];
  /** The files in `files` that contributed nothing. `files.length - skipped.length` were read. */
  skipped: SkippedFile[];
}

/**
 * The sentence an operator reads about one skipped file.
 *
 * Two branches, and the subtraction is asserted in both directions: a file the
 * SIZE refused names the size and the limit, and a file refused for any other
 * reason keeps its own reason. Borrowing the size sentence for a read that
 * failed on something else would be a sentence reachable from a state it does
 * not describe — the defect this whole change exists to remove, rebuilt inside
 * its repair.
 */
export function describeSkippedFile(skipped: SkippedFile): string {
  if (skipped.chars !== null) {
    return (
      `${skipped.file} was not read: it is ${skipped.chars.toLocaleString('en-US')} characters ` +
      `long and the code reader stops at ${skipped.limit.toLocaleString('en-US')} characters per ` +
      `file. Anything it contains is not in this report.`
    );
  }
  return (
    `${skipped.file} was not read (${skipped.reason}). Anything it contains is not in ` +
    `this report.`
  );
}

/** How many of the listed files were actually read. */
export function filesIndexed(index: RepoIndex): number {
  return index.files.length - index.skipped.length;
}

/** Liste récursivement les `.ts` indexables sous `root`. */
export function listSourceFiles(root: string): string[] {
  const found: string[] = [];

  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory)) {
      const fullPath = join(directory, entry);
      if (statSync(fullPath).isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry)) walk(fullPath);
        continue;
      }
      if (!/\.tsx?$/.test(entry) || entry.endsWith('.d.ts')) continue;
      if (TEST_FILE_PATTERN.test(entry)) continue;
      found.push(fullPath);
    }
  };

  walk(root);
  return found.sort();
}

/**
 * Clé canonique d'un endpoint.
 *
 * CORRECTION DE LA SPEC : `get_context(route)` prend la route seule, mais une
 * route N'EST PAS unique — `GET /orders/:id` et `DELETE /orders/:id` sont deux
 * endpoints différents avec des surfaces de risque différentes. Chercher par
 * route seule renverrait silencieusement le premier trouvé, et le node de
 * détection auditerait le mauvais handler.
 */
export function endpointKey(httpMethod: string, route: string): string {
  return `${httpMethod.toUpperCase()} ${route}`;
}

/** Construit l'index complet d'un dossier. */
export function buildRepoIndex(root: string): RepoIndex {
  const files = listSourceFiles(root);
  const classes = new Map<string, ClassDefinition[]>();
  const endpoints: IndexedEndpoint[] = [];
  const warnings: string[] = [];
  const skipped: SkippedFile[] = [];

  for (const file of files) {
    const relativePath = relative(root, file).split(sep).join('/');
    let fileIndex;
    try {
      fileIndex = indexFile(file);
    } catch (error) {
      // A file that threw contributed no class and no route. That is a hole in
      // the index, not a note about it: it is recorded as one, with the length
      // that refused it when the length is what did.
      skipped.push({
        file: relativePath,
        chars: error instanceof SourceTooLargeError ? error.chars : null,
        limit: PARSE_LIMIT_CHARS,
        reason: (error as Error).message,
      });
      continue;
    }

    for (const definition of fileIndex.classes) {
      const withRelativePath: ClassDefinition = { ...definition, file: relativePath };
      const existing = classes.get(definition.name);
      if (existing) existing.push(withRelativePath);
      else classes.set(definition.name, [withRelativePath]);
    }

    for (const controller of fileIndex.controllers) {
      for (const endpoint of controller.endpoints) {
        endpoints.push({
          endpoint: { ...endpoint, source: { ...endpoint.source, file: relativePath } },
          controller,
        });
      }
    }
  }

  // Deux classes de même nom : le resolver ne pourra pas trancher tout seul.
  // On le dit ici plutôt que de laisser le resolver deviner.
  for (const [name, definitions] of classes) {
    if (definitions.length > 1) {
      warnings.push(
        `Classe "${name}" définie ${definitions.length} fois (${definitions
          .map((d) => d.file)
          .join(', ')}) : les appels vers cette classe seront marqués resolution_status="ambiguous".`
      );
    }
  }

  return { root, files, classes, endpoints, warnings, skipped };
}

/**
 * Retrouve un endpoint. `httpMethod` optionnel : s'il est omis et que
 * plusieurs verbes partagent la route, on renvoie la liste des collisions
 * plutôt que d'en choisir un au hasard.
 */
export function findEndpoint(
  index: RepoIndex,
  route: string,
  httpMethod?: string
): { match: IndexedEndpoint | null; collisions: IndexedEndpoint[] } {
  const onRoute = index.endpoints.filter((e) => e.endpoint.route === route);

  if (!httpMethod) {
    return onRoute.length === 1
      ? { match: onRoute[0]!, collisions: [] }
      : { match: null, collisions: onRoute };
  }

  const wanted = endpointKey(httpMethod, route);
  const exact = onRoute.filter((e) => endpointKey(e.endpoint.http_method, e.endpoint.route) === wanted);
  return exact.length === 1 ? { match: exact[0]!, collisions: [] } : { match: null, collisions: onRoute };
}
