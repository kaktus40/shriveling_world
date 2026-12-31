/**
 * @module src/compute/generators/time-space-anamorphosis-azimuthal/index
 * Generator entry point for `time-space-anamorphosis-azimuthal` (`REQ-GEN-029`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `time-space-anamorphosis-azimuthal` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init time-space-anamorphosis-azimuthal");
    },
    run() {
      if (!ctx) {
        throw new Error("time-space-anamorphosis-azimuthal not initialized");
      }
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
