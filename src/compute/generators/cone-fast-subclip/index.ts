/**
 * @module src/compute/generators/cone-fast-subclip/index
 * Generator entry point for `cone-fast-subclip`.
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { ConeLengthKnnBaseResult } from "../cone-length-knn-base/generator.js";
import {
  createGpuFastSubclipRunner,
  type GpuFastSubclipRunner,
} from "./gpu-runner.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-fast-subclip` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;
  let gpuRunner: GpuFastSubclipRunner | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      gpuRunner = createGpuFastSubclipRunner(ctx.gpuFramework);
      ctx.logger?.("init cone-fast-subclip");
    },
    async run() {
      if (!ctx || !gpuRunner) {
        throw new Error("cone-fast-subclip not initialized");
      }
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const coneFinalEcef =
        ctx.getInputPayload?.<Float32Array>("coneFinalEcef");
      const knnSelectedBySector = ctx.getInputPayload?.<Int32Array>(
        "knnSelectedBySector",
      );
      const coneAlphaByRay =
        ctx.getInputPayload?.<Float32Array>("coneAlphaByRay");
      if (
        !cityNedToEcef ||
        !coneFinalEcef ||
        !knnSelectedBySector ||
        !coneAlphaByRay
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
      const readback = ctx.shouldReadbackOutput?.("coneSubclippedEcef") ?? true;
      const coneSubclippedEcef = await gpuRunner.run(
        ctx.profile,
        {
          cityCount,
          azimuthSampleCount,
          cityNedToEcef,
          coneAlphaByRay,
          coneFinalEcef,
          knnSelectedBySector,
          neighborLimit,
          kSelectedNeighbor,
        },
        { readback },
      );
      ctx.setOutput?.("coneSubclippedEcef", coneSubclippedEcef);
      return 0;
    },
    dispose() {
      gpuRunner?.dispose();
      gpuRunner = null;
      ctx = null;
    },
  };
}
