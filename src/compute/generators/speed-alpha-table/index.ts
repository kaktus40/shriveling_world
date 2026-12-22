/**
 * @module src/compute/generators/speed-alpha-table/index
 * Generator entry point for `speed-alpha-table` (`REQ-GEN-010`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `speed-alpha-table` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init speed-alpha-table");
    },
    run() {
      if (!ctx) throw new Error("speed-alpha-table not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
