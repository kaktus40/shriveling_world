/**
 * @module src/compute/generators/terrestrial-arcs/index
 * Generator entry point for `terrestrial-arcs`.
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { PreparedDataset } from "../../../core/data/preparation.js";
import { computeTerrestrialArcs } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `terrestrial-arcs` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init terrestrial-arcs");
    },
    run() {
      if (!ctx) throw new Error("terrestrial-arcs not initialized");
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      const prepared = ctx.getInputPayload?.<PreparedDataset>("preparedData");
      if (!cityNedToEcef || !prepared) {
        return 0;
      }
      const modeAlpha = ctx.getInputPayload?.<Float32Array>("modeAlpha");
      const year =
        ctx.getParameter?.<number>("year") ?? prepared.yearSpan.firstYear;
      const yearIndex =
        ctx.getParameter?.<number>("yearIndex") ??
        Math.max(0, Math.round(year) - prepared.yearSpan.firstYear);
      const pointsPerCurve = ctx.getParameter?.<number>("pointsPerCurve") ?? 16;
      const result = computeTerrestrialArcs({
        cityNedToEcef,
        edgeOriginIndexes: prepared.edgeOriginIndexes,
        edgeDestIndexes: prepared.edgeDestIndexes,
        edgeModeDenseIndexes: prepared.edgeModeDenseIndexes,
        edgeYearBegins: prepared.edgeYearBegins,
        edgeYearEnds: prepared.edgeYearEnds,
        modeTerrestrialFlags: prepared.modeTerrestrialFlags,
        roadDenseIndex: prepared.roadDenseIndex,
        year,
        pointsPerCurve,
        modeAlpha,
        modeCount: prepared.modeCodes.length,
        yearIndex,
      });
      ctx.setOutput?.(
        "terrestrialArcCenterlineEcef",
        result.terrestrialArcCenterlineEcef,
      );
      ctx.setOutput?.(
        "terrestrialArcModeDenseIndexes",
        result.terrestrialArcModeDenseIndexes,
      );
      ctx.setOutput?.(
        "activeTerrestrialArcCount",
        result.activeTerrestrialArcCount,
      );
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
