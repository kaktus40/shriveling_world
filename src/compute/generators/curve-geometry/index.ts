/**
 * @module src/compute/generators/curve-geometry/index
 * Generator entry point for `curve-geometry` (`REQ-GEN-021` stage 1).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `curve-geometry` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init curve-geometry");
    },
    run() {
      if (!ctx) throw new Error("curve-geometry not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
