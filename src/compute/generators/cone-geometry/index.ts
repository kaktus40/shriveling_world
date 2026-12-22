/**
 * @module src/compute/generators/cone-geometry/index
 * Generator entry point for `cone-geometry` (`REQ-GEN-017` stage 1).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-geometry` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init cone-geometry");
    },
    run() {
      if (!ctx) throw new Error("cone-geometry not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
