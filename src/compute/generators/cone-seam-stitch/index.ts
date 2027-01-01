/**
 * @module src/compute/generators/cone-seam-stitch/index
 * Generator entry point for `cone-seam-stitch`.
 */

import type {
  ConeRestrictionMode,
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { ConeLengthKnnBaseResult } from "../cone-length-knn-base/generator.js";
import {
  createGpuSeamStitchRunner,
  type GpuSeamStitchRunner,
} from "./gpu-runner.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-seam-stitch` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;
  let gpuRunner: GpuSeamStitchRunner | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      gpuRunner = createGpuSeamStitchRunner(ctx.gpuFramework);
      ctx.logger?.("init cone-seam-stitch");
    },
    async run() {
      if (!ctx || !gpuRunner) {
        throw new Error("cone-seam-stitch not initialized");
      }
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const rawConeRimEcef =
        ctx.getInputPayload?.<Float32Array>("rawConeRimEcef");
      const coneAlphaByRay =
        ctx.getInputPayload?.<Float32Array>("coneAlphaByRay");
      const coneModeIndexByRay =
        ctx.getInputPayload?.<Uint8Array>("coneModeIndexByRay");
      const coneFinalEcef =
        ctx.getInputPayload?.<Float32Array>("coneFinalEcef");
      const coneUvs = ctx.getInputPayload?.<Float32Array>("coneUvs");
      const baseIndexBuffer =
        ctx.getInputPayload?.<Uint32Array>("coneIndexBuffer");
      const knnSelectedBySector = ctx.getInputPayload?.<Int32Array>(
        "knnSelectedBySector",
      );
      const tPaysRadians = ctx.getInputPayload?.<Float32Array>("tPaysRadians");
      if (
        !cityNedToEcef ||
        !rawConeRimEcef ||
        !coneAlphaByRay ||
        !coneModeIndexByRay ||
        !coneFinalEcef ||
        !coneUvs ||
        !baseIndexBuffer ||
        !knnSelectedBySector ||
        !tPaysRadians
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
      const coneRestrictionMode =
        ctx.getParameter?.<ConeRestrictionMode>("coneRestrictionMode") ??
        "countries-and-cones";
      const ignoreSteeperEngulfed =
        ctx.getParameter?.<boolean>("ignoreSteeperEngulfed") ?? false;
      const result = await gpuRunner.run(ctx.profile, {
        cityCount,
        azimuthSampleCount,
        cityNedToEcef,
        rawConeRimEcef,
        coneAlphaByRay,
        coneModeIndexByRay,
        coneFinalEcef,
        coneUvs,
        baseIndexBuffer,
        knnSelectedBySector,
        neighborLimit,
        kSelectedNeighbor,
        tPaysRadians,
        coneRestrictionMode,
        ignoreSteeperEngulfed,
      });
      ctx.setOutput?.("stitchedConePositionsEcef", result.positionsEcef);
      ctx.setOutput?.("stitchedConeIndexBuffer", result.indexBuffer);
      return 0;
    },
    dispose() {
      gpuRunner?.dispose();
      gpuRunner = null;
      ctx = null;
    },
  };
}
