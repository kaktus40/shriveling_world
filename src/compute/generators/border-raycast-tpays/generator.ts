/**
 * @module src/compute/generators/border-raycast-tpays/generator
 * CPU/oracle implementation for `border-raycast-tpays` (`REQ-GEN-012`):
 * computes great-circle ray intersections against each city's containing
 * country contour at fixed `N = 360` (1° steps, `dataset` scope).
 */

import { TPAYS_AZIMUTH_SAMPLE_COUNT } from "../../../contracts/index.js";
import type { ContourMeta } from "../../../geometry/spherical.js";

/** Input payload for `computeBorderRaycastTpays`. */
export interface BorderRaycastTpaysInput {
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly cityContourIndex: Int32Array;
  readonly contourPoints: Float32Array | Float64Array;
  readonly contourMeta: readonly ContourMeta[];
}

/** Output of `computeBorderRaycastTpays`. */
export interface BorderRaycastTpaysResult {
  readonly cityCount: number;
  readonly degreeSamples: number;
  readonly tPaysRadians: Float32Array;
}

const TWO_PI = Math.PI * 2;
const EPS = 1e-12;

/**
 * Raycasts great-circle planes for all `(city, degree in 0..359)` against the
 * city's country contour, returning `+Infinity` when no forward intersection exists.
 */
export function computeBorderRaycastTpays(
  input: BorderRaycastTpaysInput,
): BorderRaycastTpaysResult {
  const N = TPAYS_AZIMUTH_SAMPLE_COUNT;
  const tPaysRadians = new Float32Array(input.cityCount * N);
  tPaysRadians.fill(Number.POSITIVE_INFINITY);

  for (let c = 0; c < input.cityCount; c += 1) {
    const contourIdx = input.cityContourIndex[c];
    if (contourIdx < 0 || contourIdx >= input.contourMeta.length) {
      continue;
    }
    const meta = input.contourMeta[contourIdx];
    if (meta.size < 2) {
      continue;
    }

    const base = c * 16;
    const nx = input.cityNedToEcef[base + 0];
    const ny = input.cityNedToEcef[base + 1];
    const nz = input.cityNedToEcef[base + 2];
    const ex = input.cityNedToEcef[base + 4];
    const ey = input.cityNedToEcef[base + 5];
    const ez = input.cityNedToEcef[base + 6];
    const sx = input.cityNedToEcef[base + 12];
    const sy = input.cityNedToEcef[base + 13];
    const sz = input.cityNedToEcef[base + 14];
    const sLen = Math.hypot(sx, sy, sz) || 1;
    const ux = sx / sLen;
    const uy = sy / sLen;
    const uz = sz / sLen;

    const outBase = c * N;
    for (let d = 0; d < N; d += 1) {
      const theta = (d * TWO_PI) / N;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const dirX = cosT * nx + sinT * ex;
      const dirY = cosT * ny + sinT * ey;
      const dirZ = cosT * nz + sinT * ez;

      const gx = uy * dirZ - uz * dirY;
      const gy = uz * dirX - ux * dirZ;
      const gz = ux * dirY - uy * dirX;
      const gLen = Math.hypot(gx, gy, gz);
      if (gLen <= EPS) {
        continue;
      }
      const ngX = gx / gLen;
      const ngY = gy / gLen;
      const ngZ = gz / gLen;

      let minAngle = Number.POSITIVE_INFINITY;
      for (let e = 0; e < meta.size; e += 1) {
        const iA = (meta.offset + e) * 4;
        const iB = (meta.offset + ((e + 1) % meta.size)) * 4;
        const ax = input.contourPoints[iA + 0];
        const ay = input.contourPoints[iA + 1];
        const az = input.contourPoints[iA + 2];
        const bx = input.contourPoints[iB + 0];
        const by = input.contourPoints[iB + 1];
        const bz = input.contourPoints[iB + 2];

        const abX = bx - ax;
        const abY = by - ay;
        const abZ = bz - az;
        const denom = abX * ngX + abY * ngY + abZ * ngZ;
        if (Math.abs(denom) <= EPS) {
          continue;
        }
        const k = -(ax * ngX + ay * ngY + az * ngZ) / denom;
        if (k < -1e-6 || k > 1 + 1e-6) {
          continue;
        }
        const px = ax + k * abX;
        const py = ay + k * abY;
        const pz = az + k * abZ;
        const pLen = Math.hypot(px, py, pz);
        if (pLen <= EPS) {
          continue;
        }
        const ipx = px / pLen;
        const ipy = py / pLen;
        const ipz = pz / pLen;

        if (ipx * dirX + ipy * dirY + ipz * dirZ <= 0) {
          continue;
        }
        const cx = uy * ipz - uz * ipy;
        const cy = uz * ipx - ux * ipz;
        const cz = ux * ipy - uy * ipx;
        const dot = Math.max(-1, Math.min(1, ux * ipx + uy * ipy + uz * ipz));
        const angle = Math.atan2(Math.hypot(cx, cy, cz), dot);
        if (angle < minAngle) {
          minAngle = angle;
        }
      }

      tPaysRadians[outBase + d] = minAngle;
    }
  }

  return {
    cityCount: input.cityCount,
    degreeSamples: N,
    tPaysRadians,
  };
}

/** Subsamples `tPaysRadians[C * 360]` for a given `coneSectorCount` (`N | 360`). */
export function sampleTpaysAtN(
  tPaysRadians: Float32Array,
  cityIndex: number,
  rayIndex: number,
  coneSectorCount: number,
): number {
  const stride = TPAYS_AZIMUTH_SAMPLE_COUNT / coneSectorCount;
  const degIndex = Math.floor(rayIndex * stride) % TPAYS_AZIMUTH_SAMPLE_COUNT;
  return tPaysRadians[cityIndex * TPAYS_AZIMUTH_SAMPLE_COUNT + degIndex];
}

/**
 * Continuously interpolates `tPaysRadians` at an arbitrary azimuth `thetaRadians`
 * to avoid 1-degree quantization steps ("crans") on outer border cones.
 */
export function sampleTpaysContinuous(
  tPaysRadians: Float32Array,
  cityIndex: number,
  thetaRadians: number,
): number {
  const twoPi = Math.PI * 2;
  const norm = ((thetaRadians % twoPi) + twoPi) % twoPi;
  const fIdx = (norm / twoPi) * TPAYS_AZIMUTH_SAMPLE_COUNT;
  const i0 = Math.floor(fIdx) % TPAYS_AZIMUTH_SAMPLE_COUNT;
  const i1 = (i0 + 1) % TPAYS_AZIMUTH_SAMPLE_COUNT;
  const frac = fIdx - Math.floor(fIdx);
  const base = cityIndex * TPAYS_AZIMUTH_SAMPLE_COUNT;
  const v0 = tPaysRadians[base + i0];
  const v1 = tPaysRadians[base + i1];
  if (!Number.isFinite(v0) || !Number.isFinite(v1)) {
    return Number.isFinite(v0) ? v0 : v1;
  }
  return v0 + (v1 - v0) * frac;
}
