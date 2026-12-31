/**
 * @module src/compute/generators/curve-base-controls/index
 * Generator entry point for `curve-base-controls` (`REQ-GEN-009`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import { computeCurveBaseControls } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

interface CurveEdgesStaticPayload {
  readonly curveEdgeCount: number;
  readonly curveOriginIndexes: Int32Array;
  readonly curveDestIndexes: Int32Array;
}

/** Creates a `curve-base-controls` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init curve-base-controls");
    },
    run() {
      if (!ctx) {
        throw new Error("curve-base-controls not initialized");
      }
      const curveEdges =
        ctx.getInputPayload?.<CurveEdgesStaticPayload>("curveEdgesStatic");
      const cityNedToEcef = ctx.getInputPayload?.<Float64Array | Float32Array>(
        "cityNedToEcef",
      );
      if (!curveEdges || !cityNedToEcef) {
        return 0;
      }
      const result = computeCurveBaseControls({
        curveEdgeCount: curveEdges.curveEdgeCount,
        curveOriginIndexes: curveEdges.curveOriginIndexes,
        curveDestIndexes: curveEdges.curveDestIndexes,
        cityNedToEcef,
      });
      ctx.setOutput?.("curveBaseControls", result.curveBaseControls);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
