/**
 * @module src/compute/generators/static-city-matrices/index
 * Generator entry point for `static-city-matrices` (`REQ-GEN-007`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `static-city-matrices` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init static-city-matrices");
    },
    run() {
      if (!ctx) throw new Error("static-city-matrices not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
