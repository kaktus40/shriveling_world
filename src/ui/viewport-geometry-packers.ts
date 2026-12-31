/**
 * @module src/ui/viewport-geometry-packers
 * Pure geometry, UV, tube, endpoint-sphere, and color packing helpers extracted
 * from `viewport-runtime.ts` to keep modules focused and below 600 lines.
 */

import { packTopologyVerticesToLonLat } from "../compute/generators/country-extrusion/generator.js";
import type { PreparedDataset } from "../core/data/preparation.js";
import type { CountryMeshTopology } from "../geometry/spherical.js";
import { getDefaultModeColor, type UiControlsState } from "./shell-state.js";

/** Reusable typed-array scratch buffers across viewport updates. */
export interface PackerScratch {
  countryUnprojected: Float32Array | null;
  coneUnprojected: Float32Array | null;
  coneUvs: Float32Array | null;
  coneColors: Float32Array | null;
  curveUnprojected: Float32Array | null;
  knnMasked: Int32Array | null;
}

/** Creates an empty `PackerScratch` container. */
export function createPackerScratch(): PackerScratch {
  return {
    countryUnprojected: null,
    coneUnprojected: null,
    coneUvs: null,
    coneColors: null,
    curveUnprojected: null,
    knnMasked: null,
  };
}

/** Extruded country mesh buffers ready for projection. */
export interface ExtrudedCountryCache {
  readonly vertexCount: number;
  readonly countryInputVertices: Float32Array;
  readonly indices: Uint32Array;
  readonly uvs: Float32Array;
}

/** Masks neighbor entries `>= kMax` to `-1` for GPU cone-intersection shaders. */
export function maskKnnForKMax(
  knnSelectedBySector: Int32Array,
  cityCount: number,
  neighborLimit: number,
  kMax: number,
  scratch?: Int32Array | null,
): { knn: Int32Array; scratch: Int32Array | null } {
  if (kMax >= neighborLimit) {
    return { knn: knnSelectedBySector, scratch: scratch ?? null };
  }
  const out =
    scratch && scratch.length === knnSelectedBySector.length
      ? scratch
      : new Int32Array(knnSelectedBySector.length);
  out.set(knnSelectedBySector);
  for (let c = 0; c < cityCount; c += 1) {
    const base = c * neighborLimit;
    for (let k = kMax; k < neighborLimit; k += 1) {
      out[base + k] = -1;
    }
  }
  return { knn: out, scratch: out };
}

/** Builds top/bottom/lateral-wall extruded country mesh topology. */
export function buildExtrudedCountryMesh(
  topo: CountryMeshTopology,
): ExtrudedCountryCache {
  const vCount = topo.vertexCount;
  const baseLonLat = packTopologyVerticesToLonLat(topo.vertices);
  const countryInputVertices = new Float32Array(vCount * 2 * 4);
  for (let i = 0; i < vCount; i += 1) {
    const b = i * 4;
    const lon = baseLonLat[b + 0];
    const lat = baseLonLat[b + 1];
    countryInputVertices[b + 0] = lon;
    countryInputVertices[b + 1] = lat;
    countryInputVertices[b + 2] = 0;
    countryInputVertices[b + 3] = 0;
    const b2 = (vCount + i) * 4;
    countryInputVertices[b2 + 0] = lon;
    countryInputVertices[b2 + 1] = lat;
    countryInputVertices[b2 + 2] = 0;
    countryInputVertices[b2 + 3] = 1;
  }

  const uvs = new Float32Array(vCount * 2 * 2);
  uvs.set(topo.uvs, 0);
  uvs.set(topo.uvs, vCount * 2);

  const edgeCounts = new Map<number, { count: number; a: number; b: number }>();
  const addEdge = (a: number, b: number) => {
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const key = lo * vCount + hi;
    const entry = edgeCounts.get(key);
    if (entry) {
      entry.count += 1;
    } else {
      edgeCounts.set(key, { count: 1, a, b });
    }
  };
  for (let t = 0; t < topo.indices.length; t += 3) {
    const i0 = topo.indices[t];
    const i1 = topo.indices[t + 1];
    const i2 = topo.indices[t + 2];
    addEdge(i0, i1);
    addEdge(i1, i2);
    addEdge(i2, i0);
  }

  const wallEdges: [number, number][] = [];
  for (const entry of edgeCounts.values()) {
    if (entry.count === 1) {
      wallEdges.push([entry.a, entry.b]);
    }
  }

  const triIndicesCount = topo.indices.length;
  const indices = new Uint32Array(triIndicesCount * 2 + wallEdges.length * 6);
  indices.set(topo.indices, 0);
  for (let t = 0; t < triIndicesCount; t += 3) {
    indices[triIndicesCount + t + 0] = topo.indices[t + 0] + vCount;
    indices[triIndicesCount + t + 1] = topo.indices[t + 2] + vCount;
    indices[triIndicesCount + t + 2] = topo.indices[t + 1] + vCount;
  }
  let writeIdx = triIndicesCount * 2;
  for (let w = 0; w < wallEdges.length; w += 1) {
    const [a, b] = wallEdges[w];
    const aBot = a + vCount;
    const bBot = b + vCount;
    indices[writeIdx++] = a;
    indices[writeIdx++] = b;
    indices[writeIdx++] = aBot;
    indices[writeIdx++] = b;
    indices[writeIdx++] = bBot;
    indices[writeIdx++] = aBot;
  }

  return { vertexCount: vCount * 2, countryInputVertices, indices, uvs };
}

export function packUnprojectedCountries(
  vertexCount: number,
  countryExtrudedLonLat: Float32Array,
  scratch: PackerScratch,
): Float32Array {
  const needed = vertexCount * 3;
  if (
    !scratch.countryUnprojected ||
    scratch.countryUnprojected.length !== needed
  ) {
    scratch.countryUnprojected = new Float32Array(needed);
  }
  const out = scratch.countryUnprojected;
  for (let i = 0; i < vertexCount; i += 1) {
    out[i * 3 + 0] = countryExtrudedLonLat[i * 4 + 0];
    out[i * 3 + 1] = countryExtrudedLonLat[i * 4 + 1];
    out[i * 3 + 2] = countryExtrudedLonLat[i * 4 + 2];
  }
  return out;
}

export function packUnprojectedCones(
  cityCount: number,
  facetCount: number,
  cityNedToEcef: Float64Array,
  coneFinalEcef: Float32Array,
  scratch: PackerScratch,
): Float32Array {
  const vertsPerCity = facetCount + 1;
  const needed = cityCount * vertsPerCity * 3;
  if (!scratch.coneUnprojected || scratch.coneUnprojected.length !== needed) {
    scratch.coneUnprojected = new Float32Array(needed);
  }
  const out = scratch.coneUnprojected;
  for (let c = 0; c < cityCount; c += 1) {
    const baseV = c * vertsPerCity;
    out[baseV * 3 + 0] = cityNedToEcef[c * 16 + 12];
    out[baseV * 3 + 1] = cityNedToEcef[c * 16 + 13];
    out[baseV * 3 + 2] = cityNedToEcef[c * 16 + 14];
    for (let a = 0; a < facetCount; a += 1) {
      const src = (c * facetCount + a) * 4;
      const dst = (baseV + 1 + a) * 3;
      out[dst + 0] = coneFinalEcef[src + 0];
      out[dst + 1] = coneFinalEcef[src + 1];
      out[dst + 2] = coneFinalEcef[src + 2];
    }
  }
  return out;
}

export function packUnprojectedConeUvs(
  cityCount: number,
  facetCount: number,
  cityNedToEcef: Float64Array,
  coneUvs: Float32Array,
  scratch: PackerScratch,
): Float32Array {
  const vertsPerCity = facetCount + 1;
  const needed = cityCount * vertsPerCity * 2;
  if (!scratch.coneUvs || scratch.coneUvs.length !== needed) {
    scratch.coneUvs = new Float32Array(needed);
  }
  const out = scratch.coneUvs;
  const twoPi = Math.PI * 2;
  for (let c = 0; c < cityCount; c += 1) {
    const baseV = c * vertsPerCity;
    const sx = cityNedToEcef[c * 16 + 12];
    const sy = cityNedToEcef[c * 16 + 13];
    const sz = cityNedToEcef[c * 16 + 14];
    const sLen = Math.hypot(sx, sy, sz) || 1;
    const lon = Math.atan2(sy, sx);
    const lat = Math.asin(Math.max(-1, Math.min(1, sz / sLen)));
    out[baseV * 2 + 0] = 0.5 + lon / twoPi;
    out[baseV * 2 + 1] = 0.5 - lat / Math.PI;
    for (let a = 0; a < facetCount; a += 1) {
      const src = (c * facetCount + a) * 2;
      const dst = (baseV + 1 + a) * 2;
      out[dst + 0] = coneUvs[src + 0];
      out[dst + 1] = coneUvs[src + 1];
    }
  }
  return out;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const num = Number.parseInt(clean, 16);
  if (!Number.isFinite(num)) return [0.92, 0.87, 0.87];
  return [
    ((num >> 16) & 0xff) / 255,
    ((num >> 8) & 0xff) / 255,
    (num & 0xff) / 255,
  ];
}

export function resolveModeCurveShape(
  prepared: PreparedDataset,
  modeDenseIndex: number,
  controls: UiControlsState,
): "smooth" | "broken" | "ignore" {
  const mIdx =
    modeDenseIndex === 255 ? prepared.roadDenseIndex : modeDenseIndex;
  const code = prepared.modeCodes[mIdx] ?? 7;
  return controls.modeCurveShapes[code] ?? controls.curveShape;
}

export function resolveModeRgb(
  prepared: PreparedDataset,
  modeDenseIndex: number,
  controls: UiControlsState,
): [number, number, number] {
  const mIdx =
    modeDenseIndex === 255 ? prepared.roadDenseIndex : modeDenseIndex;
  const code = prepared.modeCodes[mIdx] ?? 7;
  const terrestrial = prepared.modeTerrestrialFlags[mIdx] === 1;
  const isRoad = mIdx === prepared.roadDenseIndex;
  const hex =
    controls.modeColors[code] ??
    (isRoad
      ? controls.coneColor
      : getDefaultModeColor(code, terrestrial, isRoad));
  return hexToRgb(hex);
}

export function filterAerialCurves(
  aerialCenterlines: Float32Array,
  curveHeightByEdgeYear: Float32Array,
  yearCount: number,
  yearIndex: number,
  maxCurves: number,
  pointsPerCurve: number,
  curveModeDenseIndexes: Uint32Array,
  prepared: PreparedDataset,
  controls: UiControlsState,
): { count: number; centerlines: Float32Array; colors: Float32Array } {
  const activeEdges: { ai: number; mIdx: number; broken: boolean }[] = [];
  let ai = 0;
  for (let e = 0; e < maxCurves; e += 1) {
    const h = curveHeightByEdgeYear[e * yearCount + yearIndex];
    if (h === undefined || h < 0) continue;
    const mIdx = curveModeDenseIndexes[e] ?? 0;
    const shape = resolveModeCurveShape(prepared, mIdx, controls);
    if (shape !== "ignore") {
      activeEdges.push({ ai, mIdx, broken: shape === "broken" });
    }
    ai += 1;
  }
  const count = activeEdges.length;
  const centerlines = new Float32Array(count * pointsPerCurve * 4);
  const colors = new Float32Array(count * pointsPerCurve * 3);
  const midIdx = Math.floor((pointsPerCurve - 1) / 2);
  const denom = Math.max(1, pointsPerCurve - 1);

  for (let outI = 0; outI < count; outI += 1) {
    const { ai: srcI, mIdx, broken } = activeEdges[outI];
    const srcBase = srcI * pointsPerCurve;
    const dstBase = outI * pointsPerCurve;
    const rgb = resolveModeRgb(prepared, mIdx, controls);
    if (broken && pointsPerCurve > 3) {
      const ax = aerialCenterlines[srcBase * 4 + 0];
      const ay = aerialCenterlines[srcBase * 4 + 1];
      const az = aerialCenterlines[srcBase * 4 + 2];
      const mx = aerialCenterlines[(srcBase + midIdx) * 4 + 0];
      const my = aerialCenterlines[(srcBase + midIdx) * 4 + 1];
      const mz = aerialCenterlines[(srcBase + midIdx) * 4 + 2];
      const bx = aerialCenterlines[(srcBase + pointsPerCurve - 1) * 4 + 0];
      const by = aerialCenterlines[(srcBase + pointsPerCurve - 1) * 4 + 1];
      const bz = aerialCenterlines[(srcBase + pointsPerCurve - 1) * 4 + 2];
      for (let s = 0; s < pointsPerCurve; s += 1) {
        const t = s / denom;
        const out4 = (dstBase + s) * 4;
        if (t <= 0.5) {
          const u = t * 2;
          centerlines[out4 + 0] = ax + (mx - ax) * u;
          centerlines[out4 + 1] = ay + (my - ay) * u;
          centerlines[out4 + 2] = az + (mz - az) * u;
        } else {
          const u = (t - 0.5) * 2;
          centerlines[out4 + 0] = mx + (bx - mx) * u;
          centerlines[out4 + 1] = my + (by - my) * u;
          centerlines[out4 + 2] = mz + (bz - mz) * u;
        }
        centerlines[out4 + 3] = 1;
      }
    } else {
      centerlines.set(
        aerialCenterlines.subarray(srcBase * 4, (srcBase + pointsPerCurve) * 4),
        dstBase * 4,
      );
    }
    for (let s = 0; s < pointsPerCurve; s += 1) {
      const out3 = (dstBase + s) * 3;
      colors[out3 + 0] = rgb[0];
      colors[out3 + 1] = rgb[1];
      colors[out3 + 2] = rgb[2];
    }
  }
  return { count, centerlines, colors };
}

export function packStitchedConeColors(
  modeIndexByVertex: Uint8Array,
  prepared: PreparedDataset,
  controls: UiControlsState,
): Float32Array {
  const vCount = modeIndexByVertex.length;
  const out = new Float32Array(vCount * 3);
  for (let v = 0; v < vCount; v += 1) {
    const rgb = resolveModeRgb(prepared, modeIndexByVertex[v] ?? 255, controls);
    out[v * 3 + 0] = rgb[0];
    out[v * 3 + 1] = rgb[1];
    out[v * 3 + 2] = rgb[2];
  }
  return out;
}

export {
  appendEndpointSpheres,
  packTubeFromCenterlines,
} from "./viewport-tube-packers.js";

export function packConeColors(
  cityCount: number,
  facetCount: number,
  coneModeIndexByRay: Uint8Array,
  prepared: PreparedDataset,
  controls: UiControlsState,
  scratch: PackerScratch,
): Float32Array {
  const vertsPerCity = facetCount + 1;
  const needed = cityCount * vertsPerCity * 3;
  if (!scratch.coneColors || scratch.coneColors.length !== needed) {
    scratch.coneColors = new Float32Array(needed);
  }
  const out = scratch.coneColors;
  const roadRgb = resolveModeRgb(prepared, prepared.roadDenseIndex, controls);
  for (let c = 0; c < cityCount; c += 1) {
    const baseV = c * vertsPerCity;
    out[baseV * 3 + 0] = roadRgb[0];
    out[baseV * 3 + 1] = roadRgb[1];
    out[baseV * 3 + 2] = roadRgb[2];
    for (let a = 0; a < facetCount; a += 1) {
      const mIdx = coneModeIndexByRay[c * facetCount + a] ?? 255;
      const rgb = resolveModeRgb(prepared, mIdx, controls);
      const dst = (baseV + 1 + a) * 3;
      out[dst + 0] = rgb[0];
      out[dst + 1] = rgb[1];
      out[dst + 2] = rgb[2];
    }
  }
  return out;
}

export function packTerrestrialArcColors(
  count: number,
  pointsPerCurve: number,
  modeDenseIndexes: Uint32Array,
  prepared: PreparedDataset,
  controls: UiControlsState,
): Float32Array {
  const colors = new Float32Array(count * pointsPerCurve * 3);
  for (let i = 0; i < count; i += 1) {
    const rgb = resolveModeRgb(prepared, modeDenseIndexes[i], controls);
    for (let s = 0; s < pointsPerCurve; s += 1) {
      const cBase = (i * pointsPerCurve + s) * 3;
      colors[cBase + 0] = rgb[0];
      colors[cBase + 1] = rgb[1];
      colors[cBase + 2] = rgb[2];
    }
  }
  return colors;
}

export function packUnprojectedCurves(
  maxCurves: number,
  activeCurveCount: number,
  pointsPerCurve: number,
  curveCenterlineEcef: Float32Array,
  scratch: PackerScratch,
): Float32Array {
  const needed = maxCurves * pointsPerCurve * 3;
  if (!scratch.curveUnprojected || scratch.curveUnprojected.length !== needed) {
    scratch.curveUnprojected = new Float32Array(needed);
  }
  const out = scratch.curveUnprojected;
  const count = activeCurveCount * pointsPerCurve;
  for (let i = 0; i < count; i += 1) {
    out[i * 3 + 0] = curveCenterlineEcef[i * 4 + 0];
    out[i * 3 + 1] = curveCenterlineEcef[i * 4 + 1];
    out[i * 3 + 2] = curveCenterlineEcef[i * 4 + 2];
  }
  return out;
}
