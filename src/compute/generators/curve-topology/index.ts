/**
 * @module src/compute/generators/curve-topology/index
 * Generator entry point for `curve-topology` (`REQ-GEN-020`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `curve-topology` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init curve-topology");
    },
    run() {
      if (!ctx) throw new Error("curve-topology not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
