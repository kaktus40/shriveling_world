/**
 * @module src/compute/generators/cone-intersections-o7/index
 * Generator entry point for `cone-intersections-o7` (`REQ-GEN-016`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-intersections-o7` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init cone-intersections-o7");
    },
    run() {
      if (!ctx) {
        throw new Error("cone-intersections-o7 not initialized");
      }
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
