/**
 * @module src/compute/generators/cone-seam-stitch/index
 * Generator entry point for `cone-seam-stitch` (`REQ-GEN-026`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-seam-stitch` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init cone-seam-stitch");
    },
    run() {
      if (!ctx) throw new Error("cone-seam-stitch not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
