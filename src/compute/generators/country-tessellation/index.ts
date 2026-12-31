/**
 * @module src/compute/generators/country-tessellation/index
 * Generator entry point for `country-tessellation` (`REQ-GEN-006`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import {
  type ContourNVectorsResult,
  tessellateContours,
} from "../../../geometry/spherical.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `country-tessellation` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init country-tessellation");
    },
    run() {
      if (!ctx) {
        throw new Error("country-tessellation not initialized");
      }
      const contourNVectors =
        ctx.getInputPayload?.<ContourNVectorsResult>("contourNVectors");
      if (!contourNVectors) {
        return 0;
      }
      const spacingRadians =
        ctx.getParameter?.<number>("countryInteriorPointSpacing") ??
        (2 * Math.PI) / 180;
      const countryMeshTopology = tessellateContours(contourNVectors, {
        spacingRadians,
      });
      ctx.setOutput?.("countryMeshTopology", countryMeshTopology);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
