/**
 * @module src/compute/generators/query-index-runtime/index
 * Generator entry point for `query-index-runtime` (`REQ-GEN-022`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { EnrichmentIndex } from "../../../core/data/enrichment-index.js";
import type { PreparedDataset } from "../../../core/data/preparation.js";
import { buildQueryIndexRuntime } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `query-index-runtime` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init query-index-runtime");
    },
    run() {
      if (!ctx) {
        throw new Error("query-index-runtime not initialized");
      }
      const prepared = ctx.getInputPayload?.<PreparedDataset>("preparedData");
      const enrichmentIndex =
        ctx.getInputPayload?.<EnrichmentIndex>("enrichmentIndex");
      if (!prepared || !enrichmentIndex) {
        return 0;
      }
      const countryCodes =
        ctx.getParameter?.<readonly string[]>("countryCodes") ??
        prepared.cityNames.map(() => "");
      const queryIndex = buildQueryIndexRuntime({
        cityCodes: prepared.cityCodes,
        cityNames: prepared.cityNames,
        countryCodes,
        edgeCount: prepared.edgeOriginIndexes.length,
        edgeSrcIndexes: prepared.edgeOriginIndexes,
        edgeDstIndexes: prepared.edgeDestIndexes,
        edgeYearBegin: prepared.edgeYearBegins,
        edgeYearEnd: prepared.edgeYearEnds,
        enrichmentIndex,
      });
      ctx.setOutput?.("queryIndex", queryIndex);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
