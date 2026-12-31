/**
 * @module src/compute/generators/temporal-differential/index
 * Generator entry point for `temporal-differential`.
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import { computeTemporalDifferential } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `temporal-differential` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init temporal-differential");
    },
    run() {
      if (!ctx) throw new Error("temporal-differential not initialized");
      const travelTimeYear1Seconds = ctx.getParameter?.<Float32Array>(
        "travelTimeYear1Seconds",
      );
      const travelTimeYear2Seconds = ctx.getParameter?.<Float32Array>(
        "travelTimeYear2Seconds",
      );
      if (!travelTimeYear1Seconds || !travelTimeYear2Seconds) {
        return 0;
      }
      const result = computeTemporalDifferential({
        travelTimeYear1Seconds,
        travelTimeYear2Seconds,
      });
      ctx.setOutput?.("deltaTSeconds", result.deltaTSeconds);
      ctx.setOutput?.("deltaColorsRgb", result.deltaColorsRgb);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
