/**
 * @module src/compute/generators/country-extrusion/index
 * Generator entry point for `country-extrusion` (`REQ-GEN-022`, stage 1).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `country-extrusion` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init country-extrusion");
    },
    run() {
      if (!ctx) throw new Error("country-extrusion not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
