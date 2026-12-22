/**
 * @module src/compute/generators/cone-intersections-exhaustive/index
 * Generator entry point for `cone-intersections-exhaustive` (`REQ-GEN-015`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-intersections-exhaustive` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init cone-intersections-exhaustive");
    },
    run() {
      if (!ctx) {
        throw new Error("cone-intersections-exhaustive not initialized");
      }
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
