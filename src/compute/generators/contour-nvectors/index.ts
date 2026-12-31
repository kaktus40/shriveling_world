/**
 * @module src/compute/generators/contour-nvectors/index
 * Generator entry point for `contour-nvectors` (`REQ-GEN-005`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import { buildContourNVectors } from "../../../geometry/spherical.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `contour-nvectors` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init contour-nvectors");
    },
    run() {
      if (!ctx) {
        throw new Error("contour-nvectors not initialized");
      }
      const geojsonContours = ctx.getInputPayload?.<unknown>("geojsonContours");
      if (!geojsonContours) {
        return 0;
      }
      const maxSegmentRad =
        ctx.getParameter?.<number>("maxSegmentRad") ?? (1 * Math.PI) / 180;
      const contourNVectors = buildContourNVectors(geojsonContours, {
        maxSegmentRad,
      });
      ctx.setOutput?.("contourNVectors", contourNVectors);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
