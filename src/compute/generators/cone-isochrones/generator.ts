/**
 * @module src/compute/generators/cone-isochrones/generator
 * CPU generator for `REQ-GEN-033` (`cone-isochrones`):
 * computes shortest travel times from `centerCityIndex` via Dijkstra over active
 * network edges (with implicit `roadSpeedMps` fallback for nearby cities) and
 * extracts 3D isochrone contour line segments (`1 h / 2 h / 4 h`) along cones.
 */

import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `computeConeIsochrones`. */
export interface ConeIsochronesInput {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly centerCityIndex: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly coneFinalEcef: Float32Array;
  readonly coneAlphaByRay: Float32Array;
  readonly edgeOriginIndexes: Uint32Array | Int32Array;
  readonly edgeDestIndexes: Uint32Array | Int32Array;
  readonly edgeModeDenseIndexes: Uint8Array | Uint32Array;
  readonly edgeYearBegins: Int32Array;
  readonly edgeYearEnds: Int32Array;
  readonly modeSpeedMps: Float32Array;
  readonly modeCount: number;
  readonly year: number;
  readonly yearIndex: number;
  readonly vMaxMps: number;
  readonly roadSpeedMps: number;
  readonly thresholdsSeconds?: readonly number[];
  readonly earthRadiusMeters?: number;
}

/** Output of `computeConeIsochrones`. */
export interface ConeIsochronesResult {
  readonly travelTimeSeconds: Float32Array;
  readonly isochroneLineVerticesEcef: Float32Array;
  readonly isochroneLineIndices: Uint32Array;
  readonly isochroneLevelByVertex: Uint8Array;
}

/**
 * Computes shortest travel times from `centerCityIndex` and 3D isochrone
 * contour segments on the clipped cone surfaces.
 */
export function computeConeIsochrones(
  input: ConeIsochronesInput,
): ConeIsochronesResult {
  const C = input.cityCount;
  const N = input.azimuthSampleCount;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const travelTimeSeconds = new Float32Array(C);
  travelTimeSeconds.fill(Number.POSITIVE_INFINITY);

  if (
    C <= 0 ||
    N <= 0 ||
    input.centerCityIndex < 0 ||
    input.centerCityIndex >= C
  ) {
    return {
      travelTimeSeconds,
      isochroneLineVerticesEcef: new Float32Array(0),
      isochroneLineIndices: new Uint32Array(0),
      isochroneLevelByVertex: new Uint8Array(0),
    };
  }

  const dirs = new Float64Array(C * 3);
  for (let c = 0; c < C; c += 1) {
    const cx = input.cityNedToEcef[c * 16 + 12];
    const cy = input.cityNedToEcef[c * 16 + 13];
    const cz = input.cityNedToEcef[c * 16 + 14];
    const len = Math.hypot(cx, cy, cz) || 1;
    dirs[c * 3 + 0] = cx / len;
    dirs[c * 3 + 1] = cy / len;
    dirs[c * 3 + 2] = cz / len;
  }

  const adj: { nb: number; dt: number }[][] = Array.from(
    { length: C },
    () => [],
  );
  const rowOff = input.yearIndex * input.modeCount;
  for (let e = 0; e < input.edgeOriginIndexes.length; e += 1) {
    if (
      input.year < input.edgeYearBegins[e] ||
      input.year > input.edgeYearEnds[e]
    ) {
      continue;
    }
    const o = input.edgeOriginIndexes[e];
    const d = input.edgeDestIndexes[e];
    const m = input.edgeModeDenseIndexes[e];
    if (o < 0 || o >= C || d < 0 || d >= C || o === d) continue;
    const speed = input.modeSpeedMps[rowOff + m] ?? -1;
    if (speed <= 0) continue;
    const dot = Math.max(
      -1,
      Math.min(
        1,
        dirs[o * 3 + 0] * dirs[d * 3 + 0] +
          dirs[o * 3 + 1] * dirs[d * 3 + 1] +
          dirs[o * 3 + 2] * dirs[d * 3 + 2],
      ),
    );
    const dt = (Math.acos(dot) * R) / speed;
    adj[o].push({ nb: d, dt });
    adj[d].push({ nb: o, dt });
  }

  // Dijkstra (O(C^2) simple scan, fast for C <= 2000)
  const visited = new Uint8Array(C);
  travelTimeSeconds[input.centerCityIndex] = 0;
  const roadSpd = Math.max(1e-3, input.roadSpeedMps);

  for (let iter = 0; iter < C; iter += 1) {
    let u = -1;
    let best = Number.POSITIVE_INFINITY;
    for (let c = 0; c < C; c += 1) {
      if (!visited[c] && travelTimeSeconds[c] < best) {
        best = travelTimeSeconds[c];
        u = c;
      }
    }
    if (u < 0) break;
    visited[u] = 1;

    for (const { nb, dt } of adj[u]) {
      const alt = best + dt;
      if (alt < travelTimeSeconds[nb]) {
        travelTimeSeconds[nb] = alt;
      }
    }
    // Implicit road connection to all other cities
    for (let v = 0; v < C; v += 1) {
      if (visited[v]) continue;
      const dot = Math.max(
        -1,
        Math.min(
          1,
          dirs[u * 3 + 0] * dirs[v * 3 + 0] +
            dirs[u * 3 + 1] * dirs[v * 3 + 1] +
            dirs[u * 3 + 2] * dirs[v * 3 + 2],
        ),
      );
      const alt = best + (Math.acos(dot) * R) / roadSpd;
      if (alt < travelTimeSeconds[v]) {
        travelTimeSeconds[v] = alt;
      }
    }
  }

  const thresholds = input.thresholdsSeconds ?? [3600, 7200, 14400];
  const vMax = Math.max(1e-3, input.vMaxMps);
  const verts: number[] = [];
  const indices: number[] = [];
  const levels: number[] = [];

  for (let lvl = 0; lvl < thresholds.length; lvl += 1) {
    const T = thresholds[lvl];
    for (let c = 0; c < C; c += 1) {
      const tc = travelTimeSeconds[c];
      if (!Number.isFinite(tc) || tc >= T) continue;
      const remTime = T - tc;
      const tTarget = remTime * vMax;

      const mb = c * 16;
      const ox = input.cityNedToEcef[mb + 12];
      const oy = input.cityNedToEcef[mb + 13];
      const oz = input.cityNedToEcef[mb + 14];

      const ringIdx: number[] = new Array(N).fill(-1);
      for (let r = 0; r < N; r += 1) {
        const rayBase = (c * N + r) * 4;
        const dx = input.coneFinalEcef[rayBase + 0] - ox;
        const dy = input.coneFinalEcef[rayBase + 1] - oy;
        const dz = input.coneFinalEcef[rayBase + 2] - oz;
        const tRim = Math.hypot(dx, dy, dz);
        if (tRim <= 1e-3 || tTarget > tRim) continue;
        const frac = tTarget / tRim;
        const vIdx = verts.length / 3;
        verts.push(ox + dx * frac, oy + dy * frac, oz + dz * frac);
        levels.push(lvl);
        ringIdx[r] = vIdx;
      }

      for (let r = 0; r < N; r += 1) {
        const a = ringIdx[r];
        const b = ringIdx[(r + 1) % N];
        if (a >= 0 && b >= 0) {
          indices.push(a, b);
        }
      }
    }
  }

  return {
    travelTimeSeconds,
    isochroneLineVerticesEcef: new Float32Array(verts),
    isochroneLineIndices: new Uint32Array(indices),
    isochroneLevelByVertex: new Uint8Array(levels),
  };
}
