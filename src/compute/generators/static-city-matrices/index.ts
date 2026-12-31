/**
 * @module src/compute/generators/static-city-matrices/index
 * Generator entry point for `static-city-matrices` (`REQ-GEN-001`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import { buildStaticCityMatrices, EARTH_RADIUS_METERS } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `static-city-matrices` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init static-city-matrices");
    },
    run() {
      if (!ctx) {
        throw new Error("static-city-matrices not initialized");
      }
      const cityLonLatRadians =
        ctx.getInputPayload?.<Float32Array>("cityLonLatRadians");
      if (!cityLonLatRadians) {
        return 0;
      }
      const earthRadius =
        ctx.getParameter?.<number>("earthRadius") ?? EARTH_RADIUS_METERS;
      const cityNedToEcef = buildStaticCityMatrices(
        cityLonLatRadians,
        earthRadius,
      );
      ctx.setOutput?.("cityNedToEcef", cityNedToEcef);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
