/**
 * @module src/compute/generators/edge-transport-atlas/index
 * Generator entry point for `edge-transport-atlas` (`REQ-GEN-004`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { PreparedDataset } from "../../../core/data/preparation.js";
import { buildEdgeTransportAtlas } from "./generator.js";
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
      if (!ctx) {
        throw new Error("edge-transport-atlas not initialized");
      }
      const prepared = ctx.getInputPayload?.<PreparedDataset>("preparedData");
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      if (!prepared || !cityNedToEcef) {
        return 0;
      }
      const edges = new Array(prepared.edgeOriginIndexes.length);
      for (let e = 0; e < edges.length; e += 1) {
        edges[e] = {
          originIndex: prepared.edgeOriginIndexes[e],
          destIndex: prepared.edgeDestIndexes[e],
          modeDenseIndex: prepared.edgeModeDenseIndexes[e],
          eYearBegin: prepared.edgeYearBegins[e],
          eYearEnd: prepared.edgeYearEnds[e],
        };
      }
      const result = buildEdgeTransportAtlas({
        cityCount: prepared.cityCodes.length,
        cityNedToEcef,
        modeTerrestrial: prepared.modeTerrestrialFlags,
        edges,
      });
      ctx.setOutput?.("edgeAtlasStatic", result);
      ctx.setOutput?.("edgeRangesByCity", result.edgeRangesByCity);
      ctx.setOutput?.("curveEdgesStatic", {
        curveEdgeCount: result.curveEdgeCount,
        curveOriginIndexes: result.curveOriginIndexes,
        curveDestIndexes: result.curveDestIndexes,
        curveModeDenseIndexes: result.curveModeDenseIndexes,
        curveYearBegin: result.curveYearBegin,
        curveYearEnd: result.curveYearEnd,
        curveThetaRadians: result.curveThetaRadians,
      });
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
