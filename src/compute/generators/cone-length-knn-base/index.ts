/**
 * @module src/compute/generators/cone-length-knn-base/index
 * Generator entry point for `cone-length-knn-base` (`REQ-GEN-002`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";
import { computeConeLengthAndKnnBase } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-length-knn-base` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init cone-length-knn-base");
    },
    run() {
      if (!ctx) {
        throw new Error("cone-length-knn-base not initialized");
      }
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      if (!cityNedToEcef) {
        return 0;
      }
      const earthRadiusMeters =
        ctx.getParameter?.<number>("earthRadius") ?? EARTH_RADIUS_METERS;
      const result = computeConeLengthAndKnnBase(cityNedToEcef, {
        earthRadiusMeters,
      });
      ctx.setOutput?.("coneLengthMeters", result.coneLengthMeters);
      ctx.setOutput?.("knnBasePool", result);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
