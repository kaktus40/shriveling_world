/**
 * @module src/ui/export-geometry
 * Shared geometry projection and curve-haul classification helpers for
 * Wavefront OBJ and binary glTF 2.0 (`.glb`) scene exports.
 */

import { EARTH_RADIUS_METERS } from "../compute/generators/static-city-matrices/generator.js";
import type { ProjectionConfig } from "../contracts/index.js";
import { projectLonLatHeight } from "../geometry/projections.js";

/** Scale factor converting meters to Blender-friendly units (`R = 100`). */
export const EXPORT_SCENE_SCALE = 100 / EARTH_RADIUS_METERS;

/** Shared input payload for scene model exporters. */
export interface SceneExportInput {
  readonly projection: ProjectionConfig;
  readonly zCoeff: number;
  readonly includeCountries: boolean;
  readonly countries?: {
    readonly vertices: Float32Array;
    readonly indices: Uint32Array;
    readonly uvs: Float32Array;
  } | null;
  readonly cones?: {
    readonly vertices: Float32Array;
    readonly indices: Uint32Array;
    readonly uvs: Float32Array;
  } | null;
  readonly saddles?: {
    readonly vertices: Float32Array;
    readonly indices: Uint32Array;
  } | null;
  readonly curves?: {
    readonly activeCurveCount: number;
    readonly pointsPerCurve: number;
    readonly vertices: Float32Array;
    readonly thetaRadians?: Float32Array;
  } | null;
}

/** Projects an unprojected ECEF point into Y-up scene coordinates `(X, Z, -Y)`. */
export function projectEcefToScene(
  x: number,
  y: number,
  z: number,
  projection: ProjectionConfig,
  zCoeff: number,
): [number, number, number] {
  const r = Math.hypot(x, y, z) || EARTH_RADIUS_METERS;
  const lon = Math.atan2(y, x);
  const lat = Math.asin(Math.max(-1, Math.min(1, z / r)));
  const rawH = r - EARTH_RADIUS_METERS;

  const evalMode = (
    mode: ProjectionConfig["start"],
  ): [number, number, number] => {
    if (mode === "globe") return [x, y, z];
    return projectLonLatHeight(
      lon,
      lat,
      rawH * zCoeff,
      mode,
      EARTH_RADIUS_METERS,
    );
  };

  const s = evalMode(projection.start);
  let px = s[0];
  let py = s[1];
  let pz = s[2];
  const t = Math.max(0, Math.min(1, projection.percent / 100));
  if (t > 0 && projection.start !== projection.end) {
    const e = evalMode(projection.end);
    px = s[0] + (e[0] - s[0]) * t;
    py = s[1] + (e[1] - s[1]) * t;
    pz = s[2] + (e[2] - s[2]) * t;
  }
  return [
    px * EXPORT_SCENE_SCALE,
    pz * EXPORT_SCENE_SCALE,
    -py * EXPORT_SCENE_SCALE,
  ];
}

/** Projects `[lonRad, latRad, heightMeters]` into Y-up scene coordinates `(X, Z, -Y)`. */
export function projectLonLatHToScene(
  lon: number,
  lat: number,
  h: number,
  projection: ProjectionConfig,
  zCoeff: number,
): [number, number, number] {
  const evalMode = (
    mode: ProjectionConfig["start"],
  ): [number, number, number] => {
    if (mode === "globe") {
      return projectLonLatHeight(lon, lat, h, "globe", EARTH_RADIUS_METERS);
    }
    return projectLonLatHeight(lon, lat, h * zCoeff, mode, EARTH_RADIUS_METERS);
  };

  const s = evalMode(projection.start);
  let px = s[0];
  let py = s[1];
  let pz = s[2];
  const t = Math.max(0, Math.min(1, projection.percent / 100));
  if (t > 0 && projection.start !== projection.end) {
    const e = evalMode(projection.end);
    px = s[0] + (e[0] - s[0]) * t;
    py = s[1] + (e[1] - s[1]) * t;
    pz = s[2] + (e[2] - s[2]) * t;
  }
  return [
    px * EXPORT_SCENE_SCALE,
    pz * EXPORT_SCENE_SCALE,
    -py * EXPORT_SCENE_SCALE,
  ];
}

/** Splits active curve indices into short-haul (`< 2000 km`) and long-haul (`>= 2000 km`). */
export function splitCurveHaulIndices(
  curves: NonNullable<SceneExportInput["curves"]>,
): { shortIndices: number[]; longIndices: number[] } {
  const shortIndices: number[] = [];
  const longIndices: number[] = [];
  const thetaLimit = 2_000_000 / EARTH_RADIUS_METERS;
  for (let c = 0; c < curves.activeCurveCount; c += 1) {
    const p0 = c * curves.pointsPerCurve * 3;
    const pEnd = (c * curves.pointsPerCurve + curves.pointsPerCurve - 1) * 3;
    const dx = curves.vertices[pEnd + 0] - curves.vertices[p0 + 0];
    const dy = curves.vertices[pEnd + 1] - curves.vertices[p0 + 1];
    const dz = curves.vertices[pEnd + 2] - curves.vertices[p0 + 2];
    const chord = Math.hypot(dx, dy, dz);
    const theta =
      curves.thetaRadians?.[c] ??
      2 * Math.asin(Math.min(1, chord / (2 * EARTH_RADIUS_METERS)));
    if (theta < thetaLimit) {
      shortIndices.push(c);
    } else {
      longIndices.push(c);
    }
  }
  return { shortIndices, longIndices };
}
