/**
 * @module src/geometry/spherical
 * Canonical spherical geometry, GeoJSON ring normalization, optional micro-segment
 * simplification, great-circle densification, spherical point-in-ring, and
 * Delaunator-backed country tessellation in the standard ECEF frame.
 */

import Delaunator from "delaunator";

const DEG_TO_RAD = Math.PI / 180;

/** 3D unit ECEF vector `[x, y, z]` (`z` toward North Pole). */
export type UnitVec3 = readonly [number, number, number];

/** 2D `[lon, lat]` coordinate pair. */
export type LonLatPair = readonly [number, number];

/** Metadata for one extracted exterior contour ring. */
export interface ContourMeta {
  readonly contourIndex: number;
  readonly featureIndex: number;
  readonly polygonIndex: number;
  readonly ringIndex: number;
  readonly offset: number;
  readonly size: number;
  readonly capCenter: UnitVec3;
  readonly capCosRadius: number;
  readonly holeRings: readonly (readonly LonLatPair[])[];
}

/** Output of `contour-nvectors` (`REQ-GEN-004`). */
export interface ContourNVectorsResult {
  readonly contourPoints: Float64Array;
  readonly contourMeta: readonly ContourMeta[];
  readonly pointCount: number;
  readonly exteriorRingsRad: readonly (readonly LonLatPair[])[];
}

/** Output of `country-tessellation` (`REQ-GEN-006`). */
export interface CountryMeshTopology {
  readonly vertices: Float64Array;
  readonly indices: Uint32Array;
  readonly uvs: Float32Array;
  readonly vertexCount: number;
  readonly triangleCount: number;
}

/** Converts `[lonRad, latRad]` to a unit ECEF vector (`z = sin(lat)`). */
export function lonLatToUnitEcef(lonRad: number, latRad: number): UnitVec3 {
  const cosLat = Math.cos(latRad);
  return [
    cosLat * Math.cos(lonRad),
    cosLat * Math.sin(lonRad),
    Math.sin(latRad),
  ];
}

/** Great-circle angular distance in radians between two unit ECEF vectors. */
export function greatCircleAngle(a: UnitVec3, b: UnitVec3): number {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

function normalizeVec3(x: number, y: number, z: number): UnitVec3 {
  const len = Math.hypot(x, y, z);
  if (len === 0) {
    return [1, 0, 0];
  }
  return [x / len, y / len, z / len];
}

/**
 * Strips one closing duplicate point from a GeoJSON ring (`ring[0] == ring[last]`).
 */
export function openGeoJsonRing(ring: readonly LonLatPair[]): LonLatPair[] {
  if (ring.length < 2) {
    return [...ring];
  }
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) {
    return ring.slice(0, -1);
  }
  return [...ring];
}

/**
 * Optionally simplifies consecutive micro-segments shorter than `minSegmentRad`
 * while preserving at least 3 vertices.
 */
export function simplifyMicroSegments(
  ringRad: readonly LonLatPair[],
  minSegmentRad: number,
): LonLatPair[] {
  if (minSegmentRad <= 0 || ringRad.length <= 3) {
    return [...ringRad];
  }
  const kept: LonLatPair[] = [ringRad[0]];
  let lastUnit = lonLatToUnitEcef(ringRad[0][0], ringRad[0][1]);

  for (let i = 1; i < ringRad.length; i += 1) {
    const pt = ringRad[i];
    const unit = lonLatToUnitEcef(pt[0], pt[1]);
    if (
      greatCircleAngle(lastUnit, unit) >= minSegmentRad ||
      ringRad.length - i + kept.length <= 3
    ) {
      kept.push(pt);
      lastUnit = unit;
    }
  }
  return kept;
}

/**
 * Densifies an open ring in radians so every great-circle edge has angle `<= maxSegmentRad`.
 * Rejects closed rings (`ring[0] == ring[last]`) at this lower-level boundary.
 */
export function densifySphericalRing(
  openRingRad: readonly LonLatPair[],
  maxSegmentRad: number,
): LonLatPair[] {
  if (openRingRad.length < 3) {
    throw new Error("Ring must have at least 3 vertices");
  }
  const first = openRingRad[0];
  const last = openRingRad[openRingRad.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) {
    throw new Error("Lower-level ring builder rejects closed GeoJSON rings");
  }

  const result: LonLatPair[] = [];
  for (let i = 0; i < openRingRad.length; i += 1) {
    const a = openRingRad[i];
    const b = openRingRad[(i + 1) % openRingRad.length];
    const ua = lonLatToUnitEcef(a[0], a[1]);
    const ub = lonLatToUnitEcef(b[0], b[1]);
    const angle = greatCircleAngle(ua, ub);
    const segments = Math.max(1, Math.ceil(angle / maxSegmentRad));

    for (let s = 0; s < segments; s += 1) {
      const t = s / segments;
      const vx = (1 - t) * ua[0] + t * ub[0];
      const vy = (1 - t) * ua[1] + t * ub[1];
      const vz = (1 - t) * ua[2] + t * ub[2];
      const u = normalizeVec3(vx, vy, vz);
      const lon = Math.atan2(u[1], u[0]);
      const lat = Math.asin(Math.max(-1, Math.min(1, u[2])));
      result.push([lon, lat]);
    }
  }

  return result;
}

interface ExtractedPolygon {
  readonly featureIndex: number;
  readonly polygonIndex: number;
  readonly exteriorDeg: readonly LonLatPair[];
  readonly holesDeg: readonly (readonly LonLatPair[])[];
}

function extractPolygons(geojson: unknown): ExtractedPolygon[] {
  if (typeof geojson !== "object" || geojson === null) {
    return [];
  }
  const obj = geojson as {
    type?: string;
    features?: unknown[];
    geometry?: unknown;
    coordinates?: unknown;
  };
  const out: ExtractedPolygon[] = [];

  const pushGeom = (geom: unknown, featureIndex: number) => {
    if (typeof geom !== "object" || geom === null) return;
    const g = geom as { type?: string; coordinates?: unknown };
    if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
      const rings = g.coordinates as LonLatPair[][];
      if (rings.length > 0 && rings[0].length >= 3) {
        out.push({
          featureIndex,
          polygonIndex: 0,
          exteriorDeg: rings[0],
          holesDeg: rings.slice(1),
        });
      }
    } else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
      const polys = g.coordinates as LonLatPair[][][];
      for (let p = 0; p < polys.length; p += 1) {
        const rings = polys[p];
        if (rings.length > 0 && rings[0].length >= 3) {
          out.push({
            featureIndex,
            polygonIndex: p,
            exteriorDeg: rings[0],
            holesDeg: rings.slice(1),
          });
        }
      }
    }
  };

  if (obj.type === "FeatureCollection" && Array.isArray(obj.features)) {
    for (let f = 0; f < obj.features.length; f += 1) {
      const feat = obj.features[f] as { geometry?: unknown };
      pushGeom(feat?.geometry, f);
    }
  } else if (obj.type === "Feature") {
    pushGeom(obj.geometry, 0);
  } else {
    pushGeom(obj, 0);
  }

  return out;
}

/**
 * Extracts, simplifies (optional), and densifies GeoJSON contours into unit ECEF
 * n-vectors (`Float64Array` stride 4: `x, y, z, contourIndex`).
 */
export function buildContourNVectors(
  geojson: unknown,
  options: { readonly maxSegmentRad: number; readonly minSegmentRad?: number },
): ContourNVectorsResult {
  const polygons = extractPolygons(geojson);
  const densifiedPolygons: {
    meta: Omit<ContourMeta, "offset" | "size">;
    ringRad: LonLatPair[];
    units: UnitVec3[];
  }[] = [];

  let totalPoints = 0;
  for (let idx = 0; idx < polygons.length; idx += 1) {
    const poly = polygons[idx];
    const openExtDeg = openGeoJsonRing(poly.exteriorDeg);
    if (openExtDeg.length < 3) continue;

    let extRad: LonLatPair[] = openExtDeg.map(([lon, lat]) => [
      lon * DEG_TO_RAD,
      lat * DEG_TO_RAD,
    ]);
    if (options.minSegmentRad && options.minSegmentRad > 0) {
      extRad = simplifyMicroSegments(extRad, options.minSegmentRad);
    }
    const densified = densifySphericalRing(extRad, options.maxSegmentRad);
    const units = densified.map(([lon, lat]) => lonLatToUnitEcef(lon, lat));

    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const u of units) {
      sx += u[0];
      sy += u[1];
      sz += u[2];
    }
    const capCenter = normalizeVec3(sx, sy, sz);
    let minCos = 1;
    for (const u of units) {
      const cosA =
        capCenter[0] * u[0] + capCenter[1] * u[1] + capCenter[2] * u[2];
      if (cosA < minCos) minCos = cosA;
    }

    const holeRings = poly.holesDeg
      .map((h) => openGeoJsonRing(h))
      .filter((h) => h.length >= 3)
      .map((h) =>
        h.map(([lon, lat]): LonLatPair => [lon * DEG_TO_RAD, lat * DEG_TO_RAD]),
      );

    densifiedPolygons.push({
      meta: {
        contourIndex: densifiedPolygons.length,
        featureIndex: poly.featureIndex,
        polygonIndex: poly.polygonIndex,
        ringIndex: 0,
        capCenter,
        capCosRadius: Math.max(-1, minCos - 1e-6),
        holeRings,
      },
      ringRad: densified,
      units,
    });
    totalPoints += units.length;
  }

  const contourPoints = new Float64Array(totalPoints * 4);
  const contourMeta: ContourMeta[] = [];
  const exteriorRingsRad: LonLatPair[][] = [];
  let cursor = 0;

  for (const item of densifiedPolygons) {
    const size = item.units.length;
    contourMeta.push({
      ...item.meta,
      offset: cursor,
      size,
    });
    exteriorRingsRad.push(item.ringRad);
    for (let i = 0; i < size; i += 1) {
      const u = item.units[i];
      const base = (cursor + i) * 4;
      contourPoints[base] = u[0];
      contourPoints[base + 1] = u[1];
      contourPoints[base + 2] = u[2];
      contourPoints[base + 3] = item.meta.contourIndex;
    }
    cursor += size;
  }

  return {
    contourPoints,
    contourMeta,
    pointCount: totalPoints,
    exteriorRingsRad,
  };
}

interface TangentBasis {
  readonly center: UnitVec3;
  readonly ex: UnitVec3;
  readonly ey: UnitVec3;
}

function buildTangentBasis(center: UnitVec3): TangentBasis {
  const ref: UnitVec3 = Math.abs(center[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const ex = normalizeVec3(
    ref[1] * center[2] - ref[2] * center[1],
    ref[2] * center[0] - ref[0] * center[2],
    ref[0] * center[1] - ref[1] * center[0],
  );
  const ey: UnitVec3 = [
    center[1] * ex[2] - center[2] * ex[1],
    center[2] * ex[0] - center[0] * ex[2],
    center[0] * ex[1] - center[1] * ex[0],
  ];
  return { center, ex, ey };
}

function projectWithBasis(p: UnitVec3, basis: TangentBasis): [number, number] {
  const { center, ex, ey } = basis;
  const dot = Math.max(
    -1,
    Math.min(1, center[0] * p[0] + center[1] * p[1] + center[2] * p[2]),
  );
  const c = Math.acos(dot);
  if (c < 1e-12) {
    return [0, 0];
  }
  const k = c / Math.sin(c);
  const dx = p[0] * ex[0] + p[1] * ex[1] + p[2] * ex[2];
  const dy = p[0] * ey[0] + p[1] * ey[1] + p[2] * ey[2];
  return [k * dx, k * dy];
}

function pointOnSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  eps: number,
): boolean {
  const cross = (px - ax) * (by - ay) - (py - ay) * (bx - ax);
  if (Math.abs(cross) > eps * Math.hypot(bx - ax, by - ay)) {
    return false;
  }
  const dot = (px - ax) * (bx - ax) + (py - ay) * (by - ay);
  if (dot < -eps) {
    return false;
  }
  const lenSq = (bx - ax) * (bx - ax) + (by - ay) * (by - ay);
  return dot <= lenSq + eps;
}

function pointInRing2D(
  px: number,
  py: number,
  ring: readonly [number, number][],
  eps = 1e-12,
): boolean {
  let winding = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (pointOnSegment2D(px, py, a[0], a[1], b[0], b[1], eps)) {
      return true;
    }
    if (a[1] <= py) {
      if (
        b[1] > py &&
        (b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1]) > 0
      ) {
        winding += 1;
      }
    } else if (
      b[1] <= py &&
      (b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1]) < 0
    ) {
      winding -= 1;
    }
  }
  return winding !== 0;
}

/**
 * Computes the first containing contour index for each city (`-1` if outside all contours).
 */
export function computeCityContourIndexes(
  cityLonLatRadians: Float32Array,
  contours: ContourNVectorsResult,
): Int32Array {
  const cityCount = cityLonLatRadians.length / 2;
  const result = new Int32Array(cityCount);
  result.fill(-1);

  for (let c = 0; c < cityCount; c += 1) {
    const lon = cityLonLatRadians[c * 2];
    const lat = cityLonLatRadians[c * 2 + 1];
    const pUnit = lonLatToUnitEcef(lon, lat);
    let basis: TangentBasis | null = null;

    for (const meta of contours.contourMeta) {
      const cosDist =
        pUnit[0] * meta.capCenter[0] +
        pUnit[1] * meta.capCenter[1] +
        pUnit[2] * meta.capCenter[2];
      if (cosDist < meta.capCosRadius) {
        continue;
      }

      if (!basis) {
        basis = buildTangentBasis(pUnit);
      }
      const ring2D: [number, number][] = new Array(meta.size);
      for (let i = 0; i < meta.size; i += 1) {
        const base = (meta.offset + i) * 4;
        const vUnit: UnitVec3 = [
          contours.contourPoints[base],
          contours.contourPoints[base + 1],
          contours.contourPoints[base + 2],
        ];
        ring2D[i] = projectWithBasis(vUnit, basis);
      }

      if (pointInRing2D(0, 0, ring2D, 1e-12)) {
        result[c] = meta.contourIndex;
        break;
      }
    }
  }

  return result;
}

const GOLDEN_RATIO = (1 + Math.sqrt(5)) / 2;
const RAD_TO_DEG = 180 / Math.PI;

function generateFibonacciInnerPoints(
  spacingDeg: number,
  lonMin: number,
  lonMax: number,
  latMin: number,
  latMax: number,
): [number, number][] {
  const d = Math.max(0.1, spacingDeg);
  const numPoints = Math.max(16, Math.round((360 / d) ** 2 / Math.PI));
  const getPntIdx = (latDeg: number) =>
    (numPoints * (Math.cos((latDeg + 90) * DEG_TO_RAD) + 1)) / 2;
  const idxStart = Math.max(0, Math.ceil(getPntIdx(latMax)));
  const idxEnd = Math.min(numPoints - 1, Math.floor(getPntIdx(latMin)));

  const pts: [number, number][] = [];
  for (let i = idxStart; i <= idxEnd; i += 1) {
    const lon = (((i / GOLDEN_RATIO) * 360) % 360) - 180;
    if (lon < lonMin || lon > lonMax) continue;
    const t = Math.max(-1, Math.min(1, (2 * i) / numPoints - 1));
    const lat = Math.acos(t) * RAD_TO_DEG - 90;
    pts.push([lon, lat]);
  }
  return pts;
}

/**
 * Tessellates all contours into a deterministic unit ECEF triangle mesh (`REQ-GEN-006`)
 * using a spherical Fibonacci lattice for interior point densification.
 */
export function tessellateContours(
  contours: ContourNVectorsResult,
  options: { readonly spacingRadians: number },
): CountryMeshTopology {
  const spacingDeg = Math.max(0.1, options.spacingRadians * RAD_TO_DEG);
  const allVertices: number[] = [];
  const allUvs: number[] = [];
  const allIndices: number[] = [];

  for (const meta of contours.contourMeta) {
    const extDeg: [number, number][] = new Array(meta.size);
    let lonMin = Number.POSITIVE_INFINITY;
    let lonMax = Number.NEGATIVE_INFINITY;
    let latMin = Number.POSITIVE_INFINITY;
    let latMax = Number.NEGATIVE_INFINITY;

    for (let i = 0; i < meta.size; i += 1) {
      const base = (meta.offset + i) * 4;
      const ux = contours.contourPoints[base];
      const uy = contours.contourPoints[base + 1];
      const uz = contours.contourPoints[base + 2];
      const lonDeg = Math.atan2(uy, ux) * RAD_TO_DEG;
      const latDeg = Math.asin(Math.max(-1, Math.min(1, uz))) * RAD_TO_DEG;
      extDeg[i] = [lonDeg, latDeg];
      if (lonDeg < lonMin) lonMin = lonDeg;
      if (lonDeg > lonMax) lonMax = lonDeg;
      if (latDeg < latMin) latMin = latDeg;
      if (latDeg > latMax) latMax = latDeg;
    }

    const holesDeg: [number, number][][] = meta.holeRings.map((hole) =>
      hole.map(([lonRad, latRad]) => [
        lonRad * RAD_TO_DEG,
        latRad * RAD_TO_DEG,
      ]),
    );

    const points2D: [number, number][] = [...extDeg];
    for (const h of holesDeg) {
      for (const pt of h) {
        points2D.push(pt);
      }
    }

    const candidates = generateFibonacciInnerPoints(
      spacingDeg,
      lonMin,
      lonMax,
      latMin,
      latMax,
    );
    for (const [lon, lat] of candidates) {
      const insideExt = pointInRing2D(lon, lat, extDeg, 1e-9);
      const insideHole = holesDeg.some((h) => pointInRing2D(lon, lat, h, 1e-9));
      if (insideExt && !insideHole) {
        points2D.push([lon, lat]);
      }
    }

    const delaunay = Delaunator.from(points2D);
    const baseVertex = allVertices.length / 3;

    for (const [lonDeg, latDeg] of points2D) {
      const u = lonLatToUnitEcef(lonDeg * DEG_TO_RAD, latDeg * DEG_TO_RAD);
      allVertices.push(u[0], u[1], u[2]);
      allUvs.push((lonDeg + 180) / 360, (latDeg + 90) / 180);
    }

    for (let t = 0; t < delaunay.triangles.length; t += 3) {
      const ia = delaunay.triangles[t];
      const ib = delaunay.triangles[t + 1];
      const ic = delaunay.triangles[t + 2];
      const cx = (points2D[ia][0] + points2D[ib][0] + points2D[ic][0]) / 3;
      const cy = (points2D[ia][1] + points2D[ib][1] + points2D[ic][1]) / 3;

      const insideExt = pointInRing2D(cx, cy, extDeg, 1e-9);
      const insideHole = holesDeg.some((h) => pointInRing2D(cx, cy, h, 1e-9));
      if (insideExt && !insideHole) {
        allIndices.push(baseVertex + ia, baseVertex + ib, baseVertex + ic);
      }
    }
  }

  return {
    vertices: new Float64Array(allVertices),
    indices: new Uint32Array(allIndices),
    uvs: new Float32Array(allUvs),
    vertexCount: allVertices.length / 3,
    triangleCount: allIndices.length / 3,
  };
}
