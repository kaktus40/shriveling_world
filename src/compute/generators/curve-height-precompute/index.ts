/**
 * @module src/compute/generators/curve-height-precompute/index
 * Generator entry point for `curve-height-precompute` (`REQ-GEN-019`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `curve-height-precompute` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init curve-height-precompute");
    },
    run() {
      if (!ctx) throw new Error("curve-height-precompute not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
