/**
 * @module src/compute/generators/cone-seam-stitch/generator
 * CPU generator for `REQ-GEN-026` (`cone-seam-stitch`):
 * detects adjacent cone rays that hit different neighbor cones or borders,
 * binary-searches the exact 3D triple-junction vertex `P*`, and splits the
 * boundary triangle so neighboring cones share identical 3D corner vertices.
 */

import type { ConeRestrictionMode } from "../../../contracts/index.js";
import { sampleTpaysContinuous } from "../border-raycast-tpays/generator.js";
import { mollerTrumboreIntersect } from "../cone-intersections-exhaustive/generator.js";
import { normalizeAzimuth2Pi } from "../cone-length-knn-base/generator.js";
import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Input payload for `computeConeSeamStitch`. */
export interface ConeSeamStitchInput {
  readonly cityCount: number;
  readonly azimuthSampleCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly rawConeRimEcef: Float32Array;
  readonly coneAlphaByRay: Float32Array;
  readonly coneModeIndexByRay: Uint8Array;
  readonly coneFinalEcef: Float32Array;
  readonly coneUvs: Float32Array;
  readonly baseIndexBuffer: Uint32Array;
  readonly knnSelectedBySector: Int32Array;
  readonly neighborLimit: number;
  readonly kSelectedNeighbor: number;
  readonly tPaysRadians: Float32Array;
  readonly coneRestrictionMode: ConeRestrictionMode;
  readonly ignoreSteeperEngulfed?: boolean;
  readonly coneHitTargetIds?: Int32Array;
  readonly earthRadiusMeters?: number;
}

/** Output of `computeConeSeamStitch`. */
export interface ConeSeamStitchResult {
  readonly vertexCount: number;
  readonly positionsEcef: Float32Array;
  readonly uvs: Float32Array;
  readonly modeIndexByVertex: Uint8Array;
  readonly indexBuffer: Uint32Array;
}

const TWO_PI = Math.PI * 2;
const HALF_PI = Math.PI / 2;

function evalRayWinner(
  cityIndex: number,
  theta: number,
  alpha: number,
  tRaw: number,
  N: number,
  R: number,
  input: ConeSeamStitchInput,
): { tEff: number; targetId: number } {
  const matBase = cityIndex * 16;
  const ox = input.cityNedToEcef[matBase + 12];
  const oy = input.cityNedToEcef[matBase + 13];
  const oz = input.cityNedToEcef[matBase + 14];

  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);
  const vx = cosA * Math.cos(theta);
  const vy = cosA * Math.sin(theta);
  const vz = sinA;
  const dx =
    input.cityNedToEcef[matBase + 0] * vx +
    input.cityNedToEcef[matBase + 4] * vy +
    input.cityNedToEcef[matBase + 8] * vz;
  const dy =
    input.cityNedToEcef[matBase + 1] * vx +
    input.cityNedToEcef[matBase + 5] * vy +
    input.cityNedToEcef[matBase + 9] * vz;
  const dz =
    input.cityNedToEcef[matBase + 2] * vx +
    input.cityNedToEcef[matBase + 6] * vy +
    input.cityNedToEcef[matBase + 10] * vz;

  let bestT = tRaw;
  let targetId = -1; // -1 = raw, -2 = border, >= 0 = neighbor city

  const useBorder =
    input.coneRestrictionMode === "countries-only" ||
    input.coneRestrictionMode === "countries-and-cones";
  if (useBorder) {
    const tPays = sampleTpaysContinuous(input.tPaysRadians, cityIndex, theta);
    if (Number.isFinite(tPays) && tPays < HALF_PI + alpha) {
      const vi = (R * Math.sin(tPays)) / Math.cos(tPays - alpha);
      if (vi < bestT) {
        bestT = vi;
        targetId = -2;
      }
    }
  }

  const useCones =
    input.coneRestrictionMode === "cones-only" ||
    input.coneRestrictionMode === "countries-and-cones";
  if (useCones) {
    const kMax = Math.min(input.neighborLimit, input.kSelectedNeighbor);
    const knnBase = cityIndex * input.neighborLimit;
    for (let k = 0; k < kMax; k += 1) {
      const nb = input.knnSelectedBySector[knnBase + k];
      if (nb < 0 || nb === cityIndex) continue;
      const nbMat = nb * 16;
      const v0x = input.cityNedToEcef[nbMat + 12];
      const v0y = input.cityNedToEcef[nbMat + 13];
      const v0z = input.cityNedToEcef[nbMat + 14];
      const nbx = input.cityNedToEcef[nbMat + 0];
      const nby = input.cityNedToEcef[nbMat + 1];
      const nbz = input.cityNedToEcef[nbMat + 2];
      const ebx = input.cityNedToEcef[nbMat + 4];
      const eby = input.cityNedToEcef[nbMat + 5];
      const ebz = input.cityNedToEcef[nbMat + 6];

      const nbRimBase = nb * N;
      const r0Idx = nbRimBase * 4;
      const coneL = Math.hypot(
        input.rawConeRimEcef[r0Idx + 0] - v0x,
        input.rawConeRimEcef[r0Idx + 1] - v0y,
        input.rawConeRimEcef[r0Idx + 2] - v0z,
      );
      const l2 = coneL * coneL * 1.0001;
      const wX = ox - v0x;
      const wY = oy - v0y;
      const wZ = oz - v0z;
      const wN = wX * nbx + wY * nby + wZ * nbz;
      const wE = wX * ebx + wY * eby + wZ * ebz;
      const dN = dx * nbx + dy * nby + dz * nbz;
      const dE = dx * ebx + dy * eby + dz * ebz;
      const a2 = dN * dN + dE * dE;
      const b2 = 2 * (wN * dN + wE * dE);
      const c2 = wN * wN + wE * wE - l2;

      let tEnter = 0;
      let tExit = coneL;
      if (a2 > 1e-12) {
        const disc = b2 * b2 - 4 * a2 * c2;
        if (disc < 0) continue;
        const sqrtD = Math.sqrt(disc);
        tEnter = Math.max(0, (-b2 - sqrtD) / (2 * a2));
        tExit = Math.min(coneL, (-b2 + sqrtD) / (2 * a2));
        if (tExit < tEnter) continue;
      }

      const aN = wN + tEnter * dN;
      const aE = wE + tEnter * dE;
      const bN = wN + tExit * dN;
      const bE = wE + tExit * dE;
      const fA =
        Math.floor((normalizeAzimuth2Pi(Math.atan2(aE, aN)) * N) / TWO_PI) % N;
      const fB =
        Math.floor((normalizeAzimuth2Pi(Math.atan2(bE, bN)) * N) / TWO_PI) % N;
      const cross2d = aN * bE - aE * bN;
      const startF = cross2d >= 0 ? (fA - 1 + N) % N : (fB - 1 + N) % N;
      const span =
        cross2d >= 0
          ? Math.min(N, ((fB - fA + N) % N) + 3)
          : Math.min(N, ((fA - fB + N) % N) + 3);

      for (let step = 0; step < span; step += 1) {
        const f = (startF + step) % N;
        if (
          input.ignoreSteeperEngulfed &&
          alpha + 1e-4 < input.coneAlphaByRay[nb * N + f]
        ) {
          continue;
        }
        const fNext = (f + 1) % N;
        const i1 = (nbRimBase + f) * 4;
        const i2 = (nbRimBase + fNext) * 4;
        const t = mollerTrumboreIntersect(
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          v0x,
          v0y,
          v0z,
          input.rawConeRimEcef[i1 + 0],
          input.rawConeRimEcef[i1 + 1],
          input.rawConeRimEcef[i1 + 2],
          input.rawConeRimEcef[i2 + 0],
          input.rawConeRimEcef[i2 + 1],
          input.rawConeRimEcef[i2 + 2],
        );
        if (t < bestT) {
          bestT = t;
          targetId = nb;
        }
      }
    }
  }

  return { tEff: bestT, targetId };
}

/**
 * Inserts exact 3D triple-junction seam vertices where adjacent cone rays
 * switch hit targets, eliminating triangular holes between cones.
 */
export function computeConeSeamStitch(
  input: ConeSeamStitchInput,
): ConeSeamStitchResult {
  const N = input.azimuthSampleCount;
  const C = input.cityCount;
  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const vertsPerCity = N + 1;
  const baseVertCount = C * vertsPerCity;

  const posList: number[] = [];
  const uvList: number[] = [];
  const modeList: number[] = [];

  for (let c = 0; c < C; c += 1) {
    const sx = input.cityNedToEcef[c * 16 + 12];
    const sy = input.cityNedToEcef[c * 16 + 13];
    const sz = input.cityNedToEcef[c * 16 + 14];
    const sLen = Math.hypot(sx, sy, sz) || 1;
    const sLon = Math.atan2(sy, sx);
    const sLat = Math.asin(Math.max(-1, Math.min(1, sz / sLen)));

    posList.push(sx, sy, sz);
    uvList.push(0.5 + sLon / TWO_PI, 0.5 - sLat / Math.PI);
    modeList.push(255);

    for (let r = 0; r < N; r += 1) {
      const rayIdx = c * N + r;
      posList.push(
        input.coneFinalEcef[rayIdx * 4 + 0],
        input.coneFinalEcef[rayIdx * 4 + 1],
        input.coneFinalEcef[rayIdx * 4 + 2],
      );
      uvList.push(input.coneUvs[rayIdx * 2 + 0], input.coneUvs[rayIdx * 2 + 1]);
      modeList.push(input.coneModeIndexByRay[rayIdx] ?? 255);
    }
  }

  const indices: number[] = [];
  const skipStitch = input.coneRestrictionMode === "raw";

  for (let c = 0; c < C; c += 1) {
    const baseV = c * vertsPerCity;
    const matBase = c * 16;
    const ox = input.cityNedToEcef[matBase + 12];
    const oy = input.cityNedToEcef[matBase + 13];
    const oz = input.cityNedToEcef[matBase + 14];

    const rayTargets = new Int32Array(N);
    const rayTEff = new Float64Array(N);
    const rayTRaw = new Float64Array(N);
    if (!skipStitch) {
      for (let r = 0; r < N; r += 1) {
        const rayIdx = c * N + r;
        const dx = input.rawConeRimEcef[rayIdx * 4 + 0] - ox;
        const dy = input.rawConeRimEcef[rayIdx * 4 + 1] - oy;
        const dz = input.rawConeRimEcef[rayIdx * 4 + 2] - oz;
        const tRaw = Math.hypot(dx, dy, dz) || 1;
        rayTRaw[r] = tRaw;
        const theta = (r * TWO_PI) / N;
        if (input.coneHitTargetIds) {
          rayTargets[r] = input.coneHitTargetIds[rayIdx] ?? -1;
          rayTEff[r] =
            Math.hypot(
              input.coneFinalEcef[rayIdx * 4 + 0] - ox,
              input.coneFinalEcef[rayIdx * 4 + 1] - oy,
              input.coneFinalEcef[rayIdx * 4 + 2] - oz,
            ) || tRaw;
        } else {
          const winner = evalRayWinner(
            c,
            theta,
            input.coneAlphaByRay[rayIdx],
            tRaw,
            N,
            R,
            input,
          );
          rayTargets[r] = winner.targetId;
          rayTEff[r] = winner.tEff;
        }
      }
    }

    for (let r = 0; r < N; r += 1) {
      const rNext = (r + 1) % N;
      const vApex = baseV;
      const v0 = baseV + 1 + r;
      const v1 = baseV + 1 + rNext;

      const isBorderStep =
        rayTargets[r] === -2 &&
        rayTargets[rNext] === -2 &&
        Math.abs(rayTEff[r] - rayTEff[rNext]) > R * 0.005;
      if (
        skipStitch ||
        rayTargets[r] === -1 ||
        rayTargets[rNext] === -1 ||
        (rayTargets[r] === rayTargets[rNext] && !isBorderStep)
      ) {
        indices.push(vApex, v0, v1);
        continue;
      }

      let lo = (r * TWO_PI) / N;
      let hi = ((r + 1) * TWO_PI) / N;
      const targetLo = rayTargets[r];
      const alphaMid =
        0.5 *
        (input.coneAlphaByRay[c * N + r] + input.coneAlphaByRay[c * N + rNext]);
      const tRawMid = 0.5 * (rayTRaw[r] + rayTRaw[rNext]);

      let bestMidT = tRawMid;
      let bestMidTheta = 0.5 * (lo + hi);
      if (isBorderStep) {
        const res = evalRayWinner(
          c,
          bestMidTheta,
          alphaMid,
          tRawMid,
          N,
          R,
          input,
        );
        bestMidT = res.tEff;
      } else {
        for (let it = 0; it < 10; it += 1) {
          const mid = 0.5 * (lo + hi);
          const res = evalRayWinner(c, mid, alphaMid, tRawMid, N, R, input);
          bestMidTheta = mid;
          bestMidT = res.tEff;
          if (res.targetId === targetLo) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
      }

      const cosA = Math.cos(alphaMid);
      const sinA = Math.sin(alphaMid);
      const vx = cosA * Math.cos(bestMidTheta);
      const vy = cosA * Math.sin(bestMidTheta);
      const vz = sinA;
      const dx =
        input.cityNedToEcef[matBase + 0] * vx +
        input.cityNedToEcef[matBase + 4] * vy +
        input.cityNedToEcef[matBase + 8] * vz;
      const dy =
        input.cityNedToEcef[matBase + 1] * vx +
        input.cityNedToEcef[matBase + 5] * vy +
        input.cityNedToEcef[matBase + 9] * vz;
      const dz =
        input.cityNedToEcef[matBase + 2] * vx +
        input.cityNedToEcef[matBase + 6] * vy +
        input.cityNedToEcef[matBase + 10] * vz;

      const px = ox + dx * bestMidT;
      const py = oy + dy * bestMidT;
      const pz = oz + dz * bestMidT;
      const pLen = Math.hypot(px, py, pz) || 1;
      const pLon = Math.atan2(py, px);
      const pLat = Math.asin(Math.max(-1, Math.min(1, pz / pLen)));

      const seamIdx = posList.length / 3;
      posList.push(px, py, pz);
      uvList.push(0.5 + pLon / TWO_PI, 0.5 - pLat / Math.PI);
      modeList.push(input.coneModeIndexByRay[c * N + r] ?? 255);

      indices.push(vApex, v0, seamIdx);
      indices.push(vApex, seamIdx, v1);
    }
  }

  return {
    vertexCount: Math.max(baseVertCount, posList.length / 3),
    positionsEcef: new Float32Array(posList),
    uvs: new Float32Array(uvList),
    modeIndexByVertex: new Uint8Array(modeList),
    indexBuffer: new Uint32Array(indices),
  };
}
