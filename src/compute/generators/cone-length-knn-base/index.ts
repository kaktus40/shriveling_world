/**
 * @module src/compute/generators/cone-length-knn-base/index
 * Generator entry point for `cone-length-knn-base` (`REQ-GEN-008`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-length-knn-base` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init cone-length-knn-base");
    },
    run() {
      if (!ctx) throw new Error("cone-length-knn-base not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
