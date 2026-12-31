/**
 * @module src/compute/generators/terrestrial-corridor-surface/generator
 * CPU generator for `REQ-GEN-027` (`terrestrial-corridor-surface`):
 * builds a volumetric surface structure descending from each active terrestrial
 * arc (`terrestrial-arcs`) down onto the underlying `road-only` cone surface
 * without diluting colors on the base cones.
 */

import { EARTH_RADIUS_METERS } from "../static-city-matrices/generator.js";

/** Cross-section profile connecting a terrestrial arc to the underlying cone. */
export type CorridorProfileMode = "ogive" | "smooth" | "angular" | "far-cone";

/** Input payload for `computeTerrestrialCorridorSurface`. */
export interface TerrestrialCorridorSurfaceInput {
  readonly activeTerrestrialArcCount: number;
  readonly pointsPerCurve: number;
  readonly terrestrialArcCenterlineEcef: Float32Array;
  readonly terrestrialArcModeDenseIndexes: Uint32Array;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly cityCount?: number;
  readonly roadAlpha: number;
  readonly profileMode: CorridorProfileMode;
  readonly lateralWidthMeters?: number;
  readonly crossSectionSteps?: number;
  readonly earthRadiusMeters?: number;
}

/** Output of `computeTerrestrialCorridorSurface`. */
export interface TerrestrialCorridorSurfaceResult {
  readonly vertexCount: number;
  readonly positionsEcef: Float32Array;
  readonly uvs: Float32Array;
  readonly modeIndexByVertex: Uint8Array;
  readonly indexBuffer: Uint32Array;
}

function evalProfileBlend(uAbs: number, mode: CorridorProfileMode): number {
  const u = Math.max(0, Math.min(1, uAbs));
  if (mode === "ogive") {
    return u * u;
  }
  if (mode === "smooth") {
    return u * u * (3 - 2 * u);
  }
  return u;
}

/**
 * Generates volumetric corridor triangles connecting terrestrial arcs to the
 * underlying `road-only` cones for the selected cross-section profile.
 */
export function computeTerrestrialCorridorSurface(
  input: TerrestrialCorridorSurfaceInput,
): TerrestrialCorridorSurfaceResult {
  const A = input.activeTerrestrialArcCount;
  const P = Math.max(2, input.pointsPerCurve);
  if (A === 0) {
    return {
      vertexCount: 0,
      positionsEcef: new Float32Array(0),
      uvs: new Float32Array(0),
      modeIndexByVertex: new Uint8Array(0),
      indexBuffer: new Uint32Array(0),
    };
  }

  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const K = Math.max(2, input.crossSectionSteps ?? 6);
  const cols = K * 2 + 1;
  const baseWidth = input.lateralWidthMeters ?? 80_000;
  const width = input.profileMode === "far-cone" ? baseWidth * 2.5 : baseWidth;
  const tanRoad = Math.tan(Math.max(0, Math.min(1.55, input.roadAlpha)));
  const totalCities =
    input.cityCount ?? Math.floor(input.cityNedToEcef.length / 16);
  const cityDirs: [number, number, number][] = [];
  if (totalCities > 0) {
    for (let c = 0; c < totalCities; c += 1) {
      const cx = input.cityNedToEcef[c * 16 + 12];
      const cy = input.cityNedToEcef[c * 16 + 13];
      const cz = input.cityNedToEcef[c * 16 + 14];
      const cLen = Math.hypot(cx, cy, cz) || 1;
      cityDirs.push([cx / cLen, cy / cLen, cz / cLen]);
    }
  }

  const vertsPerArc = P * cols;
  const totalVerts = A * vertsPerArc;
  const positionsEcef = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const modeIndexByVertex = new Uint8Array(totalVerts);
  const segs = P - 1;
  const colsMinus1 = cols - 1;
  const indexBuffer = new Uint32Array(A * segs * colsMinus1 * 6);

  let iCursor = 0;

  for (let a = 0; a < A; a += 1) {
    const mIdx = input.terrestrialArcModeDenseIndexes[a] ?? 255;
    const pBase = a * P;
    const vArcBase = a * vertsPerArc;

    const p0x = input.terrestrialArcCenterlineEcef[pBase * 4 + 0];
    const p0y = input.terrestrialArcCenterlineEcef[pBase * 4 + 1];
    const p0z = input.terrestrialArcCenterlineEcef[pBase * 4 + 2];
    const p1x = input.terrestrialArcCenterlineEcef[(pBase + P - 1) * 4 + 0];
    const p1y = input.terrestrialArcCenterlineEcef[(pBase + P - 1) * 4 + 1];
    const p1z = input.terrestrialArcCenterlineEcef[(pBase + P - 1) * 4 + 2];
    const l0 = Math.hypot(p0x, p0y, p0z) || 1;
    const l1 = Math.hypot(p1x, p1y, p1z) || 1;
    const dot = Math.max(
      -1,
      Math.min(1, (p0x * p1x + p0y * p1y + p0z * p1z) / (l0 * l1)),
    );
    const arcSpan = Math.acos(dot) * R;
    const effWidth = Math.min(width, Math.max(25_000, arcSpan * 0.45));

    // Pre-filter cityDirs to cities within the arc's bounding sphere for O(1) clamping
    const midX = p0x / l0 + p1x / l1;
    const midY = p0y / l0 + p1y / l1;
    const midZ = p0z / l0 + p1z / l1;
    const midLen = Math.hypot(midX, midY, midZ) || 1;
    const mx = midX / midLen;
    const my = midY / midLen;
    const mz = midZ / midLen;
    const cosBound = Math.cos(
      Math.min(Math.PI, (0.5 * arcSpan + effWidth + 150_000) / R),
    );
    const localCityDirs: [number, number, number][] = [];
    for (let c = 0; c < cityDirs.length; c += 1) {
      const cd = cityDirs[c];
      if (cd[0] * mx + cd[1] * my + cd[2] * mz >= cosBound) {
        localCityDirs.push(cd);
      }
    }

    for (let s = 0; s < P; s += 1) {
      const t = s / segs;
      const sFromEnd = Math.min(t, 1 - t) * arcSpan;

      const cur = (pBase + s) * 4;
      const px = input.terrestrialArcCenterlineEcef[cur + 0];
      const py = input.terrestrialArcCenterlineEcef[cur + 1];
      const pz = input.terrestrialArcCenterlineEcef[cur + 2];
      const rArc = Math.hypot(px, py, pz) || R;
      const ux = px / rArc;
      const uy = py / rArc;
      const uz = pz / rArc;

      const prevIdx = s > 0 ? pBase + s - 1 : pBase + s;
      const nextIdx = s < P - 1 ? pBase + s + 1 : pBase + s;
      const tx =
        input.terrestrialArcCenterlineEcef[nextIdx * 4 + 0] -
        input.terrestrialArcCenterlineEcef[prevIdx * 4 + 0];
      const ty =
        input.terrestrialArcCenterlineEcef[nextIdx * 4 + 1] -
        input.terrestrialArcCenterlineEcef[prevIdx * 4 + 1];
      const tz =
        input.terrestrialArcCenterlineEcef[nextIdx * 4 + 2] -
        input.terrestrialArcCenterlineEcef[prevIdx * 4 + 2];

      let sx = ty * uz - tz * uy;
      let sy = tz * ux - tx * uz;
      let sz = tx * uy - ty * ux;
      const sLen = Math.hypot(sx, sy, sz) || 1;
      sx /= sLen;
      sy /= sLen;
      sz /= sLen;

      // Linearly flare lateral saddle width from 0 at city apexes (t=0,1) to effWidth at midpoint (t=0.5)
      // so the outer edges stay straight and aligned on the two cones (folded-paper shape).
      const localWidth = effWidth * (2 * Math.min(t, 1 - t));
      for (let j = -K; j <= K; j += 1) {
        const colIdx = j + K;
        const uSigned = j / K;
        const uAbs = Math.abs(uSigned);
        const latOffset = uSigned * localWidth;
        const coneHoriz = Math.hypot(sFromEnd, latOffset);
        const coneDepth = Math.min(R * 0.9, coneHoriz * tanRoad);
        const rCone = Math.min(rArc, R - coneDepth);

        // Keep first 2 and last 2 saddle segments strictly aligned on the cone walls;
        // for "angular" (simple folded paper), uAbs is linear everywhere.
        const wMid =
          input.profileMode === "angular"
            ? 0
            : P >= 6
              ? s <= 2 || s >= P - 3
                ? 0
                : Math.sin((Math.PI * (s - 2)) / (P - 5))
              : Math.sin(Math.PI * t);
        const f =
          uAbs + wMid * (evalProfileBlend(uAbs, input.profileMode) - uAbs);
        let rSample = rArc - f * (rArc - rCone);

        const ang = latOffset / R;
        const dx = ux + sx * ang;
        const dy = uy + sy * ang;
        const dz = uz + sz * ang;
        const dLen = Math.hypot(dx, dy, dz) || 1;

        const vIdx = vArcBase + s * cols + colIdx;
        const nx = dx / dLen;
        const ny = dy / dLen;
        const nz = dz / dLen;

        // Interrupt/clamp saddle at intersection with underlying city cones so nothing protrudes below
        if (localCityDirs.length > 0) {
          let maxConeR = rSample;
          let cosFloor = Math.cos(
            Math.min(Math.PI, (R - maxConeR) / (R * Math.max(1e-3, tanRoad))),
          );
          for (let c = 0; c < localCityDirs.length; c += 1) {
            const [cdx, cdy, cdz] = localCityDirs[c];
            const dotC = nx * cdx + ny * cdy + nz * cdz;
            if (dotC <= cosFloor) continue;
            const distC = Math.acos(Math.min(1, dotC)) * R;
            const rc = R - Math.min(R * 0.9, distC * tanRoad);
            if (rc > maxConeR) {
              maxConeR = rc;
              cosFloor = Math.cos(
                Math.min(
                  Math.PI,
                  (R - maxConeR) / (R * Math.max(1e-3, tanRoad)),
                ),
              );
            }
          }
          if (rSample < maxConeR) {
            rSample = maxConeR;
          }
        }
        positionsEcef[vIdx * 3 + 0] = nx * rSample;
        positionsEcef[vIdx * 3 + 1] = ny * rSample;
        positionsEcef[vIdx * 3 + 2] = nz * rSample;
        const lon = Math.atan2(ny, nx);
        const lat = Math.asin(Math.max(-1, Math.min(1, nz)));
        uvs[vIdx * 2 + 0] = 0.5 + lon / (Math.PI * 2);
        uvs[vIdx * 2 + 1] = 0.5 - lat / Math.PI;
        modeIndexByVertex[vIdx] = mIdx;
      }
    }

    for (let s = 0; s < segs; s += 1) {
      for (let c = 0; c < colsMinus1; c += 1) {
        const a0 = vArcBase + s * cols + c;
        const b0 = a0 + 1;
        const a1 = a0 + cols;
        const b1 = a1 + 1;
        indexBuffer[iCursor++] = a0;
        indexBuffer[iCursor++] = a1;
        indexBuffer[iCursor++] = b0;
        indexBuffer[iCursor++] = b0;
        indexBuffer[iCursor++] = a1;
        indexBuffer[iCursor++] = b1;
      }
    }
  }

  return {
    vertexCount: totalVerts,
    positionsEcef,
    uvs,
    modeIndexByVertex,
    indexBuffer,
  };
}

/**
 * Computes a per-vertex mask (`1` = occluded under an active saddle corridor,
 * `0` = visible) for `conePositionsEcef` so transparent cones can discard
 * triangles hidden beneath saddles from any viewing angle.
 */
export function computeConeSaddleOcclusionMask(input: {
  readonly conePositionsEcef: Float32Array;
  readonly activeTerrestrialArcCount: number;
  readonly pointsPerCurve: number;
  readonly terrestrialArcCenterlineEcef: Float32Array;
  readonly lateralWidthMeters?: number;
  readonly earthRadiusMeters?: number;
}): Float32Array {
  const vCount = Math.floor(input.conePositionsEcef.length / 3);
  const mask = new Float32Array(vCount);
  const A = input.activeTerrestrialArcCount;
  const P = Math.max(2, input.pointsPerCurve);
  if (vCount === 0 || A === 0) return mask;

  const R = input.earthRadiusMeters ?? EARTH_RADIUS_METERS;
  const baseWidth = input.lateralWidthMeters ?? 80_000;
  const centerline = input.terrestrialArcCenterlineEcef;

  // Precompute arc bounding spans & sample unit directions
  const arcWidths = new Float64Array(A);
  for (let a = 0; a < A; a += 1) {
    const pBase = a * P;
    const p0x = centerline[pBase * 4 + 0];
    const p0y = centerline[pBase * 4 + 1];
    const p0z = centerline[pBase * 4 + 2];
    const p1x = centerline[(pBase + P - 1) * 4 + 0];
    const p1y = centerline[(pBase + P - 1) * 4 + 1];
    const p1z = centerline[(pBase + P - 1) * 4 + 2];
    const l0 = Math.hypot(p0x, p0y, p0z) || 1;
    const l1 = Math.hypot(p1x, p1y, p1z) || 1;
    const dot = Math.max(
      -1,
      Math.min(1, (p0x * p1x + p0y * p1y + p0z * p1z) / (l0 * l1)),
    );
    const arcSpan = Math.acos(dot) * R;
    arcWidths[a] = Math.min(baseWidth, Math.max(25_000, arcSpan * 0.45));
  }

  for (let v = 0; v < vCount; v += 1) {
    const vx = input.conePositionsEcef[v * 3 + 0];
    const vy = input.conePositionsEcef[v * 3 + 1];
    const vz = input.conePositionsEcef[v * 3 + 2];
    const rV = Math.hypot(vx, vy, vz);
    if (rV < 1) continue;
    const ux = vx / rV;
    const uy = vy / rV;
    const uz = vz / rV;

    for (let a = 0; a < A; a += 1) {
      const pBase = a * P;
      const cosMaxAng = Math.cos(arcWidths[a] / R);
      let hit = false;
      for (let s = 0; s < P - 1; s += 1) {
        const i0 = (pBase + s) * 4;
        const i1 = (pBase + s + 1) * 4;
        const ax = centerline[i0];
        const ay = centerline[i0 + 1];
        const az = centerline[i0 + 2];
        const bx = centerline[i1];
        const by = centerline[i1 + 1];
        const bz = centerline[i1 + 2];
        const abx = bx - ax;
        const aby = by - ay;
        const abz = bz - az;
        const abLen2 = abx * abx + aby * aby + abz * abz || 1;
        const t = Math.max(
          0,
          Math.min(
            1,
            ((vx - ax) * abx + (vy - ay) * aby + (vz - az) * abz) / abLen2,
          ),
        );
        const sx = ax + t * abx;
        const sy = ay + t * aby;
        const sz = az + t * abz;
        const rS = Math.hypot(sx, sy, sz) || 1;
        const dot = (ux * sx + uy * sy + uz * sz) / rS;
        if (dot >= cosMaxAng && rV <= rS + 2_000) {
          hit = true;
          break;
        }
      }
      if (hit) {
        mask[v] = 1;
        break;
      }
    }
  }
  return mask;
}
