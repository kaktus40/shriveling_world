/**
 * @module src/compute/generators/cone-projection/generator
 * Stage 2 of `REQ-GEN-017` (`cone-projection`):
 * projection-only pass blending `coneFinalEcef` + city apexes via
 * `mix(projStart(p), projEnd(p), percent / 100)` into `coneVertices`.
 */

import type { ProjectionConfig } from "../../../contracts/index.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `projectConeVertices`. */
export interface ConeProjectionInput {
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly coneFinalEcef: Float32Array;
  readonly azimuthSampleCount: number;
  readonly projection: ProjectionConfig;
  readonly earthRadiusMeters?: number;
}

/** Output of `projectConeVertices`. */
export interface ConeProjectionResult {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly coneVertices: Float32Array;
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

function blendProjected(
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
 * Projects city apexes and `coneFinalEcef` rim points into `coneVertices`
 * (`C * (N + 1) * 3` floats, matching `cone-topology` index layout).
 */
export function projectConeVertices(
  input: ConeProjectionInput,
): ConeProjectionResult {
  const N = input.azimuthSampleCount;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const vertsPerCity = N + 1;
  const coneVertices = new Float32Array(input.cityCount * vertsPerCity * 3);

  for (let c = 0; c < input.cityCount; c += 1) {
    const matBase = c * 16;
    const outVertBase = c * vertsPerCity * 3;
    const [ax, ay, az] = blendProjected(
      input.cityNedToEcef[matBase + 12],
      input.cityNedToEcef[matBase + 13],
      input.cityNedToEcef[matBase + 14],
      input.projection,
      R,
    );
    coneVertices[outVertBase + 0] = ax;
    coneVertices[outVertBase + 1] = ay;
    coneVertices[outVertBase + 2] = az;

    for (let r = 0; r < N; r += 1) {
      const rayIdx = c * N + r;
      const [px, py, pz] = blendProjected(
        input.coneFinalEcef[rayIdx * 4 + 0],
        input.coneFinalEcef[rayIdx * 4 + 1],
        input.coneFinalEcef[rayIdx * 4 + 2],
        input.projection,
        R,
      );
      const dst = outVertBase + (1 + r) * 3;
      coneVertices[dst + 0] = px;
      coneVertices[dst + 1] = py;
      coneVertices[dst + 2] = pz;
    }
  }

  return {
    cityCount: input.cityCount,
    azimuthSampleCount: N,
    coneVertices,
  };
}
