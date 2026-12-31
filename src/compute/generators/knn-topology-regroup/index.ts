/**
 * @module src/compute/generators/knn-topology-regroup/index
 * Generator entry point for `knn-topology-regroup` (`REQ-GEN-013`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { ConeLengthKnnBaseResult } from "../cone-length-knn-base/generator.js";
import { regroupKnnBySectorCount } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `knn-topology-regroup` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init knn-topology-regroup");
    },
    run() {
      if (!ctx) {
        throw new Error("knn-topology-regroup not initialized");
      }
      const knnBasePool =
        ctx.getInputPayload?.<ConeLengthKnnBaseResult>("knnBasePool");
      if (!knnBasePool) {
        return 0;
      }
      const coneSectorCount =
        ctx.getParameter?.<number>("coneSectorCount") ?? 36;
      const result = regroupKnnBySectorCount({
        cityCount: knnBasePool.cityCount,
        neighborLimit: knnBasePool.neighborLimit,
        neighborIndexes: knnBasePool.neighborIndexes,
        neighborDistancesRadians: knnBasePool.neighborDistancesRadians,
        neighborAzimuthBits: knnBasePool.neighborAzimuthBits,
        neighborCounts: knnBasePool.neighborCounts,
        coneSectorCount,
      });
      ctx.setOutput?.("knnSelectedBySector", result.knnSelectedBySector);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
