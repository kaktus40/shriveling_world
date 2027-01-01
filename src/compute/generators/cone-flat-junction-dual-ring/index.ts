/**
 * @module src/compute/generators/cone-flat-junction-dual-ring/index
 * Generator entry point for `cone-flat-junction-dual-ring` (Piste B dual-ring flat junction).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { ConeLengthKnnBaseResult } from "../cone-length-knn-base/generator.js";
import {
  createGpuFlatJunctionDualRingRunner,
  type GpuFlatJunctionDualRingRunner,
} from "./gpu-runner.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-flat-junction-dual-ring` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;
  let gpuRunner: GpuFlatJunctionDualRingRunner | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      gpuRunner = createGpuFlatJunctionDualRingRunner(ctx.gpuFramework);
      ctx.logger?.("init cone-flat-junction-dual-ring");
    },
    async run() {
      if (!ctx || !gpuRunner) {
        throw new Error("cone-flat-junction-dual-ring not initialized");
      }
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const coneFinalEcef =
        ctx.getInputPayload?.<Float32Array>("coneFinalEcef");
      const coneAlphaByRay =
        ctx.getInputPayload?.<Float32Array>("coneAlphaByRay");
      const coneModeIndexByRay =
        ctx.getInputPayload?.<Uint8Array>("coneModeIndexByRay");
      const coneUvs = ctx.getInputPayload?.<Float32Array>("coneUvs");
      const knnSelectedBySector = ctx.getInputPayload?.<Int32Array>(
        "knnSelectedBySector",
      );
      if (
        !cityNedToEcef ||
        !coneFinalEcef ||
        !coneAlphaByRay ||
        !coneModeIndexByRay ||
        !coneUvs ||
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
      const result = await gpuRunner.run(ctx.profile, {
        cityCount,
        azimuthSampleCount,
        cityNedToEcef,
        coneAlphaByRay,
        coneModeIndexByRay,
        coneFinalEcef,
        coneUvs,
        knnSelectedBySector,
        neighborLimit,
        kSelectedNeighbor,
      });
      ctx.setOutput?.("coneFoldedEcef", result.positionsEcef);
      ctx.setOutput?.("dualRingTopology", result);
      return 0;
    },
    dispose() {
      gpuRunner?.dispose();
      gpuRunner = null;
      ctx = null;
    },
  };
}
