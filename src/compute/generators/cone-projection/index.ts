/**
 * @module src/compute/generators/cone-projection/index
 * Generator entry point for `cone-projection` (`REQ-GEN-017` stage 2).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-projection` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init cone-projection");
    },
    run() {
      if (!ctx) throw new Error("cone-projection not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
