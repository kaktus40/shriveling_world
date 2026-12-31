/**
 * @module src/compute/generators/country-projection/index
 * Generator entry point for `country-projection` (`REQ-GEN-018` stage 2).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
  ProjectionConfig,
} from "../../../contracts/index.js";
import { projectCountryVertices } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `country-projection` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init country-projection");
    },
    run() {
      if (!ctx) throw new Error("country-projection not initialized");
      const countryExtrudedLonLat = ctx.getInputPayload?.<Float32Array>(
        "countryExtrudedLonLat",
      );
      if (!countryExtrudedLonLat) {
        return 0;
      }
      const projection = ctx.getInputPayload?.<ProjectionConfig>(
        "projectionParams",
      ) ??
        ctx.getParameter?.<ProjectionConfig>("projection") ?? {
          start: "equirectangular",
          end: "equirectangular",
          percent: 0,
        };
      const vertexCount = Math.floor(countryExtrudedLonLat.length / 4);
      const countryVertices = projectCountryVertices({
        vertexCount,
        countryExtrudedLonLat,
        projection,
      });
      ctx.setOutput?.("countryVertices", countryVertices);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
