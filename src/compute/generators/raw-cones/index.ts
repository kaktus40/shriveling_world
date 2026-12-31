/**
 * @module src/compute/generators/raw-cones/index
 * Generator entry point for `raw-cones` (`REQ-GEN-014`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { EdgeTransportAtlasResult } from "../edge-transport-atlas/generator.js";
import {
  createGpuRawConesRunner,
  type GpuRawConesRunner,
} from "./gpu-runner.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `raw-cones` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;
  let gpuRunner: GpuRawConesRunner | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      gpuRunner = createGpuRawConesRunner(ctx.gpuFramework);
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init raw-cones");
    },
    async run() {
      if (!ctx || !gpuRunner) throw new Error("raw-cones not initialized");
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const annualGlobals =
        ctx.getInputPayload?.<Float32Array>("annualGlobals");
      const modeAlpha = ctx.getInputPayload?.<Float32Array>("modeAlpha");
      const edgeAtlasStatic =
        ctx.getInputPayload?.<EdgeTransportAtlasResult>("edgeAtlasStatic");
      const edgeRangesByCity =
        ctx.getInputPayload?.<Uint32Array>("edgeRangesByCity");
      const coneLengthMeters =
        ctx.getInputPayload?.<number>("coneLengthMeters");
      if (
        !cityNedToEcef ||
        !annualGlobals ||
        !modeAlpha ||
        !edgeAtlasStatic ||
        !edgeRangesByCity ||
        coneLengthMeters === undefined
      ) {
        return 0;
      }
      const cityCount = Math.floor(cityNedToEcef.length / 16);
      const modeCount = ctx.getParameter?.<number>("modeCount") ?? 1;
      const yearIndex = ctx.getParameter?.<number>("yearIndex") ?? 0;
      const year = ctx.getParameter?.<number>("year") ?? 0;
      const attenuationRadians =
        ctx.getParameter?.<number>("attenuationRadians") ?? 0;
      const azimuthSampleCount =
        ctx.getParameter?.<number>("azimuthSampleCount") ??
        ctx.getParameter?.<number>("coneFacetCount") ??
        72;
      const coneShapeMode =
        ctx.getParameter?.<"deformed" | "road-only" | "fastest-terrestrial">(
          "coneShapeMode",
        ) ?? "deformed";
      const result = await gpuRunner.run(ctx.profile, {
        cityCount,
        cityNedToEcef,
        annualGlobals,
        modeAlpha,
        modeCount,
        yearIndex,
        year,
        edgeRangesByCity,
        terrestrialModeDenseIndexes:
          edgeAtlasStatic.terrestrialModeDenseIndexes,
        terrestrialYearBegin: edgeAtlasStatic.terrestrialYearBegin,
        terrestrialYearEnd: edgeAtlasStatic.terrestrialYearEnd,
        terrestrialAzimuthRadians: edgeAtlasStatic.terrestrialAzimuthRadians,
        coneLengthMeters,
        attenuationRadians,
        azimuthSampleCount,
        coneShapeMode,
      });
      ctx.setOutput?.("rawConeRimEcef", result.rawConeRimEcef);
      ctx.setOutput?.("coneAlphaByRay", result.coneAlphaByRay);
      ctx.setOutput?.("coneModeIndexByRay", result.coneModeIndexByRay);
      return 0;
    },
    dispose() {
      gpuRunner?.dispose();
      gpuRunner = null;
      ctx = null;
    },
  };
}
