/**
 * @module src/compute/generators/cone-topology/index
 * Generator entry point for `cone-topology` (`REQ-GEN-013`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-topology` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init cone-topology");
    },
    run() {
      if (!ctx) throw new Error("cone-topology not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
