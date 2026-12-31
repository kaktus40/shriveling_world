/**
 * @module src/compute/generators/time-space-anamorphosis-azimuthal/generator
 * CPU generator for `REQ-GEN-029` (`time-space-anamorphosis-azimuthal`):
 * city-centered azimuthal ETG anamorphosis variant (`variantGroup: "anamorphosis"`).
 * Keeps the pole city and `SMax`-connected cities fixed, radially stretches
 * unpinned cities along their great-circle bearing from the pole toward their
 * shortest-path ETG travel distance, and recomputes directional cone slopes
 * `alpha'(i, theta)` to preserve 3D ETG segment lengths.
 */

import {
  buildStaticCityMatrices,
  EARTH_RADIUS_METERS,
} from "../static-city-matrices/generator.js";
import type {
  TimeSpaceAnamorphosisInput,
  TimeSpaceAnamorphosisResult,
} from "../time-space-anamorphosis/generator.js";

const TWO_PI = Math.PI * 2;
const MAX_ALPHA_RAD = (89.8 * Math.PI) / 180;
const MIN_COS_ALPHA = Math.cos(MAX_ALPHA_RAD);

export interface AzimuthalAnamorphosisInput extends TimeSpaceAnamorphosisInput {
  readonly centerCityIndex?: number;
}

function normalizeAzimuth(az: number): number {
  const m = az % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

/**
 * Computes city-centered azimuthal ETG anamorphosis and directional cone slopes.
 */
export function computeAzimuthalTimeSpaceAnamorphosis(
  input: AzimuthalAnamorphosisInput,
): TimeSpaceAnamorphosisResult {
  const C = input.cityCount;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const lambda = Math.max(0, Math.min(1, input.anamorphosisPercent / 100));
  const pole = Math.max(0, Math.min(C - 1, input.centerCityIndex ?? 0));
  const pinnedMask = new Uint8Array(C);
  const cityDisplacementMeters = new Float32Array(C);

  const origMatrices = new Float64Array(C * 16);
  for (let i = 0; i < C * 16; i += 1) {
    origMatrices[i] = input.cityNedToEcef[i] ?? 0;
  }

  const rowOff = input.yearIndex * input.modeCount;
  const vMax = Math.max(1e-6, input.vMaxMps);
  const linksByCity: { nb: number; m: number; speed: number }[][] = Array.from(
    { length: C },
    () => [],
  );

  pinnedMask[pole] = 1;
  const edgeCount = input.edgeOriginIndexes.length;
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
      linksByCity[o].push({ nb: d, m, speed });
      linksByCity[d].push({ nb: o, m, speed });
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

  const origDirs = new Float64Array(C * 3);
  for (let c = 0; c < C; c += 1) {
    const sx = origMatrices[c * 16 + 12];
    const sy = origMatrices[c * 16 + 13];
    const sz = origMatrices[c * 16 + 14];
    const len = Math.hypot(sx, sy, sz) || 1;
    origDirs[c * 3 + 0] = sx / len;
    origDirs[c * 3 + 1] = sy / len;
    origDirs[c * 3 + 2] = sz / len;
  }

  // Dijkstra shortest travel time (seconds) from pole over active terrestrial edges
  const distTimeSec = new Float64Array(C).fill(Number.POSITIVE_INFINITY);
  const visited = new Uint8Array(C);
  distTimeSec[pole] = 0;

  for (let step = 0; step < C; step += 1) {
    let u = -1;
    let best = Number.POSITIVE_INFINITY;
    for (let c = 0; c < C; c += 1) {
      if (visited[c] === 0 && distTimeSec[c] < best) {
        best = distTimeSec[c];
        u = c;
      }
    }
    if (u < 0 || !Number.isFinite(best)) break;
    visited[u] = 1;
    for (const edge of linksByCity[u]) {
      const dot = Math.max(
        -1,
        Math.min(
          1,
          origDirs[u * 3 + 0] * origDirs[edge.nb * 3 + 0] +
            origDirs[u * 3 + 1] * origDirs[edge.nb * 3 + 1] +
            origDirs[u * 3 + 2] * origDirs[edge.nb * 3 + 2],
        ),
      );
      const edgeDistM = Math.acos(dot) * R;
      const cand = best + edgeDistM / Math.max(1e-3, edge.speed);
      if (cand < distTimeSec[edge.nb]) {
        distTimeSec[edge.nb] = cand;
      }
    }
  }

  const px = origDirs[pole * 3 + 0];
  const py = origDirs[pole * 3 + 1];
  const pz = origDirs[pole * 3 + 2];
  const blendedLonLat = new Float32Array(C * 2);
  let movedCityCount = 0;
  let maxDisplacementMeters = 0;

  for (let c = 0; c < C; c += 1) {
    const ox = origDirs[c * 3 + 0];
    const oy = origDirs[c * 3 + 1];
    const oz = origDirs[c * 3 + 2];
    let ux = ox;
    let uy = oy;
    let uz = oz;

    if (pinnedMask[c] === 0 && Number.isFinite(distTimeSec[c])) {
      const dotP = Math.max(-1, Math.min(1, px * ox + py * oy + pz * oz));
      const origTheta = Math.acos(dotP);
      if (origTheta > 1e-6) {
        const targetTheta = Math.min(
          Math.PI * 0.85,
          (distTimeSec[c] * vMax) / R,
        );
        const effTheta = origTheta + lambda * (targetTheta - origTheta);
        let tx = ox - dotP * px;
        let ty = oy - dotP * py;
        let tz = oz - dotP * pz;
        const tLen = Math.hypot(tx, ty, tz) || 1;
        tx /= tLen;
        ty /= tLen;
        tz /= tLen;
        ux = px * Math.cos(effTheta) + tx * Math.sin(effTheta);
        uy = py * Math.cos(effTheta) + ty * Math.sin(effTheta);
        uz = pz * Math.cos(effTheta) + tz * Math.sin(effTheta);
      }
    }

    const disp =
      pinnedMask[c] === 1
        ? 0
        : Math.acos(Math.max(-1, Math.min(1, ox * ux + oy * uy + oz * uz))) * R;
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

  const linkSamples: { azRad: number; newAlphaRad: number }[][] = Array.from(
    { length: C },
    () => [],
  );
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
      const tx = jx - nDot * ux;
      const ty = jy - nDot * uy;
      const tz = jz - nDot * uz;
      const azRad = normalizeAzimuth(
        Math.atan2(ex * tx + ey * ty + ez * tz, nx * tx + ny * ty + nz * tz),
      );
      linkSamples[i].push({ azRad, newAlphaRad: Math.acos(cosNew) });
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
