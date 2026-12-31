/**
 * @module src/compute/generators/cone-topology/index
 * Generator entry point for `cone-topology` (`REQ-GEN-012`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { PreparedDataset } from "../../../core/data/preparation.js";
import { buildConeTopology } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-topology` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init cone-topology");
    },
    run() {
      if (!ctx) {
        throw new Error("cone-topology not initialized");
      }
      const prepared = ctx.getInputPayload?.<PreparedDataset>("preparedData");
      const cityCount =
        prepared?.cityCodes.length ??
        ctx.getParameter?.<number>("cityCount") ??
        0;
      if (cityCount <= 0) {
        return 0;
      }
      const azimuthSampleCount =
        ctx.getParameter?.<number>("azimuthSampleCount") ??
        ctx.getParameter?.<number>("coneFacetCount") ??
        72;
      const result = buildConeTopology({ cityCount, azimuthSampleCount });
      ctx.setOutput?.("coneIndexBuffer", result.coneIndexBuffer);
      ctx.setOutput?.("coneBaseUv", result.coneBaseUv);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
