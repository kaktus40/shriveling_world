/**
 * @module src/compute/generators/knn-topology-regroup/index
 * Generator entry point for `knn-topology-regroup` (`REQ-GEN-009`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `knn-topology-regroup` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init knn-topology-regroup");
    },
    run() {
      if (!ctx) throw new Error("knn-topology-regroup not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
