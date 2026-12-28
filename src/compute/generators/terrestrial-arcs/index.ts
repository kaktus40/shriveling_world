/**
 * @module src/compute/generators/terrestrial-arcs/index
 * Generator entry point for `terrestrial-arcs` (`REQ-GEN-025`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `terrestrial-arcs` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init terrestrial-arcs");
    },
    run() {
      if (!ctx) throw new Error("terrestrial-arcs not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
