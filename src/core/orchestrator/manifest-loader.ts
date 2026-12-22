/**
 * @module src/core/orchestrator/manifest-loader
 * Discovers generator folders, parses and validates `manifest.json` files
 * using Valibot, and loads uniform `index.ts` generator factories.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type CoreError,
  type ExecutionMode,
  type Generator,
  type GeneratorManifest,
  parseGeneratorManifest,
} from "../../contracts/index.js";

/** Loaded generator module exports (`manifest` + `createGenerator` factory). */
export interface LoadedGeneratorModule {
  readonly manifest: GeneratorManifest;
  readonly createGenerator: () => Generator;
}

/** Optional custom module loader used for testing or custom bundlers. */
export type GeneratorModuleLoader = (
  folderPath: string,
) => Promise<LoadedGeneratorModule>;

function toManifestError(message: string, source: string): CoreError {
  return {
    code: "MANIFEST_INVALID",
    message,
    fatal: true,
    phase: "manifest-discovery",
    source,
  };
}

function resolveGeneratorFolders(
  generatorRoot: string,
  mode: ExecutionMode,
  explicitGenerators?: readonly string[],
): string[] {
  if (
    (mode === "test" || mode === "debug") &&
    explicitGenerators &&
    explicitGenerators.length > 0
  ) {
    return explicitGenerators.map((entry) =>
      isAbsolute(entry) ? entry : resolve(generatorRoot, entry),
    );
  }

  if (!existsSync(generatorRoot)) {
    throw toManifestError(
      `Generator root directory does not exist: ${generatorRoot}`,
      generatorRoot,
    );
  }

  return readdirSync(generatorRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => join(generatorRoot, name));
}

async function defaultLoadModule(
  folderPath: string,
): Promise<LoadedGeneratorModule> {
  const entryPath = join(folderPath, "index.ts");
  if (!existsSync(entryPath)) {
    throw toManifestError(
      `Missing generator entry point index.ts in ${folderPath}`,
      entryPath,
    );
  }
  const mod = (await import(
    pathToFileURL(entryPath).href
  )) as Partial<LoadedGeneratorModule>;
  if (typeof mod.createGenerator !== "function") {
    throw toManifestError(
      `Generator entry point ${entryPath} must export createGenerator()`,
      entryPath,
    );
  }
  return mod as LoadedGeneratorModule;
}

/**
 * Discovers generator folders, reads and validates each `manifest.json`,
 * and loads the corresponding `index.ts` module.
 *
 * @param generatorRoot - Root directory containing generator folders.
 * @param mode - Active execution mode.
 * @param explicitGenerators - Optional explicit folder/relative path list for `test`/`debug`.
 * @param loadModule - Optional custom module loader.
 * @returns Loaded generator modules keyed by validated manifest ID.
 */
export async function discoverAndLoadGenerators(
  generatorRoot: string,
  mode: ExecutionMode,
  explicitGenerators?: readonly string[],
  loadModule: GeneratorModuleLoader = defaultLoadModule,
): Promise<LoadedGeneratorModule[]> {
  const folders = resolveGeneratorFolders(
    generatorRoot,
    mode,
    explicitGenerators,
  );
  const loaded: LoadedGeneratorModule[] = [];

  for (const folder of folders) {
    const manifestPath = join(folder, "manifest.json");
    if (!existsSync(manifestPath)) {
      throw toManifestError(
        `Missing manifest.json in generator folder ${folder}`,
        manifestPath,
      );
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(readFileSync(manifestPath, "utf8"));
    } catch (error) {
      throw toManifestError(
        `Invalid JSON in ${manifestPath}: ${(error as Error).message}`,
        manifestPath,
      );
    }

    let manifest: GeneratorManifest;
    try {
      manifest = parseGeneratorManifest(rawJson);
    } catch (error) {
      throw toManifestError(
        `Schema validation failed for ${manifestPath}: ${(error as Error).message}`,
        manifestPath,
      );
    }

    const mod = await loadModule(folder);
    if (mod.manifest && mod.manifest.id !== manifest.id) {
      throw toManifestError(
        `Manifest id mismatch between manifest.json ("${manifest.id}") and index.ts ("${mod.manifest.id}")`,
        folder,
      );
    }
    loaded.push({
      manifest,
      createGenerator: mod.createGenerator,
    });
  }

  return loaded;
}
