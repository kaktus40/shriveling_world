/**
 * @module src/compute/generators/edge-transport-atlas/generator
 * Builds the static city-ordered terrestrial bidirectional edge atlas
 * (`edgeAtlasStatic` + `edgeRangesByCity`) and non-terrestrial curve atlas
 * (`curveEdgesStatic`) without a separate annual filter pass (`REQ-GEN-011`).
 */

import { normalizeAzimuth2Pi } from "../cone-length-knn-base/generator.js";

/** Normalized transport edge input. */
export interface TransportEdgeInput {
  readonly originIndex: number;
  readonly destIndex: number;
  readonly modeDenseIndex: number;
  readonly eYearBegin: number;
  readonly eYearEnd: number;
}

/** Input payload for `buildEdgeTransportAtlas`. */
export interface EdgeTransportAtlasInput {
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array | Float32Array;
  readonly modeTerrestrial: Uint8Array;
  readonly edges: readonly TransportEdgeInput[];
}

/** Static SoA edge atlas output (`REQ-GEN-011`). */
export interface EdgeTransportAtlasResult {
  readonly terrestrialEdgeCount: number;
  readonly edgeRangesByCity: Uint32Array;
  readonly terrestrialOriginIndexes: Int32Array;
  readonly terrestrialDestIndexes: Int32Array;
  readonly terrestrialModeDenseIndexes: Uint32Array;
  readonly terrestrialYearBegin: Int32Array;
  readonly terrestrialYearEnd: Int32Array;
  readonly terrestrialAzimuthRadians: Float32Array;
  readonly terrestrialThetaRadians: Float32Array;
  readonly curveEdgeCount: number;
  readonly curveOriginIndexes: Int32Array;
  readonly curveDestIndexes: Int32Array;
  readonly curveModeDenseIndexes: Uint32Array;
  readonly curveYearBegin: Int32Array;
  readonly curveYearEnd: Int32Array;
  readonly curveThetaRadians: Float32Array;
}

interface DirectedTerrestrialRow {
  readonly originIndex: number;
  readonly destIndex: number;
  readonly modeDenseIndex: number;
  readonly eYearBegin: number;
  readonly eYearEnd: number;
  readonly azimuthRadians: number;
  readonly thetaRadians: number;
}

interface CurveRow {
  readonly originIndex: number;
  readonly destIndex: number;
  readonly modeDenseIndex: number;
  readonly eYearBegin: number;
  readonly eYearEnd: number;
  readonly thetaRadians: number;
}

function computePairGeometry(
  cityNedToEcef: Float64Array | Float32Array,
  origin: number,
  dest: number,
): { theta: number; azimuth: number } {
  const ob = origin * 16;
  const db = dest * 16;
  const ox = cityNedToEcef[ob + 12];
  const oy = cityNedToEcef[ob + 13];
  const oz = cityNedToEcef[ob + 14];
  const oLen = Math.hypot(ox, oy, oz) || 1;
  const uox = ox / oLen;
  const uoy = oy / oLen;
  const uoz = oz / oLen;

  const dx = cityNedToEcef[db + 12];
  const dy = cityNedToEcef[db + 13];
  const dz = cityNedToEcef[db + 14];
  const dLen = Math.hypot(dx, dy, dz) || 1;
  const udx = dx / dLen;
  const udy = dy / dLen;
  const udz = dz / dLen;

  const dot = Math.max(-1, Math.min(1, uox * udx + uoy * udy + uoz * udz));
  const cx = uoy * udz - uoz * udy;
  const cy = uoz * udx - uox * udz;
  const cz = uox * udy - uoy * udx;
  const theta = Math.atan2(Math.hypot(cx, cy, cz), dot);

  const nx = cityNedToEcef[ob + 0];
  const ny = cityNedToEcef[ob + 1];
  const nz = cityNedToEcef[ob + 2];
  const ex = cityNedToEcef[ob + 4];
  const ey = cityNedToEcef[ob + 5];
  const ez = cityNedToEcef[ob + 6];
  const tx = udx - dot * uox;
  const ty = udy - dot * uoy;
  const tz = udz - dot * uoz;
  const azimuth = normalizeAzimuth2Pi(
    Math.atan2(ex * tx + ey * ty + ez * tz, nx * tx + ny * ty + nz * tz),
  );

  return { theta, azimuth };
}

/**
 * Splits network edges into static city-ordered terrestrial bidirectional edges
 * and non-terrestrial curve edges.
 */
export function buildEdgeTransportAtlas(
  input: EdgeTransportAtlasInput,
): EdgeTransportAtlasResult {
  const terrestrialRows: DirectedTerrestrialRow[] = [];
  const curveRows: CurveRow[] = [];

  for (const edge of input.edges) {
    if (edge.originIndex === edge.destIndex) {
      continue;
    }
    const isTerrestrial = input.modeTerrestrial[edge.modeDenseIndex] === 1;
    if (isTerrestrial) {
      const fwd = computePairGeometry(
        input.cityNedToEcef,
        edge.originIndex,
        edge.destIndex,
      );
      terrestrialRows.push({
        originIndex: edge.originIndex,
        destIndex: edge.destIndex,
        modeDenseIndex: edge.modeDenseIndex,
        eYearBegin: edge.eYearBegin,
        eYearEnd: edge.eYearEnd,
        azimuthRadians: fwd.azimuth,
        thetaRadians: fwd.theta,
      });
      const rev = computePairGeometry(
        input.cityNedToEcef,
        edge.destIndex,
        edge.originIndex,
      );
      terrestrialRows.push({
        originIndex: edge.destIndex,
        destIndex: edge.originIndex,
        modeDenseIndex: edge.modeDenseIndex,
        eYearBegin: edge.eYearBegin,
        eYearEnd: edge.eYearEnd,
        azimuthRadians: rev.azimuth,
        thetaRadians: rev.theta,
      });
    } else {
      const geom = computePairGeometry(
        input.cityNedToEcef,
        edge.originIndex,
        edge.destIndex,
      );
      curveRows.push({
        originIndex: edge.originIndex,
        destIndex: edge.destIndex,
        modeDenseIndex: edge.modeDenseIndex,
        eYearBegin: edge.eYearBegin,
        eYearEnd: edge.eYearEnd,
        thetaRadians: geom.theta,
      });
    }
  }

  terrestrialRows.sort((a, b) => {
    if (a.originIndex !== b.originIndex) return a.originIndex - b.originIndex;
    if (a.azimuthRadians !== b.azimuthRadians) {
      return a.azimuthRadians - b.azimuthRadians;
    }
    if (a.destIndex !== b.destIndex) return a.destIndex - b.destIndex;
    if (a.modeDenseIndex !== b.modeDenseIndex) {
      return a.modeDenseIndex - b.modeDenseIndex;
    }
    return a.eYearBegin - b.eYearBegin;
  });

  curveRows.sort((a, b) => {
    if (a.originIndex !== b.originIndex) return a.originIndex - b.originIndex;
    if (a.destIndex !== b.destIndex) return a.destIndex - b.destIndex;
    if (a.modeDenseIndex !== b.modeDenseIndex) {
      return a.modeDenseIndex - b.modeDenseIndex;
    }
    return a.eYearBegin - b.eYearBegin;
  });

  const tCount = terrestrialRows.length;
  const edgeRangesByCity = new Uint32Array(input.cityCount * 2);
  const terrestrialOriginIndexes = new Int32Array(tCount);
  const terrestrialDestIndexes = new Int32Array(tCount);
  const terrestrialModeDenseIndexes = new Uint32Array(tCount);
  const terrestrialYearBegin = new Int32Array(tCount);
  const terrestrialYearEnd = new Int32Array(tCount);
  const terrestrialAzimuthRadians = new Float32Array(tCount);
  const terrestrialThetaRadians = new Float32Array(tCount);

  for (let i = 0; i < tCount; i += 1) {
    const r = terrestrialRows[i];
    terrestrialOriginIndexes[i] = r.originIndex;
    terrestrialDestIndexes[i] = r.destIndex;
    terrestrialModeDenseIndexes[i] = r.modeDenseIndex;
    terrestrialYearBegin[i] = r.eYearBegin;
    terrestrialYearEnd[i] = r.eYearEnd;
    terrestrialAzimuthRadians[i] = r.azimuthRadians;
    terrestrialThetaRadians[i] = r.thetaRadians;

    const rangeBase = r.originIndex * 2;
    if (edgeRangesByCity[rangeBase + 1] === 0) {
      edgeRangesByCity[rangeBase + 0] = i;
    }
    edgeRangesByCity[rangeBase + 1] += 1;
  }

  const cCount = curveRows.length;
  const curveOriginIndexes = new Int32Array(cCount);
  const curveDestIndexes = new Int32Array(cCount);
  const curveModeDenseIndexes = new Uint32Array(cCount);
  const curveYearBegin = new Int32Array(cCount);
  const curveYearEnd = new Int32Array(cCount);
  const curveThetaRadians = new Float32Array(cCount);

  for (let i = 0; i < cCount; i += 1) {
    const r = curveRows[i];
    curveOriginIndexes[i] = r.originIndex;
    curveDestIndexes[i] = r.destIndex;
    curveModeDenseIndexes[i] = r.modeDenseIndex;
    curveYearBegin[i] = r.eYearBegin;
    curveYearEnd[i] = r.eYearEnd;
    curveThetaRadians[i] = r.thetaRadians;
  }

  return {
    terrestrialEdgeCount: tCount,
    edgeRangesByCity,
    terrestrialOriginIndexes,
    terrestrialDestIndexes,
    terrestrialModeDenseIndexes,
    terrestrialYearBegin,
    terrestrialYearEnd,
    terrestrialAzimuthRadians,
    terrestrialThetaRadians,
    curveEdgeCount: cCount,
    curveOriginIndexes,
    curveDestIndexes,
    curveModeDenseIndexes,
    curveYearBegin,
    curveYearEnd,
    curveThetaRadians,
  };
}
