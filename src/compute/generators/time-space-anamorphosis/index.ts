/**
 * @module src/compute/generators/time-space-anamorphosis/index
 * Generator entry point for `time-space-anamorphosis` (`REQ-GEN-023`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { PreparedDataset } from "../../../core/data/preparation.js";
import {
  createGpuAnamorphosisRunner,
  type GpuAnamorphosisRunner,
} from "./gpu-runner.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `time-space-anamorphosis` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;
  let gpuRunner: GpuAnamorphosisRunner | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      gpuRunner = createGpuAnamorphosisRunner(ctx.gpuFramework);
      ctx.logger?.("init time-space-anamorphosis");
    },
    async run() {
      if (!ctx || !gpuRunner) {
        throw new Error("time-space-anamorphosis not initialized");
      }
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const prepared = ctx.getInputPayload?.<PreparedDataset>("preparedData");
      const modeAlpha = ctx.getInputPayload?.<Float32Array>("modeAlpha");
      const modeSpeedMps = ctx.getInputPayload?.<Float32Array>("modeSpeedMps");
      const annualGlobals =
        ctx.getInputPayload?.<Float32Array>("annualGlobals");
      if (
        !cityNedToEcef ||
        !prepared ||
        !modeAlpha ||
        !modeSpeedMps ||
        !annualGlobals
      ) {
        return 0;
      }
      const cityCount = Math.floor(cityNedToEcef.length / 16);
      const modeCount = prepared.modeCodes.length;
      const year =
        ctx.getParameter?.<number>("year") ?? prepared.yearSpan.firstYear;
      const yearIndex =
        ctx.getParameter?.<number>("yearIndex") ??
        Math.max(0, Math.round(year) - prepared.yearSpan.firstYear);
      const vMaxMps = annualGlobals[yearIndex * 4] ?? 1;
      const roadAlpha =
        modeAlpha[yearIndex * modeCount + prepared.roadDenseIndex] ?? 0.5;
      const anamorphosisPercent =
        ctx.getParameter?.<number>("anamorphosisPercent") ?? 0;
      const result = await gpuRunner.run(ctx.profile, {
        cityCount,
        cityNedToEcef,
        edgeOriginIndexes: prepared.edgeOriginIndexes,
        edgeDestIndexes: prepared.edgeDestIndexes,
        edgeModeDenseIndexes: prepared.edgeModeDenseIndexes,
        edgeYearBegins: prepared.edgeYearBegins,
        edgeYearEnds: prepared.edgeYearEnds,
        modeTerrestrialFlags: prepared.modeTerrestrialFlags,
        modeAlpha,
        modeSpeedMps,
        vMaxMps,
        roadAlpha,
        modeCount,
        year,
        yearIndex,
        anamorphosisPercent,
      });
      ctx.setOutput?.("deformedCityNedToEcef", result.deformedCityNedToEcef);
      ctx.setOutput?.("cityDisplacementMeters", result.cityDisplacementMeters);
      return 0;
    },
    dispose() {
      gpuRunner?.dispose();
      gpuRunner = null;
      ctx = null;
    },
  };
}
