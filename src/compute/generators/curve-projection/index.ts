/**
 * @module src/compute/generators/curve-projection/index
 * Generator entry point for `curve-projection` (`REQ-GEN-021` stage 2).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `curve-projection` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init curve-projection");
    },
    run() {
      if (!ctx) throw new Error("curve-projection not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
