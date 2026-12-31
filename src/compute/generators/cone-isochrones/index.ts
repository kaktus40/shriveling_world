/**
 * @module src/compute/generators/cone-isochrones/index
 * Generator entry point for `cone-isochrones`.
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { PreparedDataset } from "../../../core/data/preparation.js";
import { computeConeIsochrones } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-isochrones` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init cone-isochrones");
    },
    run() {
      if (!ctx) throw new Error("cone-isochrones not initialized");
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const coneFinalEcef =
        ctx.getInputPayload?.<Float32Array>("coneFinalEcef");
      const coneAlphaByRay =
        ctx.getInputPayload?.<Float32Array>("coneAlphaByRay");
      const prepared = ctx.getInputPayload?.<PreparedDataset>("preparedData");
      const annualGlobals =
        ctx.getInputPayload?.<Float32Array>("annualGlobals");
      const modeSpeedMps = ctx.getInputPayload?.<Float32Array>("modeSpeedMps");
      if (
        !cityNedToEcef ||
        !coneFinalEcef ||
        !coneAlphaByRay ||
        !prepared ||
        !annualGlobals ||
        !modeSpeedMps
      ) {
        return 0;
      }
      const cityCount = Math.floor(cityNedToEcef.length / 16);
      const azimuthSampleCount =
        ctx.getParameter?.<number>("azimuthSampleCount") ??
        (cityCount > 0 ? Math.floor(coneAlphaByRay.length / cityCount) : 72);
      const centerCityIndex =
        ctx.getParameter?.<number>("centerCityIndex") ?? 0;
      const year =
        ctx.getParameter?.<number>("year") ?? prepared.yearSpan.firstYear;
      const yearIndex =
        ctx.getParameter?.<number>("yearIndex") ??
        Math.max(0, Math.round(year) - prepared.yearSpan.firstYear);
      const modeCount = prepared.modeCodes.length;
      const vMaxMps = annualGlobals[yearIndex * 4] ?? 1;
      const roadSpeedMps =
        modeSpeedMps[yearIndex * modeCount + prepared.roadDenseIndex] ?? 1;
      const result = computeConeIsochrones({
        cityCount,
        azimuthSampleCount,
        centerCityIndex,
        cityNedToEcef,
        coneFinalEcef,
        coneAlphaByRay,
        edgeOriginIndexes: prepared.edgeOriginIndexes,
        edgeDestIndexes: prepared.edgeDestIndexes,
        edgeModeDenseIndexes: prepared.edgeModeDenseIndexes,
        edgeYearBegins: prepared.edgeYearBegins,
        edgeYearEnds: prepared.edgeYearEnds,
        modeSpeedMps,
        modeCount,
        year,
        yearIndex,
        vMaxMps,
        roadSpeedMps,
      });
      ctx.setOutput?.(
        "isochroneLineVerticesEcef",
        result.isochroneLineVerticesEcef,
      );
      ctx.setOutput?.("isochroneLineIndices", result.isochroneLineIndices);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
