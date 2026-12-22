/**
 * @module src/compute/generators/curve-base-controls/index
 * Generator entry point for `curve-base-controls` (`REQ-GEN-018`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `curve-base-controls` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init curve-base-controls");
    },
    run() {
      if (!ctx) throw new Error("curve-base-controls not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
