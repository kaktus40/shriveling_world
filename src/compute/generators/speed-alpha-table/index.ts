/**
 * @module src/compute/generators/speed-alpha-table/index
 * Generator entry point for `speed-alpha-table` (`REQ-GEN-003`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { PreparedDataset } from "../../../core/data/preparation.js";
import { computeSpeedAlphaTable } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `speed-alpha-table` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init speed-alpha-table");
    },
    run() {
      if (!ctx) {
        throw new Error("speed-alpha-table not initialized");
      }
      const prepared = ctx.getInputPayload?.<PreparedDataset>("preparedData");
      if (!prepared) {
        return 0;
      }
      const modes = Array.from(prepared.modeCodes).map((code, i) => ({
        code,
        terrestrial: prepared.modeTerrestrialFlags[i] === 1,
      }));
      const speedSeries = Array.from(prepared.modeSpeedSeries.entries()).map(
        ([modeDenseIndex, points]) => ({ modeDenseIndex, points }),
      );
      const activeYearsByMode = modes.map((_, m) => {
        const pts = prepared.modeSpeedSeries.get(m);
        if (!pts || pts.length === 0) {
          return {
            startYear: prepared.yearSpan.firstYear,
            endYear: prepared.yearSpan.lastYear,
          };
        }
        let startYear = Number.POSITIVE_INFINITY;
        let endYear = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < pts.length; i += 1) {
          if (pts[i].year < startYear) startYear = pts[i].year;
          if (pts[i].year > endYear) endYear = pts[i].year;
        }
        return { startYear, endYear };
      });
      const excludedModeDenseIndexes = ctx.getParameter?.<
        ReadonlySet<number> | readonly number[]
      >("excludedModeDenseIndexes");
      const result = computeSpeedAlphaTable({
        firstYear: prepared.yearSpan.firstYear,
        lastYear: prepared.yearSpan.lastYear,
        roadModeDenseIndex: prepared.roadDenseIndex,
        modes,
        speedSeries,
        activeYearsByMode,
        excludedModeDenseIndexes,
      });
      ctx.setOutput?.("annualGlobals", result.annualGlobals);
      ctx.setOutput?.("modeSpeedMps", result.modeSpeedMps);
      ctx.setOutput?.("modeAlpha", result.modeAlpha);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
