/**
 * @module src/compute/generators/country-extrusion/index
 * Generator entry point for `country-extrusion` (`REQ-GEN-018` stage 1).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { CountryMeshTopology } from "../../../geometry/spherical.js";
import { computeCountryExtrusion } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `country-extrusion` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init country-extrusion");
    },
    run() {
      if (!ctx) throw new Error("country-extrusion not initialized");
      const topology = ctx.getInputPayload?.<CountryMeshTopology>(
        "countryMeshTopology",
      );
      if (!topology) {
        return 0;
      }
      const extrusion =
        ctx.getInputPayload?.<number>("extrusion") ??
        ctx.getParameter?.<number>("extrusion") ??
        ctx.getParameter?.<number>("countryExtrusionPercent") ??
        0;
      const countryExtrudedLonLat = computeCountryExtrusion({
        topologyVertices: topology.vertices,
        extrusion,
      });
      ctx.setOutput?.("countryExtrudedLonLat", countryExtrudedLonLat);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
