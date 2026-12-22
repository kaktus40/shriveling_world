/**
 * L8 generator `contour-nvectors` (REQ-GEN-004).
 * Parses GeoJSON Polygon/MultiPolygon rings, opens standard closed GeoJSON
 * rings, densifies by angular threshold (`maxSegmentRad`), and stores unit
 * ECEF n-vectors in a vec4 layout `[x, y, z, contourIndex]`. Output rings are
 * open (no duplicated closing point) and metadata records contour offsets,
 * feature/polygon/ring indices, and source names.
 */
import type { GeneratorManifest } from "../../contracts/manifest";
import type { DatasetFileInput } from "../../core/data/dataset-files";
import { DataError } from "../../core/data/errors";
import {
  angularDistance,
  lonLatToNvector,
  type NVector,
  normalizeVector,
  slerpUnit,
} from "../../geometry/sphere";
import { RESOURCES } from "../resources";

/** One normalized open contour ring (unit n-vectors, no closing duplicate). */
export interface ParsedContourRing {
  readonly featureIndex: number;
  readonly polygonIndex: number;
  readonly ringIndex: number;
  readonly sourceName: string;
  readonly points: readonly NVector[];
}

/** Compact contour metadata aligned with `contourPoints` vec4 layout. */
export interface ContourMeta {
  readonly contourCount: number;
  readonly pointCount: number;
  /** Point-unit offsets: contour `i` starts at `offsets[i]`, ends at `offsets[i+1]`. */
  readonly offsets: Int32Array;
  readonly featureIndices: Int32Array;
  readonly polygonIndices: Int32Array;
  readonly ringIndices: Int32Array;
  /** Source GeoJSON name aligned per contour. */
  readonly sourceNames: readonly string[];
}

/** Output of the contour-nvectors generator. */
export interface ContourPointCloud {
  /** Flat vec4: `[x, y, z, contourIndex]`, 4 floats per point. */
  readonly contourPoints: Float64Array;
  readonly contourMeta: ContourMeta;
}

/** Input contract for `contour-nvectors`. */
export interface ContourNvectorsInput {
  readonly geojsonContours: readonly DatasetFileInput[];
  readonly maxSegmentRad: number;
}

const DEG_TO_RAD = Math.PI / 180;
const CLOSED_TOLERANCE_SQ = 1e-24;

function invalid(message: string, source?: string): DataError {
  return new DataError("DATASET_INVALID", message, {
    ...(source === undefined ? {} : { source }),
    fatal: true,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseRingCoordinates(
  rawRing: unknown,
  sourceName: string,
  featureIndex: number,
  polygonIndex: number,
  ringIndex: number,
): NVector[] {
  if (!Array.isArray(rawRing)) {
    throw invalid(
      `Invalid contour ring in ${sourceName} (feature ${featureIndex}, polygon ${polygonIndex}, ring ${ringIndex})`,
      sourceName,
    );
  }
  const points: NVector[] = [];
  for (const rawCoordinate of rawRing) {
    if (!Array.isArray(rawCoordinate) || rawCoordinate.length < 2) {
      throw invalid(`Invalid contour coordinate in ${sourceName}`, sourceName);
    }
    const lon = rawCoordinate[0];
    const lat = rawCoordinate[1];
    if (
      typeof lon !== "number" ||
      typeof lat !== "number" ||
      !Number.isFinite(lon) ||
      !Number.isFinite(lat)
    ) {
      throw invalid(
        `Non-finite contour coordinate in ${sourceName}`,
        sourceName,
      );
    }
    if (lon < -180 || lon > 180 || lat < -90 || lat > 90) {
      throw invalid(
        `Contour coordinate out of range in ${sourceName}`,
        sourceName,
      );
    }
    points.push(lonLatToNvector(lon * DEG_TO_RAD, lat * DEG_TO_RAD));
  }
  if (points.length < 3) {
    throw invalid(
      `Contour ring must have at least 3 vertices in ${sourceName}`,
      sourceName,
    );
  }
  // GeoJSON rings are closed: remove the duplicated closing vertex.
  const first = points[0] as NVector;
  const last = points[points.length - 1] as NVector;
  const dx = (first[0] as number) - (last[0] as number);
  const dy = (first[1] as number) - (last[1] as number);
  const dz = (first[2] as number) - (last[2] as number);
  if (dx * dx + dy * dy + dz * dz <= CLOSED_TOLERANCE_SQ) {
    points.pop();
  }
  if (points.length < 3) {
    throw invalid(
      `Contour ring must have at least 3 distinct vertices in ${sourceName}`,
      sourceName,
    );
  }
  return points;
}

function polygonsFromGeometry(
  geometry: unknown,
  sourceName: string,
  featureIndex: number,
): readonly (readonly unknown[])[] {
  if (!isRecord(geometry)) return [];
  if (geometry.type === "Polygon") {
    if (!Array.isArray(geometry.coordinates)) {
      throw invalid(`Invalid Polygon coordinates in ${sourceName}`, sourceName);
    }
    return [geometry.coordinates as readonly unknown[]];
  }
  if (geometry.type === "MultiPolygon") {
    if (!Array.isArray(geometry.coordinates)) {
      throw invalid(
        `Invalid MultiPolygon coordinates in ${sourceName}`,
        sourceName,
      );
    }
    return geometry.coordinates as readonly (readonly unknown[])[];
  }
  return [];
}

function ringsFromGeometry(
  geometry: unknown,
  sourceName: string,
  featureIndex: number,
): ParsedContourRing[] {
  const polygons = polygonsFromGeometry(geometry, sourceName, featureIndex);
  const rings: ParsedContourRing[] = [];
  polygons.forEach((polygon, polygonIndex) => {
    if (!Array.isArray(polygon)) {
      throw invalid(
        `Invalid polygon ring list in ${sourceName} (feature ${featureIndex})`,
        sourceName,
      );
    }
    polygon.forEach((rawRing, ringIndex) => {
      rings.push({
        featureIndex,
        polygonIndex,
        ringIndex,
        sourceName,
        points: parseRingCoordinates(
          rawRing,
          sourceName,
          featureIndex,
          polygonIndex,
          ringIndex,
        ),
      });
    });
  });
  return rings;
}

/**
 * Extracts deterministic open contour rings from GeoJSON sources.
 * Sources are processed in input order; features, polygons, and rings keep
 * their source order. Non-polygon features are ignored.
 * @param sources - GeoJSON file sources (name + text).
 * @returns Open rings of unit n-vectors with feature/polygon/ring metadata.
 */
export function parseGeoJsonContours(
  sources: readonly DatasetFileInput[],
): ParsedContourRing[] {
  const rings: ParsedContourRing[] = [];
  sources.forEach((source) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(source.text);
    } catch {
      throw invalid(`Invalid GeoJSON JSON in ${source.name}`, source.name);
    }
    if (!isRecord(parsed)) {
      throw invalid(`Invalid GeoJSON root in ${source.name}`, source.name);
    }
    if (parsed.type === "FeatureCollection") {
      const features = parsed.features;
      if (!Array.isArray(features)) {
        throw invalid(
          `FeatureCollection features must be an array in ${source.name}`,
          source.name,
        );
      }
      features.forEach((feature, featureIndex) => {
        if (!isRecord(feature)) return;
        rings.push(
          ...ringsFromGeometry(feature.geometry, source.name, featureIndex),
        );
      });
      return;
    }
    if (parsed.type === "Feature") {
      rings.push(...ringsFromGeometry(parsed.geometry, source.name, 0));
      return;
    }
    if (parsed.type === "Polygon" || parsed.type === "MultiPolygon") {
      rings.push(...ringsFromGeometry(parsed, source.name, 0));
      return;
    }
    throw invalid(
      `Unsupported GeoJSON geometry in ${source.name}: ${String(parsed.type)}`,
      source.name,
    );
  });
  return rings;
}

/**
 * Densifies open rings by angular threshold and builds vec4 n-vector output.
 * @param rings - Open rings (first == last is rejected as closed-ring input).
 * @param maxSegmentRad - Maximum angular step per densified segment (radians, > 0).
 * @returns Interleaved vec4 points and compact contour metadata.
 */
export function buildContourPointsFromRings(
  rings: readonly ParsedContourRing[],
  maxSegmentRad: number,
): ContourPointCloud {
  if (!Number.isFinite(maxSegmentRad) || maxSegmentRad <= 0) {
    throw invalid("maxSegmentRad must be finite and positive");
  }
  const densified: NVector[][] = [];
  let totalPoints = 0;
  for (const ring of rings) {
    const points = ring.points;
    if (points.length < 3) {
      throw invalid(
        `Contour ring must have at least 3 vertices in ${ring.sourceName}`,
        ring.sourceName,
      );
    }
    const first = points[0] as NVector;
    const last = points[points.length - 1] as NVector;
    if (angularDistance(first, last) <= 1e-12) {
      throw invalid(
        `Closed contour ring rejected; rings must be open in ${ring.sourceName}`,
        ring.sourceName,
      );
    }
    for (const point of points) {
      if (
        !Number.isFinite(point[0]) ||
        !Number.isFinite(point[1]) ||
        !Number.isFinite(point[2]) ||
        Math.hypot(point[0], point[1], point[2]) < 1e-12
      ) {
        throw invalid(
          `Invalid contour n-vector in ${ring.sourceName}`,
          ring.sourceName,
        );
      }
    }
    const ringPoints: NVector[] = [];
    for (let i = 0; i < points.length; i += 1) {
      const a = normalizeVector(points[i] as NVector);
      const b = normalizeVector(points[(i + 1) % points.length] as NVector);
      const theta = angularDistance(a, b);
      if (theta <= 1e-14) continue;
      const steps = Math.max(1, Math.ceil(theta / maxSegmentRad));
      for (let step = 0; step < steps; step += 1) {
        ringPoints.push(step === 0 ? a : slerpUnit(a, b, step / steps));
      }
    }
    if (ringPoints.length < 3) {
      throw invalid(
        `Contour ring is degenerate in ${ring.sourceName}`,
        ring.sourceName,
      );
    }
    densified.push(ringPoints);
    totalPoints += ringPoints.length;
  }

  const contourPoints = new Float64Array(totalPoints * 4);
  const offsets = new Int32Array(densified.length + 1);
  const featureIndices = new Int32Array(densified.length);
  const polygonIndices = new Int32Array(densified.length);
  const ringIndices = new Int32Array(densified.length);
  const sourceNames: string[] = [];
  let cursor = 0;
  densified.forEach((ringPoints, contourIndex) => {
    offsets[contourIndex] = cursor;
    const ring = rings[contourIndex] as ParsedContourRing;
    featureIndices[contourIndex] = ring.featureIndex;
    polygonIndices[contourIndex] = ring.polygonIndex;
    ringIndices[contourIndex] = ring.ringIndex;
    sourceNames.push(ring.sourceName);
    for (const point of ringPoints) {
      contourPoints[cursor * 4] = point[0];
      contourPoints[cursor * 4 + 1] = point[1];
      contourPoints[cursor * 4 + 2] = point[2];
      contourPoints[cursor * 4 + 3] = contourIndex;
      cursor += 1;
    }
  });
  offsets[densified.length] = cursor;
  return {
    contourPoints,
    contourMeta: {
      contourCount: densified.length,
      pointCount: cursor,
      offsets,
      featureIndices,
      polygonIndices,
      ringIndices,
      sourceNames,
    },
  };
}

/**
 * Computes contour n-vectors from GeoJSON sources.
 * @param input - GeoJSON sources and maximum angular segment threshold.
 * @returns Deterministic contour point cloud and metadata.
 */
export function computeContourNvectors(
  input: ContourNvectorsInput,
): ContourPointCloud {
  const rings = parseGeoJsonContours(input.geojsonContours);
  return buildContourPointsFromRings(rings, input.maxSegmentRad);
}

/** Manifest for `contour-nvectors` (REQ-GEN-004). */
export const contourNvectorsManifest: GeneratorManifest = {
  id: "contour-nvectors",
  version: "1.0.0",
  kind: "cpu",
  ownerModule: "src/compute/generators/contour-nvectors.ts",
  inputs: [RESOURCES.geojsonContours, RESOURCES.maxSegmentRad],
  outputs: [RESOURCES.contourPoints, RESOURCES.contourMeta],
  dependencies: [],
  bindings: [
    {
      name: "geojsonContours",
      access: "read",
      format: "geojson",
      location: "cpu",
    },
    { name: "maxSegmentRad", access: "read", format: "f64", location: "cpu" },
    {
      name: "contourPoints",
      access: "write",
      format: "f64x4",
      location: "cpu",
    },
    { name: "contourMeta", access: "write", format: "struct", location: "cpu" },
  ],
  scopes: ["dataset"],
  sizePolicy: { kind: "derived", owner: "orchestrator", maxBounds: {} },
  numeric: {
    units: "unit-sphere",
    precision: "f64",
    toleranceClass: "1e-6",
    tieBreak: ["source-order", "feature-order", "polygon-order", "ring-order"],
  },
  triggers: ["dataset.source", "contour.maxSegmentRad"],
  validation: ["open-rings", "closed-ring-rejection", "finite-unit-vectors"],
  debug: {
    readback: true,
    timingLabels: ["contour-nvectors"],
    metrics: ["contourCount", "pointCount"],
  },
};
