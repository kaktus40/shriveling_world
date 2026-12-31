/**
 * @module src/compute/generators/curve-height-precompute/index
 * Generator entry point for `curve-height-precompute` (`REQ-GEN-010`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import type { PreparedDataset } from "../../../core/data/preparation.js";
import { computeCurveHeightPrecompute } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

interface CurveEdgesStaticPayload {
  readonly curveEdgeCount: number;
  readonly curveYearBegin: Int32Array;
  readonly curveYearEnd: Int32Array;
  readonly curveModeDenseIndexes: Uint32Array;
  readonly curveThetaRadians: Float32Array;
}

/** Creates a `curve-height-precompute` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init curve-height-precompute");
    },
    run() {
      if (!ctx) {
        throw new Error("curve-height-precompute not initialized");
      }
      const curveEdges =
        ctx.getInputPayload?.<CurveEdgesStaticPayload>("curveEdgesStatic");
      const curveBaseControls =
        ctx.getInputPayload?.<Float32Array>("curveBaseControls");
      const annualGlobals =
        ctx.getInputPayload?.<Float32Array>("annualGlobals");
      const modeSpeedMps = ctx.getInputPayload?.<Float32Array>("modeSpeedMps");
      const prepared = ctx.getInputPayload?.<PreparedDataset>("preparedData");
      if (
        !curveEdges ||
        !curveBaseControls ||
        !annualGlobals ||
        !modeSpeedMps
      ) {
        return 0;
      }
      const modeCount = prepared?.modeCodes.length ?? 0;
      const firstYear = prepared?.yearSpan.firstYear ?? 0;
      const lastYear = prepared?.yearSpan.lastYear ?? 0;
      const result = computeCurveHeightPrecompute({
        curveEdgeCount: curveEdges.curveEdgeCount,
        curveYearBegin: curveEdges.curveYearBegin,
        curveYearEnd: curveEdges.curveYearEnd,
        curveModeDenseIndexes: curveEdges.curveModeDenseIndexes,
        curveThetaRadians: curveEdges.curveThetaRadians,
        curveBaseControls,
        annualGlobals,
        modeSpeedMps,
        modeCount,
        firstYear,
        lastYear,
      });
      ctx.setOutput?.("curveHeightByEdgeYear", result.curveHeightByEdgeYear);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
