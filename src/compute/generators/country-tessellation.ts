/**
 * L8 generator `country-tessellation` (REQ-GEN-006).
 * Groups contour rings into polygons (exterior + holes), densifies polygon
 * interiors with a deterministic staggered lattice projected on a local
 * azimuthal-equidistant tangent plane, triangulates with Delaunator, and
 * filters triangles whose spherical centroid lies outside the polygon or
 * inside a hole. Vertices are unit ECEF n-vectors (stride 3).
 */
import Delaunator from "delaunator";
import type { GeneratorManifest } from "../../contracts/manifest";
import { DataError } from "../../core/data/errors";
import {
  angularDistance,
  cross,
  dot,
  type NVector,
  normalizeVector,
  pointInSphericalRing,
} from "../../geometry/sphere";
import { RESOURCES } from "../resources";
import type { ContourMeta } from "./contour-nvectors";

/** Input contract for `country-tessellation`. */
export interface CountryTessellationInput {
  readonly contourPoints: Float64Array;
  readonly contourMeta: ContourMeta;
  /** Interior densification spacing on the unit sphere (radians, > 0). */
  readonly spacing: number;
}

/** Validated triangulated country mesh topology. */
export interface CountryMeshTopology {
  /** Unit n-vector vertices `[x, y, z]`, stride 3. */
  readonly vertices: Float64Array;
  /** Triangle vertex indices into `vertices`, 3 per triangle. */
  readonly indices: Uint32Array;
  readonly vertexCount: number;
  readonly triangleCount: number;
}

function invalid(message: string): DataError {
  return new DataError("DATASET_INVALID", message, { fatal: true });
}

interface PolygonRings {
  readonly featureIndex: number;
  readonly polygonIndex: number;
  readonly exterior: number;
  readonly holes: readonly number[];
}

function groupRings(meta: ContourMeta): PolygonRings[] {
  if (meta.offsets.length !== meta.contourCount + 1) {
    throw invalid("contourMeta offsets length must be contourCount + 1");
  }
  if (
    meta.featureIndices.length !== meta.contourCount ||
    meta.polygonIndices.length !== meta.contourCount ||
    meta.ringIndices.length !== meta.contourCount
  ) {
    throw invalid("contourMeta ring arrays must align with contourCount");
  }
  const polygons: PolygonRings[] = [];
  const byKey = new Map<string, { exterior?: number; holes: number[] }>();
  for (let contour = 0; contour < meta.contourCount; contour += 1) {
    const key = `${meta.featureIndices[contour]}|${meta.polygonIndices[contour]}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = { holes: [] };
      byKey.set(key, entry);
      polygons.push({
        featureIndex: meta.featureIndices[contour] as number,
        polygonIndex: meta.polygonIndices[contour] as number,
        exterior: -1,
        holes: [],
      });
    }
    if ((meta.ringIndices[contour] as number) === 0) {
      if (entry.exterior !== undefined) {
        throw invalid("Duplicate exterior ring for one polygon");
      }
      entry.exterior = contour;
    } else {
      entry.holes.push(contour);
    }
  }
  return polygons.map((polygon) => {
    const key = `${polygon.featureIndex}|${polygon.polygonIndex}`;
    const entry = byKey.get(key);
    if (!entry || entry.exterior === undefined) {
      throw invalid("Polygon is missing an exterior ring");
    }
    return {
      featureIndex: polygon.featureIndex,
      polygonIndex: polygon.polygonIndex,
      exterior: entry.exterior,
      holes: entry.holes,
    };
  });
}

function readRingPoints(
  contourPoints: Float64Array,
  meta: ContourMeta,
  contourIndex: number,
): NVector[] {
  const start = meta.offsets[contourIndex] as number;
  const end = meta.offsets[contourIndex + 1] as number;
  if (start < 0 || end < start || end > meta.pointCount) {
    throw invalid("contourMeta offsets are out of range");
  }
  const points: NVector[] = [];
  for (let p = start; p < end; p += 1) {
    const x = contourPoints[p * 4] as number;
    const y = contourPoints[p * 4 + 1] as number;
    const z = contourPoints[p * 4 + 2] as number;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      throw invalid("Non-finite contour point in tessellation input");
    }
    points.push(normalizeVector([x, y, z]));
  }
  if (points.length < 3) {
    throw invalid("Contour ring must have at least 3 points for tessellation");
  }
  return points;
}

function tangentBasis(center: NVector): { e1: NVector; e2: NVector } {
  const axis: NVector = Math.abs(center[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1 = normalizeVector(cross(axis, center));
  const e2 = cross(center, e1);
  return { e1, e2 };
}

function projectPoint(
  point: NVector,
  center: NVector,
  e1: NVector,
  e2: NVector,
): [number, number] {
  const cp = Math.max(-1, Math.min(1, dot(center, point)));
  const theta = Math.acos(cp);
  if (theta < 1e-14) return [0, 0];
  const sinTheta = Math.sin(theta);
  const tx = ((point[0] as number) - cp * (center[0] as number)) / sinTheta;
  const ty = ((point[1] as number) - cp * (center[1] as number)) / sinTheta;
  const tz = ((point[2] as number) - cp * (center[2] as number)) / sinTheta;
  return [
    theta *
      (tx * (e1[0] as number) +
        ty * (e1[1] as number) +
        tz * (e1[2] as number)),
    theta *
      (tx * (e2[0] as number) +
        ty * (e2[1] as number) +
        tz * (e2[2] as number)),
  ];
}

function unprojectPoint(
  x: number,
  y: number,
  center: NVector,
  e1: NVector,
  e2: NVector,
): NVector {
  const r = Math.hypot(x, y);
  if (r < 1e-15) return [...center];
  const sinR = Math.sin(r);
  const cosR = Math.cos(r);
  const direction = normalizeVector([
    x * (e1[0] as number) + y * (e2[0] as number),
    x * (e1[1] as number) + y * (e2[1] as number),
    x * (e1[2] as number) + y * (e2[2] as number),
  ]);
  return normalizeVector([
    cosR * (center[0] as number) + sinR * (direction[0] as number),
    cosR * (center[1] as number) + sinR * (direction[1] as number),
    cosR * (center[2] as number) + sinR * (direction[2] as number),
  ]);
}

function insidePolygon(
  point: NVector,
  contourPoints: Float64Array,
  offsets: Int32Array,
  exterior: number,
  holes: readonly number[],
): boolean {
  const extStart = offsets[exterior] as number;
  const extEnd = offsets[exterior + 1] as number;
  if (
    !pointInSphericalRing(contourPoints, extStart, extEnd - extStart, 4, point)
  ) {
    return false;
  }
  for (const hole of holes) {
    const start = offsets[hole] as number;
    const end = offsets[hole + 1] as number;
    if (pointInSphericalRing(contourPoints, start, end - start, 4, point)) {
      return false;
    }
  }
  return true;
}

function tessellatePolygon(
  polygon: PolygonRings,
  contourPoints: Float64Array,
  meta: ContourMeta,
  spacing: number,
): { vertices: NVector[]; triangles: [number, number, number][] } {
  const exteriorPoints = readRingPoints(contourPoints, meta, polygon.exterior);
  const holePoints = polygon.holes.map((hole) =>
    readRingPoints(contourPoints, meta, hole),
  );
  const boundaryPoints = [...exteriorPoints, ...holePoints.flat()];
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const point of exteriorPoints) {
    cx += point[0];
    cy += point[1];
    cz += point[2];
  }
  const center = normalizeVector([cx, cy, cz]);
  const { e1, e2 } = tangentBasis(center);

  const boundary2d = boundaryPoints.map((point) =>
    projectPoint(point, center, e1, e2),
  );
  const exterior2d = exteriorPoints.map((point) =>
    projectPoint(point, center, e1, e2),
  );
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [x, y] of exterior2d) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  const vertices: NVector[] = [...boundaryPoints];
  const coords2d: number[] = [];
  for (const [x, y] of boundary2d) {
    coords2d.push(x, y);
  }

  const rowStep = spacing * Math.sqrt(3) * 0.5;
  const rowCount = Math.max(1, Math.ceil((maxY - minY) / rowStep));
  for (let row = 0; row < rowCount; row += 1) {
    const y = minY + (row + 0.5) * rowStep;
    if (y > maxY) break;
    const offset = (row % 2) * 0.5 * spacing;
    for (let x = minX + offset + 0.25 * spacing; x < maxX; x += spacing) {
      const candidate = unprojectPoint(x, y, center, e1, e2);
      if (
        !insidePolygon(
          candidate,
          contourPoints,
          meta.offsets,
          polygon.exterior,
          polygon.holes,
        )
      ) {
        continue;
      }
      let tooClose = false;
      for (let i = 0; i < coords2d.length; i += 2) {
        const dx = x - (coords2d[i] as number);
        const dy = y - (coords2d[i + 1] as number);
        if (dx * dx + dy * dy <= (spacing * 1e-6) ** 2) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      vertices.push(candidate);
      coords2d.push(x, y);
    }
  }

  const triangles: [number, number, number][] = [];
  if (vertices.length >= 3) {
    const delaunay = new Delaunator(Float64Array.from(coords2d));
    const indices = delaunay.triangles;
    for (let t = 0; t < indices.length; t += 3) {
      const i0 = indices[t] as number;
      const i1 = indices[t + 1] as number;
      const i2 = indices[t + 2] as number;
      if (i0 === i1 || i1 === i2 || i0 === i2) continue;
      const v0 = vertices[i0] as NVector;
      const v1 = vertices[i1] as NVector;
      const v2 = vertices[i2] as NVector;
      const centroid = normalizeVector([
        (v0[0] as number) + (v1[0] as number) + (v2[0] as number),
        (v0[1] as number) + (v1[1] as number) + (v2[1] as number),
        (v0[2] as number) + (v1[2] as number) + (v2[2] as number),
      ]);
      if (
        !insidePolygon(
          centroid,
          contourPoints,
          meta.offsets,
          polygon.exterior,
          polygon.holes,
        )
      ) {
        continue;
      }
      triangles.push([i0, i1, i2]);
    }
  }
  return { vertices, triangles };
}

/**
 * Tessellates country polygons from contour n-vectors.
 * @param input - Contour points, contour metadata, and interior spacing (radians).
 * @returns Deterministic triangle topology with unit n-vector vertices.
 */
export function computeCountryTessellation(
  input: CountryTessellationInput,
): CountryMeshTopology {
  const { contourPoints, contourMeta, spacing } = input;
  if (!Number.isFinite(spacing) || spacing <= 0) {
    throw invalid("spacing must be finite and positive");
  }
  if (contourPoints.length % 4 !== 0) {
    throw invalid("contourPoints length must be a multiple of 4");
  }
  if (contourMeta.pointCount * 4 !== contourPoints.length) {
    throw invalid("contourMeta pointCount does not match contourPoints");
  }
  if (contourMeta.contourCount === 0) {
    return {
      vertices: new Float64Array(),
      indices: new Uint32Array(),
      vertexCount: 0,
      triangleCount: 0,
    };
  }
  const polygons = groupRings(contourMeta);
  const allVertices: NVector[] = [];
  const allTriangles: [number, number, number][] = [];
  for (const polygon of polygons) {
    const result = tessellatePolygon(
      polygon,
      contourPoints,
      contourMeta,
      spacing,
    );
    const baseVertex = allVertices.length;
    allVertices.push(...result.vertices);
    for (const [a, b, c] of result.triangles) {
      allTriangles.push([a + baseVertex, b + baseVertex, c + baseVertex]);
    }
  }
  const vertices = new Float64Array(allVertices.length * 3);
  allVertices.forEach((vertex, index) => {
    vertices[index * 3] = vertex[0];
    vertices[index * 3 + 1] = vertex[1];
    vertices[index * 3 + 2] = vertex[2];
  });
  const indices = new Uint32Array(allTriangles.length * 3);
  allTriangles.forEach((triangle, index) => {
    indices[index * 3] = triangle[0];
    indices[index * 3 + 1] = triangle[1];
    indices[index * 3 + 2] = triangle[2];
  });
  return {
    vertices,
    indices,
    vertexCount: allVertices.length,
    triangleCount: allTriangles.length,
  };
}

/** Manifest for `country-tessellation` (REQ-GEN-006). */
export const countryTessellationManifest: GeneratorManifest = {
  id: "country-tessellation",
  version: "1.0.0",
  kind: "cpu",
  ownerModule: "src/compute/generators/country-tessellation.ts",
  inputs: [RESOURCES.contourPoints, RESOURCES.contourMeta, RESOURCES.spacing],
  outputs: [RESOURCES.countryMeshTopology],
  dependencies: ["contour-nvectors"],
  bindings: [
    {
      name: "contourPoints",
      access: "read",
      format: "f64x4",
      location: "cpu",
    },
    { name: "contourMeta", access: "read", format: "struct", location: "cpu" },
    { name: "spacing", access: "read", format: "f64", location: "cpu" },
    {
      name: "countryMeshTopology",
      access: "write",
      format: "struct",
      location: "cpu",
    },
  ],
  scopes: ["dataset", "topology"],
  sizePolicy: { kind: "derived", owner: "orchestrator", maxBounds: {} },
  numeric: {
    units: "unit-sphere",
    precision: "f64",
    toleranceClass: "1e-5",
    tieBreak: ["contour-order", "lattice-row-major", "delaunay-index"],
  },
  triggers: ["dataset.source", "contour.points", "country.spacing"],
  validation: ["valid-triangles", "finite-vertices", "no-nan"],
  debug: {
    readback: true,
    timingLabels: ["country-tessellation"],
    metrics: ["vertexCount", "triangleCount"],
  },
};
