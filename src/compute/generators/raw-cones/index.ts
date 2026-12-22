/**
 * @module src/compute/generators/raw-cones/index
 * Generator entry point for `raw-cones` (`REQ-GEN-014`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `raw-cones` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init raw-cones");
    },
    run() {
      if (!ctx) throw new Error("raw-cones not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
