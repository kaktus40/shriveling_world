/**
 * @module src/compute/generators/border-raycast-tpays/index
 * Generator entry point for `border-raycast-tpays` (`REQ-GEN-008`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { ContourNVectorsResult } from "../../../geometry/spherical.js";
import { computeBorderRaycastTpays } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `border-raycast-tpays` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init border-raycast-tpays");
    },
    run() {
      if (!ctx) {
        throw new Error("border-raycast-tpays not initialized");
      }
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const cityContourIndex =
        ctx.getInputPayload?.<Int32Array>("cityContourIndex");
      const contourNVectors =
        ctx.getInputPayload?.<ContourNVectorsResult>("contourNVectors");
      if (!cityNedToEcef || !cityContourIndex || !contourNVectors) {
        return 0;
      }
      const result = computeBorderRaycastTpays({
        cityCount: cityContourIndex.length,
        cityNedToEcef,
        cityContourIndex,
        contourPoints: contourNVectors.contourPoints,
        contourMeta: contourNVectors.contourMeta,
      });
      ctx.setOutput?.("tPaysRadians", result.tPaysRadians);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
