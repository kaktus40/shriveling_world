/**
 * @module src/compute/generators/cone-flat-junction/index
 * Generator entry point for `cone-flat-junction` (Piste A single-pass flat junction).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { ConeLengthKnnBaseResult } from "../cone-length-knn-base/generator.js";
import {
  createGpuFlatJunctionRunner,
  type GpuFlatJunctionRunner,
} from "./gpu-runner.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-flat-junction` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;
  let gpuRunner: GpuFlatJunctionRunner | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      gpuRunner = createGpuFlatJunctionRunner(ctx.gpuFramework);
      ctx.logger?.("init cone-flat-junction");
    },
    async run() {
      if (!ctx || !gpuRunner) {
        throw new Error("cone-flat-junction not initialized");
      }
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const coneFinalEcef =
        ctx.getInputPayload?.<Float32Array>("coneFinalEcef");
      const coneAlphaByRay =
        ctx.getInputPayload?.<Float32Array>("coneAlphaByRay");
      const knnSelectedBySector = ctx.getInputPayload?.<Int32Array>(
        "knnSelectedBySector",
      );
      if (
        !cityNedToEcef ||
        !coneFinalEcef ||
        !coneAlphaByRay ||
        !knnSelectedBySector
      ) {
        return 0;
      }
      const cityCount = Math.floor(cityNedToEcef.length / 16);
      const azimuthSampleCount =
        ctx.getParameter?.<number>("azimuthSampleCount") ??
        (cityCount > 0 ? Math.floor(coneAlphaByRay.length / cityCount) : 72);
      const knnBasePool =
        ctx.getInputPayload?.<ConeLengthKnnBaseResult>("knnBasePool");
      const neighborLimit =
        ctx.getParameter?.<number>("neighborLimit") ??
        knnBasePool?.neighborLimit ??
        Math.min(Math.max(0, cityCount - 1), 100);
      const kSelectedNeighbor =
        ctx.getParameter?.<number>("kSelectedNeighbor") ??
        Math.min(neighborLimit, 12);
      const coneFoldedEcef = await gpuRunner.runPisteA(ctx.profile, {
        cityCount,
        azimuthSampleCount,
        cityNedToEcef,
        coneAlphaByRay,
        coneFinalEcef,
        knnSelectedBySector,
        neighborLimit,
        kSelectedNeighbor,
      });
      ctx.setOutput?.("coneFoldedEcef", coneFoldedEcef);
      return 0;
    },
    dispose() {
      gpuRunner?.dispose();
      gpuRunner = null;
      ctx = null;
    },
  };
}
