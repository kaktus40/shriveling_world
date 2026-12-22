/**
 * @module src/compute/generators/country-tessellation/index
 * Generator entry point for `country-tessellation` (`REQ-GEN-006`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `country-tessellation` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init country-tessellation");
    },
    run() {
      if (!ctx) throw new Error("country-tessellation not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
