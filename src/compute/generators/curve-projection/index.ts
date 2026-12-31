/**
 * @module src/compute/generators/curve-projection/index
 * Generator entry point for `curve-projection` (`REQ-GEN-020` stage 2).
 */

import type {
  CurveRenderMode,
  Generator,
  GeneratorContext,
  GeneratorManifest,
  ProjectionConfig,
} from "../../../contracts/index.js";
import { projectCurveVertices } from "./generator.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `curve-projection` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.gpuFramework.compileFromBindingManifest(manifest);
      ctx.logger?.("init curve-projection");
    },
    run() {
      if (!ctx) throw new Error("curve-projection not initialized");
      const curveCenterlineEcef = ctx.getInputPayload?.<Float32Array>(
        "curveCenterlineEcef",
      );
      const activeCurveCount =
        ctx.getInputPayload?.<number>("activeCurveCount") ?? 0;
      if (!curveCenterlineEcef) {
        return 0;
      }
      const pointsPerCurve = ctx.getParameter?.<number>("pointsPerCurve") ?? 16;
      const curveRenderMode =
        ctx.getParameter?.<CurveRenderMode>("curveRenderMode") ?? "tube";
      const curveTubeRadius =
        ctx.getParameter?.<number>("curveTubeRadius") ?? 5000;
      const projection = ctx.getParameter?.<ProjectionConfig>("projection") ?? {
        start: "equirectangular",
        end: "equirectangular",
        percent: 0,
      };
      const curveVertices = projectCurveVertices({
        activeCurveCount,
        pointsPerCurve,
        curveCenterlineEcef,
        curveRenderMode,
        curveTubeRadius,
        projection,
      });
      ctx.setOutput?.("curveVertices", curveVertices);
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
