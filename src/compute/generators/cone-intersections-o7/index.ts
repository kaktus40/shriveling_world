/**
 * @module src/compute/generators/cone-intersections-o7/index
 * Generator entry point for `cone-intersections-o7` (`REQ-GEN-016`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { ConeLengthKnnBaseResult } from "../cone-length-knn-base/generator.js";
import { createGpuO7Runner, type GpuO7Runner } from "./gpu-runner.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-intersections-o7` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;
  let gpuRunner: GpuO7Runner | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      gpuRunner = createGpuO7Runner(ctx.gpuFramework);
      ctx.logger?.("init cone-intersections-o7");
    },
    async run() {
      if (!ctx || !gpuRunner) {
        throw new Error("cone-intersections-o7 not initialized");
      }
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const rawConeRimEcef =
        ctx.getInputPayload?.<Float32Array>("rawConeRimEcef");
      const knnSelectedBySector = ctx.getInputPayload?.<Int32Array>(
        "knnSelectedBySector",
      );
      if (!cityNedToEcef || !rawConeRimEcef || !knnSelectedBySector) {
        return 0;
      }
      const cityCount = Math.floor(cityNedToEcef.length / 16);
      const knnBasePool =
        ctx.getInputPayload?.<ConeLengthKnnBaseResult>("knnBasePool");
      const neighborLimit =
        ctx.getParameter?.<number>("neighborLimit") ??
        knnBasePool?.neighborLimit ??
        Math.min(Math.max(0, cityCount - 1), 100);
      const kSelectedNeighbor =
        ctx.getParameter?.<number>("kSelectedNeighbor") ??
        Math.min(neighborLimit, 12);
      const azimuthSampleCount =
        ctx.getParameter?.<number>("azimuthSampleCount") ??
        (cityCount > 0
          ? Math.floor(rawConeRimEcef.length / (cityCount * 3))
          : 72);
      const coneAlphaByRay =
        ctx.getInputPayload?.<Float32Array>("coneAlphaByRay");
      const ignoreSteeperEngulfed =
        ctx.getParameter?.<boolean>("ignoreSteeperEngulfed") ?? false;
      const tConesMeters = await gpuRunner.run(ctx.profile, {
        cityCount,
        cityNedToEcef,
        rawConeRimEcef,
        knnSelectedBySector,
        neighborLimit,
        kSelectedNeighbor,
        azimuthSampleCount,
        coneAlphaByRay,
        ignoreSteeperEngulfed,
      });
      ctx.setOutput?.("tConesMeters", tConesMeters);
      return 0;
    },
    dispose() {
      gpuRunner?.dispose();
      gpuRunner = null;
      ctx = null;
    },
  };
}
