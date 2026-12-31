/**
 * @module src/compute/generators/curve-topology/index
 * Generator entry point for `curve-topology` (`REQ-GEN-019`).
 */

import type {
  CurveRenderMode,
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import { buildCurveTopology } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

interface CurveEdgesStaticPayload {
  readonly curveEdgeCount: number;
}

/** Creates a `curve-topology` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init curve-topology");
    },
    run() {
      if (!ctx) throw new Error("curve-topology not initialized");
      const curveEdges =
        ctx.getInputPayload?.<CurveEdgesStaticPayload>("curveEdgesStatic");
      const maxCurves =
        curveEdges?.curveEdgeCount ??
        ctx.getParameter?.<number>("maxCurves") ??
        0;
      if (maxCurves <= 0) {
        return 0;
      }
      const pointsPerCurve = ctx.getParameter?.<number>("pointsPerCurve") ?? 16;
      const radialSegments = ctx.getParameter?.<number>("radialSegments") ?? 6;
      const curveRenderMode =
        ctx.getParameter?.<CurveRenderMode>("curveRenderMode") ?? "tube";
      const result = buildCurveTopology({
        maxCurves,
        pointsPerCurve,
        radialSegments,
        curveRenderMode,
      });
      ctx.setOutput?.("curveIndexBuffer", result.curveIndexBuffer);
      ctx.setOutput?.("bernsteinWeights", result.bernsteinWeights);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
