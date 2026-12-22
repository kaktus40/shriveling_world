/**
 * @module src/compute/generators/edge-transport-atlas/index
 * Generator entry point for `edge-transport-atlas` (`REQ-GEN-011`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates an `edge-transport-atlas` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init edge-transport-atlas");
    },
    run() {
      if (!ctx) throw new Error("edge-transport-atlas not initialized");
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
