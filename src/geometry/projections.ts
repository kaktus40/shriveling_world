/**
 * @module src/geometry/projections
 * Canonical geographic projections matching the historical model (`PROJECTION_ENUM`):
 * `globe`, `equirectangular`, `mercator`, `winkel`, `eckert`, `vanDerGrinten`, `conicEquidistant`.
 * Used by `country-projection`, `cone-projection`, and `curve-projection`.
 */

import type { ProjectionConfig } from "../contracts/index.js";

/** All supported geographic projection identifiers. */
export const PROJECTION_IDS = [
  "globe",
  "equirectangular",
  "mercator",
  "winkel",
  "eckert",
  "vanDerGrinten",
  "conicEquidistant",
] as const;

export type ProjectionId = (typeof PROJECTION_IDS)[number];

const ECKERT_CONST = 2.267508027238226;
const ECKERT_DELTA_CONST = 2.5707963267948966;
const ECKERT_ITERATIONS = 20;
const STD_PARALLEL_1 = Math.PI / 6;
const STD_PARALLEL_2 = Math.PI / 3;

/**
 * Projects geodetic `[lonRad, latRad, heightMeters]` into display meters `[x, y, z]`.
 *
 * @param lon - Longitude in radians `[-π, π]`.
 * @param lat - Latitude in radians `[-π/2, π/2]`.
 * @param h - Altitude/extrusion height in meters (negative goes inward toward Earth center).
 * @param kind - Projection identifier (`globe`, `equirectangular`, `mercator`, `winkel`, `eckert`, `vanDerGrinten`, `conicEquidistant`).
 * @param R - Earth radius in meters (default `6_371_000`).
 * @returns Projected 3D point `[x, y, z]` in meters.
 *
 * @remarks
 * For `globe`, returns canonical ECEF coordinates `(X, Y, Z)` where `Z` is North.
 * For 2D projections, `(x, y)` are map-plane coordinates in meters and `z = h`.
 *
 * @example
 * ```ts
 * const [x, y, z] = projectLonLatHeight(0, Math.PI / 4, 0, "mercator", 6_371_000);
 * ```
 */
export function projectLonLatHeight(
  lon: number,
  lat: number,
  h: number,
  kind: string,
  R: number,
): [number, number, number] {
  if (kind === "equirectangular") {
    return [R * lon, R * lat, h];
  }
  if (kind === "mercator") {
    const clampedLat = Math.max(-1.4835, Math.min(1.4835, lat));
    return [R * lon, R * Math.log(Math.tan(Math.PI / 4 + clampedLat / 2)), h];
  }
  if (kind === "winkel") {
    const cosPhi = Math.cos(lat);
    const sinPhi = Math.sin(lat);
    const alpha = Math.acos(
      Math.max(-1, Math.min(1, cosPhi * Math.cos(lon / 2))),
    );
    const sincAlpha = Math.abs(alpha) < 1e-7 ? 1 : Math.sin(alpha) / alpha;
    const x = ((lon + (2 * cosPhi * Math.sin(lon / 2)) / sincAlpha) * R) / 2;
    const y = ((lat + sinPhi / sincAlpha) * R) / 2;
    return [x, y, h];
  }
  if (kind === "eckert") {
    let theta = lat;
    for (let i = 0; i < ECKERT_ITERATIONS; i += 1) {
      const denom = 1 + Math.cos(theta);
      if (Math.abs(denom) < 1e-7) break;
      theta -=
        (theta + Math.sin(theta) - ECKERT_DELTA_CONST * Math.sin(lat)) / denom;
    }
    const x = (lon * (1 + Math.cos(theta)) * R) / ECKERT_CONST;
    const y = (2 * theta * R) / ECKERT_CONST;
    return [x, y, h];
  }
  if (kind === "vanDerGrinten") {
    const absLat = Math.abs(lat);
    const theta = Math.asin(Math.min(1, (2 * absLat) / Math.PI));
    if (Math.abs(lon) < 1e-6 || Math.abs(theta - Math.PI / 2) < 1e-6) {
      return [0, Math.sign(lat) * Math.PI * R * Math.tan(theta / 2), h];
    }
    if (absLat < 1e-6) {
      return [lon * R, 0, h];
    }
    const A = 0.5 * Math.abs(Math.PI / lon - lon / Math.PI);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const G = cosT / (sinT + cosT - 1);
    const P = G * (2 / sinT - 1);
    const Q = A * A + G;
    const AA = A * A;
    const PP = P * P;
    const denom = PP + AA;
    const xTerm = Math.max(0, (A * (G - PP)) ** 2 - denom * (G * G - PP));
    const yTerm = Math.max(0, (AA + 1) * denom - Q * Q);
    const x =
      (Math.sign(lon) * Math.PI * R * (A * (G - PP) + Math.sqrt(xTerm))) /
      denom;
    const y =
      (Math.sign(lat) * Math.PI * R * Math.abs(P * Q - A * Math.sqrt(yTerm))) /
      denom;
    return [x, y, h];
  }
  if (kind === "conicEquidistant") {
    const n =
      (Math.cos(STD_PARALLEL_1) - Math.cos(STD_PARALLEL_2)) /
      (STD_PARALLEL_2 - STD_PARALLEL_1);
    const G = Math.cos(STD_PARALLEL_1) / n + STD_PARALLEL_1;
    const rho0 = G;
    const theta = n * lon;
    const rho = G - lat;
    return [rho * Math.sin(theta) * R, (rho0 - rho * Math.cos(theta)) * R, h];
  }

  // Default: "globe" (ECEF)
  const r = R + h;
  const cosLat = Math.cos(lat);
  return [
    r * cosLat * Math.cos(lon),
    r * cosLat * Math.sin(lon),
    r * Math.sin(lat),
  ];
}

/**
 * Projects ECEF `(x, y, z)` meters using `kind`.
 */
export function projectEcefPoint(
  x: number,
  y: number,
  z: number,
  kind: string,
  R: number,
): [number, number, number] {
  if (kind === "globe") {
    return [x, y, z];
  }
  const r = Math.hypot(x, y, z) || R;
  const lon = Math.atan2(y, x);
  const lat = Math.asin(Math.max(-1, Math.min(1, z / r)));
  return projectLonLatHeight(lon, lat, r - R, kind, R);
}

/**
 * Blends `mix(projStart, projEnd, percent / 100)` from ECEF `(x, y, z)`.
 *
 * @param x - ECEF X coordinate in meters.
 * @param y - ECEF Y coordinate in meters.
 * @param z - ECEF Z coordinate in meters (North Pole axis).
 * @param projection - Active start/end projection pair and blend percentage `[0..100]`.
 * @param R - Earth radius in meters.
 * @returns Blended 3D point `[px, py, pz]` in meters.
 */
export function blendEcefPoint(
  x: number,
  y: number,
  z: number,
  projection: ProjectionConfig,
  R: number,
): [number, number, number] {
  const t = Math.max(0, Math.min(1, projection.percent / 100));
  const [sx, sy, sz] = projectEcefPoint(x, y, z, projection.start, R);
  if (t <= 0 || projection.start === projection.end) {
    return [sx, sy, sz];
  }
  const [ex, ey, ez] = projectEcefPoint(x, y, z, projection.end, R);
  return [sx + (ex - sx) * t, sy + (ey - sy) * t, sz + (ez - sz) * t];
}

/**
 * Blends `mix(projStart, projEnd, percent / 100)` from `(lonRad, latRad, heightMeters)`.
 */
export function blendLonLatHeight(
  lon: number,
  lat: number,
  h: number,
  projection: ProjectionConfig,
  R: number,
): [number, number, number] {
  const t = Math.max(0, Math.min(1, projection.percent / 100));
  const [sx, sy, sz] = projectLonLatHeight(lon, lat, h, projection.start, R);
  if (t <= 0 || projection.start === projection.end) {
    return [sx, sy, sz];
  }
  const [ex, ey, ez] = projectLonLatHeight(lon, lat, h, projection.end, R);
  return [sx + (ex - sx) * t, sy + (ey - sy) * t, sz + (ez - sz) * t];
}
