/**
 * @module src/compute/generators/border-raycast-tpays/index
 * Generator entry point for `border-raycast-tpays` (`REQ-GEN-012`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `border-raycast-tpays` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init border-raycast-tpays");
    },
    run() {
      if (!ctx) throw new Error("border-raycast-tpays not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
