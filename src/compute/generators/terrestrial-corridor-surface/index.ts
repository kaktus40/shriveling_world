/**
 * @module src/compute/generators/terrestrial-corridor-surface/index
 * Generator entry point for `terrestrial-corridor-surface`.
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import {
  type CorridorProfileMode,
  computeTerrestrialCorridorSurface,
} from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `terrestrial-corridor-surface` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init terrestrial-corridor-surface");
    },
    run() {
      if (!ctx) {
        throw new Error("terrestrial-corridor-surface not initialized");
      }
      const terrestrialArcCenterlineEcef = ctx.getInputPayload?.<Float32Array>(
        "terrestrialArcCenterlineEcef",
      );
      const terrestrialArcModeDenseIndexes = ctx.getInputPayload?.<Uint32Array>(
        "terrestrialArcModeDenseIndexes",
      );
      const activeTerrestrialArcCount =
        ctx.getInputPayload?.<number>("activeTerrestrialArcCount") ?? 0;
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      if (
        !terrestrialArcCenterlineEcef ||
        !terrestrialArcModeDenseIndexes ||
        !cityNedToEcef
      ) {
        return 0;
      }
      const pointsPerCurve = ctx.getParameter?.<number>("pointsPerCurve") ?? 16;
      const roadAlpha = ctx.getParameter?.<number>("roadAlpha") ?? 0.5;
      const profileMode =
        ctx.getParameter?.<CorridorProfileMode>("corridorProfileMode") ??
        "ogive";
      const result = computeTerrestrialCorridorSurface({
        activeTerrestrialArcCount,
        pointsPerCurve,
        terrestrialArcCenterlineEcef,
        terrestrialArcModeDenseIndexes,
        cityNedToEcef,
        roadAlpha,
        profileMode,
      });
      ctx.setOutput?.("corridorPositionsEcef", result.positionsEcef);
      ctx.setOutput?.("corridorIndexBuffer", result.indexBuffer);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
