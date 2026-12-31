/**
 * @module src/compute/generators/curve-geometry/index
 * Generator entry point for `curve-geometry` (`REQ-GEN-020` stage 1).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { PreparedDataset } from "../../../core/data/preparation.js";
import { computeCurveGeometry } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `curve-geometry` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init curve-geometry");
    },
    run() {
      if (!ctx) throw new Error("curve-geometry not initialized");
      const curveBaseControls =
        ctx.getInputPayload?.<Float32Array>("curveBaseControls");
      const curveHeightByEdgeYear = ctx.getInputPayload?.<Float32Array>(
        "curveHeightByEdgeYear",
      );
      const bernsteinWeights =
        ctx.getInputPayload?.<Float32Array>("bernsteinWeights");
      if (!curveBaseControls || !curveHeightByEdgeYear || !bernsteinWeights) {
        return 0;
      }
      const curveEdgeCount = Math.floor(curveBaseControls.length / 12);
      const prepared = ctx.getInputPayload?.<PreparedDataset>("preparedData");
      const yearCount =
        ctx.getParameter?.<number>("yearCount") ??
        (prepared
          ? prepared.yearSpan.lastYear - prepared.yearSpan.firstYear + 1
          : 1);
      const year =
        ctx.getParameter?.<number>("year") ?? prepared?.yearSpan.firstYear ?? 0;
      const yearIndex =
        ctx.getParameter?.<number>("yearIndex") ??
        (prepared
          ? Math.max(0, Math.round(year) - prepared.yearSpan.firstYear)
          : 0);
      const pointsPerCurve =
        ctx.getParameter?.<number>("pointsPerCurve") ??
        Math.floor(bernsteinWeights.length / 4);
      const result = computeCurveGeometry({
        curveEdgeCount,
        curveBaseControls,
        curveHeightByEdgeYear,
        yearCount,
        yearIndex,
        pointsPerCurve,
        bernsteinWeights,
      });
      ctx.setOutput?.("curveCenterlineEcef", result.curveCenterlineEcef);
      ctx.setOutput?.("activeCurveCount", result.activeCurveCount);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
