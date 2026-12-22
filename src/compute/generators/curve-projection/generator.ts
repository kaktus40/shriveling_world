/**
 * @module src/compute/generators/curve-projection/generator
 * Stage 2 of `REQ-GEN-021` (`curve-projection`):
 * projection-only pass emitting polyline or 2-vertex ribbon/tube vertices
 * and blending `mix(projStart(p), projEnd(p), percent / 100)`.
 * Polylines require no UVs; projections never alter UVs.
 */

import type {
  CurveRenderMode,
  ProjectionConfig,
} from "../../../contracts/index.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `projectCurveVertices`. */
export interface CurveProjectionInput {
  readonly activeCurveCount: number;
  readonly pointsPerCurve: number;
  readonly curveCenterlineEcef: Float32Array;
  readonly curveRenderMode: CurveRenderMode;
  readonly curveTubeRadius: number;
  readonly projection: ProjectionConfig;
  readonly earthRadiusMeters?: number;
}

/** Output of `projectCurveVertices`. */
export interface CurveProjectionResult {
  readonly activeCurveCount: number;
  readonly curveRenderMode: CurveRenderMode;
  readonly curveVertices: Float32Array;
}

function projectPoint(
  x: number,
  y: number,
  z: number,
  kind: string,
  R: number,
): [number, number, number] {
  if (kind === "equirectangular") {
    const r = Math.hypot(x, y, z) || R;
    const lon = Math.atan2(y, x);
    const lat = Math.asin(Math.max(-1, Math.min(1, z / r)));
    return [R * lon, R * lat, r - R];
  }
  return [x, y, z];
}

function blendPoint(
  x: number,
  y: number,
  z: number,
  projection: ProjectionConfig,
  R: number,
): [number, number, number] {
  const t = Math.max(0, Math.min(1, projection.percent / 100));
  const [sx, sy, sz] = projectPoint(x, y, z, projection.start, R);
  if (t <= 0 || projection.start === projection.end) {
    return [sx, sy, sz];
  }
  const [ex, ey, ez] = projectPoint(x, y, z, projection.end, R);
  return [sx + (ex - sx) * t, sy + (ey - sy) * t, sz + (ez - sz) * t];
}

/**
 * Emits and projects `curveVertices` from `curveCenterlineEcef`.
 */
export function projectCurveVertices(
  input: CurveProjectionInput,
): CurveProjectionResult {
  const { activeCurveCount, pointsPerCurve, curveRenderMode, curveTubeRadius } =
    input;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;

  if (curveRenderMode === "polyline") {
    const curveVertices = new Float32Array(
      activeCurveCount * pointsPerCurve * 3,
    );
    for (let i = 0; i < activeCurveCount * pointsPerCurve; i += 1) {
      const [px, py, pz] = blendPoint(
        input.curveCenterlineEcef[i * 4 + 0],
        input.curveCenterlineEcef[i * 4 + 1],
        input.curveCenterlineEcef[i * 4 + 2],
        input.projection,
        R,
      );
      curveVertices[i * 3 + 0] = px;
      curveVertices[i * 3 + 1] = py;
      curveVertices[i * 3 + 2] = pz;
    }
    return { activeCurveCount, curveRenderMode, curveVertices };
  }

  // Ribbon / tube fallback: emit 2-vertex lateral strip per centerline sample
  const curveVertices = new Float32Array(
    activeCurveCount * pointsPerCurve * 2 * 3,
  );
  const halfW = Math.max(1, curveTubeRadius);

  for (let c = 0; c < activeCurveCount; c += 1) {
    for (let s = 0; s < pointsPerCurve; s += 1) {
      const idx = c * pointsPerCurve + s;
      const cx = input.curveCenterlineEcef[idx * 4 + 0];
      const cy = input.curveCenterlineEcef[idx * 4 + 1];
      const cz = input.curveCenterlineEcef[idx * 4 + 2];

      const nextIdx = c * pointsPerCurve + Math.min(pointsPerCurve - 1, s + 1);
      const prevIdx = c * pointsPerCurve + Math.max(0, s - 1);
      const tx =
        input.curveCenterlineEcef[nextIdx * 4 + 0] -
        input.curveCenterlineEcef[prevIdx * 4 + 0];
      const ty =
        input.curveCenterlineEcef[nextIdx * 4 + 1] -
        input.curveCenterlineEcef[prevIdx * 4 + 1];
      const tz =
        input.curveCenterlineEcef[nextIdx * 4 + 2] -
        input.curveCenterlineEcef[prevIdx * 4 + 2];

      // Side vector = normalize(cross(tangent, normal))
      let sx = ty * cz - tz * cy;
      let sy = tz * cx - tx * cz;
      let sz = tx * cy - ty * cx;
      const sLen = Math.hypot(sx, sy, sz) || 1;
      sx = (sx / sLen) * halfW;
      sy = (sy / sLen) * halfW;
      sz = (sz / sLen) * halfW;

      const [lx, ly, lz] = blendPoint(
        cx - sx,
        cy - sy,
        cz - sz,
        input.projection,
        R,
      );
      const [rx, ry, rz] = blendPoint(
        cx + sx,
        cy + sy,
        cz + sz,
        input.projection,
        R,
      );
      const outBase = idx * 6;
      curveVertices[outBase + 0] = lx;
      curveVertices[outBase + 1] = ly;
      curveVertices[outBase + 2] = lz;
      curveVertices[outBase + 3] = rx;
      curveVertices[outBase + 4] = ry;
      curveVertices[outBase + 5] = rz;
    }
  }

  return { activeCurveCount, curveRenderMode, curveVertices };
}
