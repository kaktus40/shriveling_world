/**
 * @module src/compute/generators/time-space-anamorphosis/generator
 * CPU generator for `REQ-GEN-028` (`time-space-anamorphosis`):
 * computes an ETG-preserving MDS + Shriveling hybrid deformation:
 * - cities connected to the fastest mode (`SMax`) remain pinned (`0` displacement),
 * - unpinned cities undergo MDS displacement toward their ETG travel-time distances,
 * - directional cone slopes `alpha'(i, theta)` are recomputed from
 *   `cos(alpha') = clamp((d'_ij / d_ij) * cos(alpha_ij), cos(89.8 deg), 1)`
 *   so 3D segment lengths remain proportional to travel durations.
 */

import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../static-city-matrices/generator.js";

const TWO_PI = Math.PI * 2;
const MAX_ALPHA_RAD = (89.8 * Math.PI) / 180;
const MIN_COS_ALPHA = Math.cos(MAX_ALPHA_RAD);

export interface TimeSpaceAnamorphosisInput {
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly edgeOriginIndexes: Uint32Array | Int32Array;
  readonly edgeDestIndexes: Uint32Array | Int32Array;
  readonly edgeModeDenseIndexes: Uint8Array | Uint32Array;
  readonly edgeYearBegins: Int32Array;
  readonly edgeYearEnds: Int32Array;
  readonly modeTerrestrialFlags: Uint8Array;
  readonly modeAlpha: Float32Array;
  readonly modeSpeedMps: Float32Array;
  readonly vMaxMps: number;
  readonly roadAlpha: number;
  readonly modeCount: number;
  readonly year: number;
  readonly yearIndex: number;
  readonly anamorphosisPercent: number;
  readonly earthRadiusMeters?: number;
}

export interface TimeSpaceAnamorphosisResult {
  readonly deformedCityNedToEcef: Float64Array;
  readonly pinnedMask: Uint8Array;
  readonly cityDisplacementMeters: Float32Array;
  readonly movedCityCount: number;
  readonly maxDisplacementMeters: number;
  readonly cityEffectiveAlphaByAzimuth?: (
    cityIndex: number,
    azimuthRad: number,
  ) => number;
}

interface LinkSample {
  readonly neighbor: number;
  readonly azRad: number;
  readonly origDistMeters: number;
  readonly newDistMeters: number;
  readonly origAlphaRad: number;
  readonly newAlphaRad: number;
}

function normalizeAzimuth(az: number): number {
  const m = az % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

/**
 * Computes ETG-preserving MDS city displacements and directional cone slopes.
 */
export function computeTimeSpaceAnamorphosis(
  input: TimeSpaceAnamorphosisInput,
): TimeSpaceAnamorphosisResult {
  const C = input.cityCount;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const lambda = Math.max(0, Math.min(1, input.anamorphosisPercent / 100));
  const pinnedMask = new Uint8Array(C);
  const cityDisplacementMeters = new Float32Array(C);

  const origMatrices = new Float64Array(C * 16);
  for (let i = 0; i < C * 16; i += 1) {
    origMatrices[i] = input.cityNedToEcef[i] ?? 0;
  }

  // 1. Identify pinned cities (connected to SMax in the active year)
  const edgeCount = input.edgeOriginIndexes.length;
  const rowOff = input.yearIndex * input.modeCount;
  const vMax = Math.max(1e-6, input.vMaxMps);
  const linksByCity: { nb: number; m: number }[][] = Array.from(
    { length: C },
    () => [],
  );

  for (let e = 0; e < edgeCount; e += 1) {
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
    const alpha = input.modeAlpha[rowOff + m] ?? -1;
    const speed = input.modeSpeedMps[rowOff + m] ?? -1;
    if (alpha < 0 || speed <= 0) continue;

    if (speed >= vMax * 0.999) {
      pinnedMask[o] = 1;
      pinnedMask[d] = 1;
    }
    if (input.modeTerrestrialFlags[m] === 1) {
      linksByCity[o].push({ nb: d, m });
      linksByCity[d].push({ nb: o, m });
    }
  }

  let unpinnedCount = 0;
  for (let c = 0; c < C; c += 1) {
    if (pinnedMask[c] === 0) unpinnedCount += 1;
  }

  if (lambda <= 0 || unpinnedCount === 0 || C < 2) {
    return {
      deformedCityNedToEcef: origMatrices,
      pinnedMask,
      cityDisplacementMeters,
      movedCityCount: 0,
      maxDisplacementMeters: 0,
      cityEffectiveAlphaByAzimuth: () => input.roadAlpha,
    };
  }

  // 2. Build unit ECEF directions for all cities
  const origDirs = new Float64Array(C * 3);
  const curDirs = new Float64Array(C * 3);
  for (let c = 0; c < C; c += 1) {
    const sx = origMatrices[c * 16 + 12];
    const sy = origMatrices[c * 16 + 13];
    const sz = origMatrices[c * 16 + 14];
    const len = Math.hypot(sx, sy, sz) || 1;
    origDirs[c * 3 + 0] = sx / len;
    origDirs[c * 3 + 1] = sy / len;
    origDirs[c * 3 + 2] = sz / len;
    curDirs[c * 3 + 0] = sx / len;
    curDirs[c * 3 + 1] = sy / len;
    curDirs[c * 3 + 2] = sz / len;
  }

  // 3. Spherical damped MDS stress-majorization on unpinned cities
  const ITERS = 40;
  const STEP = 0.25;
  for (let it = 0; it < ITERS; it += 1) {
    for (let i = 0; i < C; i += 1) {
      if (pinnedMask[i] === 1 || linksByCity[i].length === 0) continue;
      const ix = curDirs[i * 3 + 0];
      const iy = curDirs[i * 3 + 1];
      const iz = curDirs[i * 3 + 2];

      let gx = 0;
      let gy = 0;
      let gz = 0;
      let wSum = 0;

      for (const { nb: j, m } of linksByCity[i]) {
        const jx = curDirs[j * 3 + 0];
        const jy = curDirs[j * 3 + 1];
        const jz = curDirs[j * 3 + 2];

        const oDot = Math.max(
          -1,
          Math.min(
            1,
            origDirs[i * 3 + 0] * origDirs[j * 3 + 0] +
              origDirs[i * 3 + 1] * origDirs[j * 3 + 1] +
              origDirs[i * 3 + 2] * origDirs[j * 3 + 2],
          ),
        );
        const origTheta = Math.acos(oDot);
        if (origTheta < 1e-6) continue;

        const speed = input.modeSpeedMps[rowOff + m] ?? vMax;
        const ratio = Math.max(1, vMax / Math.max(1e-3, speed));
        const targetTheta = Math.min(Math.PI * 0.85, origTheta * ratio);

        const cDot = Math.max(-1, Math.min(1, ix * jx + iy * jy + iz * jz));
        const curTheta = Math.acos(cDot);
        if (curTheta < 1e-6) continue;

        // Tangent direction from j -> i on the sphere
        let tx = ix - cDot * jx;
        let ty = iy - cDot * jy;
        let tz = iz - cDot * jz;
        const tLen = Math.hypot(tx, ty, tz) || 1;
        tx /= tLen;
        ty /= tLen;
        tz /= tLen;

        // Desired unit direction for i at targetTheta from j
        const cosT = Math.cos(targetTheta);
        const sinT = Math.sin(targetTheta);
        const desiredX = jx * cosT + tx * sinT;
        const desiredY = jy * cosT + ty * sinT;
        const desiredZ = jz * cosT + tz * sinT;

        gx += desiredX - ix;
        gy += desiredY - iy;
        gz += desiredZ - iz;
        wSum += 1;
      }

      if (wSum > 0) {
        const nx = ix + (STEP * gx) / wSum;
        const ny = iy + (STEP * gy) / wSum;
        const nz = iz + (STEP * gz) / wSum;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        curDirs[i * 3 + 0] = nx / nLen;
        curDirs[i * 3 + 1] = ny / nLen;
        curDirs[i * 3 + 2] = nz / nLen;
      }
    }
  }

  // 4. Blend by lambda = anamorphosisPercent / 100 and rebuild NED->ECEF matrices
  const blendedLonLat = new Float32Array(C * 2);
  let movedCityCount = 0;
  let maxDisplacementMeters = 0;

  for (let c = 0; c < C; c += 1) {
    const ox = origDirs[c * 3 + 0];
    const oy = origDirs[c * 3 + 1];
    const oz = origDirs[c * 3 + 2];
    const bx = ox + lambda * (curDirs[c * 3 + 0] - ox);
    const by = oy + lambda * (curDirs[c * 3 + 1] - oy);
    const bz = oz + lambda * (curDirs[c * 3 + 2] - oz);
    const bLen = Math.hypot(bx, by, bz) || 1;
    const ux = bx / bLen;
    const uy = by / bLen;
    const uz = bz / bLen;

    const dot = Math.max(-1, Math.min(1, ox * ux + oy * uy + oz * uz));
    const disp = Math.acos(dot) * R;
    cityDisplacementMeters[c] = disp;
    if (disp > 1) {
      movedCityCount += 1;
      if (disp > maxDisplacementMeters) maxDisplacementMeters = disp;
    }
    blendedLonLat[c * 2 + 0] = Math.atan2(uy, ux);
    blendedLonLat[c * 2 + 1] = Math.asin(Math.max(-1, Math.min(1, uz)));
  }

  const deformedCityNedToEcef = buildStaticCityMatrices(blendedLonLat, R);
  for (let c = 0; c < C; c += 1) {
    if (pinnedMask[c] === 1) {
      cityDisplacementMeters[c] = 0;
      deformedCityNedToEcef.set(
        origMatrices.subarray(c * 16, c * 16 + 16),
        c * 16,
      );
    }
  }

  // 5. Precompute directional ETG-preserving alpha'(i, theta) samples per city
  const linkSamples: LinkSample[][] = Array.from({ length: C }, () => []);
  for (let i = 0; i < C; i += 1) {
    const matBase = i * 16;
    const nx = deformedCityNedToEcef[matBase + 0];
    const ny = deformedCityNedToEcef[matBase + 1];
    const nz = deformedCityNedToEcef[matBase + 2];
    const ex = deformedCityNedToEcef[matBase + 4];
    const ey = deformedCityNedToEcef[matBase + 5];
    const ez = deformedCityNedToEcef[matBase + 6];

    const ux =
      Math.cos(blendedLonLat[i * 2 + 1]) * Math.cos(blendedLonLat[i * 2 + 0]);
    const uy =
      Math.cos(blendedLonLat[i * 2 + 1]) * Math.sin(blendedLonLat[i * 2 + 0]);
    const uz = Math.sin(blendedLonLat[i * 2 + 1]);

    for (const { nb: j, m } of linksByCity[i]) {
      const oDot = Math.max(
        -1,
        Math.min(
          1,
          origDirs[i * 3 + 0] * origDirs[j * 3 + 0] +
            origDirs[i * 3 + 1] * origDirs[j * 3 + 1] +
            origDirs[i * 3 + 2] * origDirs[j * 3 + 2],
        ),
      );
      const origDistMeters = Math.acos(oDot) * R;
      if (origDistMeters < 1) continue;

      const jx =
        Math.cos(blendedLonLat[j * 2 + 1]) * Math.cos(blendedLonLat[j * 2 + 0]);
      const jy =
        Math.cos(blendedLonLat[j * 2 + 1]) * Math.sin(blendedLonLat[j * 2 + 0]);
      const jz = Math.sin(blendedLonLat[j * 2 + 1]);
      const nDot = Math.max(-1, Math.min(1, ux * jx + uy * jy + uz * jz));
      const newDistMeters = Math.acos(nDot) * R;

      const origAlpha = input.modeAlpha[rowOff + m] ?? input.roadAlpha;
      const clampedOrigAlpha = origAlpha >= 0 ? origAlpha : input.roadAlpha;
      const cosNew = Math.max(
        MIN_COS_ALPHA,
        Math.min(
          1,
          (newDistMeters / origDistMeters) * Math.cos(clampedOrigAlpha),
        ),
      );
      const newAlphaRad = Math.acos(cosNew);

      const tx = jx - nDot * ux;
      const ty = jy - nDot * uy;
      const tz = jz - nDot * uz;
      const azRad = normalizeAzimuth(
        Math.atan2(ex * tx + ey * ty + ez * tz, nx * tx + ny * ty + nz * tz),
      );
      linkSamples[i].push({
        neighbor: j,
        azRad,
        origDistMeters,
        newDistMeters,
        origAlphaRad: clampedOrigAlpha,
        newAlphaRad,
      });
    }
    linkSamples[i].sort((a, b) => a.azRad - b.azRad);
  }

  const cityEffectiveAlphaByAzimuth = (
    cityIndex: number,
    azimuthRad: number,
  ): number => {
    const samples = linkSamples[cityIndex];
    if (!samples || samples.length === 0) return input.roadAlpha;
    if (samples.length === 1) return samples[0].newAlphaRad;
    const az = normalizeAzimuth(azimuthRad);
    let inf = samples[samples.length - 1];
    let sup = samples[0];
    for (let k = 0; k < samples.length; k += 1) {
      if (samples[k].azRad <= az) inf = samples[k];
      if (samples[k].azRad > az) {
        sup = samples[k];
        break;
      }
    }
    const span = normalizeAzimuth(sup.azRad - inf.azRad);
    if (span < 1e-6) return inf.newAlphaRad;
    const t = normalizeAzimuth(az - inf.azRad) / span;
    const s = t * t * (3 - 2 * t);
    return inf.newAlphaRad + s * (sup.newAlphaRad - inf.newAlphaRad);
  };

  return {
    deformedCityNedToEcef,
    pinnedMask,
    cityDisplacementMeters,
    movedCityCount,
    maxDisplacementMeters,
    cityEffectiveAlphaByAzimuth,
  };
}
