/**
 * @module src/compute/generators/query-index-runtime/index
 * Generator entry point for `query-index-runtime` (`REQ-GEN-023`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `query-index-runtime` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init query-index-runtime");
    },
    run() {
      if (!ctx) throw new Error("query-index-runtime not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
