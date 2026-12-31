/**
 * @module src/compute/generators/cone-geometry/index
 * Generator entry point for `cone-geometry` (`REQ-GEN-017` stage 1).
 */

import type {
  ConeRestrictionMode,
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import {
  createGpuConeGeometryRunner,
  type GpuConeGeometryRunner,
} from "./gpu-runner.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-geometry` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;
  let gpuRunner: GpuConeGeometryRunner | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      gpuRunner = createGpuConeGeometryRunner(ctx.gpuFramework);
      ctx.logger?.("init cone-geometry");
    },
    async run() {
      if (!ctx || !gpuRunner) {
        throw new Error("cone-geometry not initialized");
      }
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const rawConeRimEcef =
        ctx.getInputPayload?.<Float32Array>("rawConeRimEcef");
      const coneAlphaByRay =
        ctx.getInputPayload?.<Float32Array>("coneAlphaByRay");
      const tPaysRadians = ctx.getInputPayload?.<Float32Array>("tPaysRadians");
      if (
        !cityNedToEcef ||
        !rawConeRimEcef ||
        !coneAlphaByRay ||
        !tPaysRadians
      ) {
        return 0;
      }
      const cityCount = Math.floor(cityNedToEcef.length / 16);
      const azimuthSampleCount =
        ctx.getParameter?.<number>("azimuthSampleCount") ??
        (cityCount > 0
          ? Math.floor(rawConeRimEcef.length / (cityCount * 3))
          : 72);
      const tConesMeters = ctx.getInputPayload?.<Float32Array>("tConesMeters");
      const coneRestrictionMode =
        ctx.getParameter?.<ConeRestrictionMode>("coneRestrictionMode") ??
        "countries-and-cones";
      const readback = ctx.shouldReadbackOutput?.("coneFinalEcef") ?? true;
      const result = await gpuRunner.run(
        ctx.profile,
        {
          cityCount,
          cityNedToEcef,
          rawConeRimEcef,
          coneAlphaByRay,
          tConesMeters,
          tPaysRadians,
          coneRestrictionMode,
          azimuthSampleCount,
        },
        { readback },
      );
      ctx.setOutput?.("coneFinalEcef", result.coneFinalEcef);
      ctx.setOutput?.("coneUvs", result.coneUvs);
      return 0;
    },
    dispose() {
      gpuRunner?.dispose();
      gpuRunner = null;
      ctx = null;
    },
  };
}
