/**
 * @module src/compute/generators/country-projection/index
 * Generator entry point for `country-projection` (`REQ-GEN-022`, stage 2).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `country-projection` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init country-projection");
    },
    run() {
      if (!ctx) throw new Error("country-projection not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
