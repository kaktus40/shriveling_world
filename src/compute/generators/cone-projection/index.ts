/**
 * @module src/compute/generators/cone-projection/index
 * Generator entry point for `cone-projection` (`REQ-GEN-017` stage 2).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
  ProjectionConfig,
} from "../../../contracts/index.js";
import {
  createGpuConeProjectionRunner,
  type GpuConeProjectionRunner,
} from "./gpu-runner.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `cone-projection` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;
  let gpuRunner: GpuConeProjectionRunner | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      gpuRunner = createGpuConeProjectionRunner(ctx.gpuFramework);
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init cone-projection");
    },
    async run() {
      if (!ctx || !gpuRunner) {
        throw new Error("cone-projection not initialized");
      }
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const coneFinalEcef =
        ctx.getInputPayload?.<Float32Array>("coneFinalEcef");
      if (!cityNedToEcef || !coneFinalEcef) {
        return 0;
      }
      const cityCount = Math.floor(cityNedToEcef.length / 16);
      const azimuthSampleCount =
        ctx.getParameter?.<number>("azimuthSampleCount") ?? 72;
      const projection = ctx.getParameter?.<ProjectionConfig>("projection") ?? {
        start: "equirectangular",
        end: "equirectangular",
        percent: 0,
      };
      const coneVertices = await gpuRunner.run(ctx.profile, {
        cityCount,
        cityNedToEcef,
        coneFinalEcef,
        azimuthSampleCount,
        projection,
      });
      ctx.setOutput?.("coneVertices", coneVertices);
      return 0;
    },
    dispose() {
      gpuRunner?.dispose();
      gpuRunner = null;
      ctx = null;
    },
  };
}
