/**
 * @module src/compute/generators/cone-flat-junction/index
 * Uniform generator entry point (`init`/`run`/`dispose`) for `cone-flat-junction`
 * (`REQ-GEN-030`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export * from "./generator.js";

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-flat-junction` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init cone-flat-junction");
    },
    run() {
      if (!ctx) {
        throw new Error("cone-flat-junction not initialized");
      }
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
