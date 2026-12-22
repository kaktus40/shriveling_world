/**
 * @module src/compute/generators/contour-nvectors/index
 * Generator entry point for `contour-nvectors` (`REQ-GEN-004`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `contour-nvectors` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init contour-nvectors");
    },
    run() {
      if (!ctx) throw new Error("contour-nvectors not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
