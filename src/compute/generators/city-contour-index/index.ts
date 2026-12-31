/**
 * @module src/compute/generators/city-contour-index/index
 * Generator entry point for `city-contour-index` (`REQ-GEN-007`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import {
  type ContourNVectorsResult,
  computeCityContourIndexes,
} from "../../../geometry/spherical.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `city-contour-index` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init city-contour-index");
    },
    run() {
      if (!ctx) {
        throw new Error("city-contour-index not initialized");
      }
      const cityLonLatRadians =
        ctx.getInputPayload?.<Float32Array>("cityLonLatRadians");
      const contourNVectors =
        ctx.getInputPayload?.<ContourNVectorsResult>("contourNVectors");
      if (!cityLonLatRadians || !contourNVectors) {
        return 0;
      }
      const cityContourIndex = computeCityContourIndexes(
        cityLonLatRadians,
        contourNVectors,
      );
      ctx.setOutput?.("cityContourIndex", cityContourIndex);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
