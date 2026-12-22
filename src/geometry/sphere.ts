/**
 * Spherical/geographic utilities for contour and tessellation generators.
 * Uses unit Earth-centered n-vectors (x,y,z) on the unit sphere; all angles
 * are radians. Pure math: no renderer, DOM, or core-state dependency.
 */

/** 3D unit n-vector on the unit sphere. */
export type NVector = [number, number, number];

/** Local right-handed North/East/Down basis at a geographic point. */
export interface NedBasis {
  readonly north: NVector;
  readonly east: NVector;
  readonly down: NVector;
}

/**
 * Builds the local NED basis at a geographic point (ECEF unit axes).
 * @param lonRad - Longitude east of Greenwich (radians).
 * @param latRad - Latitude north of equator (radians).
 * @returns Unit north, east, and down vectors with `north x east = down`.
 */
export function nedBasis(lonRad: number, latRad: number): NedBasis {
  const cosLat = Math.cos(latRad);
  const sinLat = Math.sin(latRad);
  const cosLon = Math.cos(lonRad);
  const sinLon = Math.sin(lonRad);
  return {
    north: [-sinLat * cosLon, -sinLat * sinLon, cosLat],
    east: [-sinLon, cosLon, 0],
    down: [-cosLat * cosLon, -cosLat * sinLon, -sinLat],
  };
}

/**
 * Converts longitude/latitude in radians to a unit ECEF n-vector.
 * @param lonRad - Longitude east of Greenwich (radians).
 * @param latRad - Latitude north of equator (radians).
 * @returns Unit vector `[cos(lat)cos(lon), cos(lat)sin(lon), sin(lat)]`.
 */
export function lonLatToNvector(lonRad: number, latRad: number): NVector {
  const cosLat = Math.cos(latRad);
  return [
    cosLat * Math.cos(lonRad),
    cosLat * Math.sin(lonRad),
    Math.sin(latRad),
  ];
}

/** Dot product of two 3D vectors. */
export function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  return (
    (a[0] as number) * (b[0] as number) +
    (a[1] as number) * (b[1] as number) +
    (a[2] as number) * (b[2] as number)
  );
}

/** Cross product of two 3D vectors. */
export function cross(a: ArrayLike<number>, b: ArrayLike<number>): NVector {
  const ax = a[0] as number;
  const ay = a[1] as number;
  const az = a[2] as number;
  const bx = b[0] as number;
  const by = b[1] as number;
  const bz = b[2] as number;
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

/**
 * Normalizes one 3D vector.
 * @param v - Non-zero input vector.
 * @returns Unit vector; zero input returns `[0, 0, 1]` deterministically.
 */
export function normalizeVector(v: ArrayLike<number>): NVector {
  const x = v[0] as number;
  const y = v[1] as number;
  const z = v[2] as number;
  const length = Math.hypot(x, y, z);
  if (length < 1e-15) return [0, 0, 1];
  return [x / length, y / length, z / length];
}

/**
 * Great-circle angular distance between two unit n-vectors (radians).
 * @param a - First unit vector.
 * @param b - Second unit vector.
 * @returns Angle in `[0, pi]`.
 */
export function angularDistance(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
): number {
  return Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
}

/**
 * Spherical linear interpolation between two unit n-vectors.
 * @param a - Start unit vector.
 * @param b - End unit vector.
 * @param t - Interpolation parameter in `[0,1]`.
 * @returns Interpolated unit vector; falls back to normalized lerp for tiny angles.
 */
export function slerpUnit(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  t: number,
): NVector {
  if (t <= 0) return [a[0] as number, a[1] as number, a[2] as number];
  if (t >= 1) return [b[0] as number, b[1] as number, b[2] as number];
  const theta = angularDistance(a, b);
  const sinTheta = Math.sin(theta);
  if (theta < 1e-12 || Math.abs(sinTheta) < 1e-15) {
    const ax = a[0] as number;
    const ay = a[1] as number;
    const az = a[2] as number;
    const bx = b[0] as number;
    const by = b[1] as number;
    const bz = b[2] as number;
    return normalizeVector([
      ax + (bx - ax) * t,
      ay + (by - ay) * t,
      az + (bz - az) * t,
    ]);
  }
  const wa = Math.sin((1 - t) * theta) / sinTheta;
  const wb = Math.sin(t * theta) / sinTheta;
  return normalizeVector([
    wa * (a[0] as number) + wb * (b[0] as number),
    wa * (a[1] as number) + wb * (b[1] as number),
    wa * (a[2] as number) + wb * (b[2] as number),
  ]);
}

/**
 * Spherical point-in-ring test with winding angles around the test point.
 * Ring points are read from a flat stride layout (`x,y,z` at each stride).
 * Boundary points/edges are treated as inside within `boundaryEpsilon` radians.
 * @param coords - Flat coordinate array (e.g. contourPoints stride 4).
 * @param startPoint - First ring point index (in points, not floats).
 * @param count - Number of ring points (open ring; last connects to first).
 * @param stride - Float stride between consecutive points.
 * @param point - Unit n-vector of the test point.
 * @param boundaryEpsilon - Angular boundary tolerance in radians.
 * @returns `true` when the point is inside or on the ring boundary.
 */
export function pointInSphericalRing(
  coords: ArrayLike<number>,
  startPoint: number,
  count: number,
  stride: number,
  point: ArrayLike<number>,
  boundaryEpsilon = 1e-12,
): boolean {
  if (count < 3) return false;
  const px = point[0] as number;
  const py = point[1] as number;
  const pz = point[2] as number;
  const base = startPoint * stride;
  const coord = (index: number): NVector => {
    const wrapped = ((index % count) + count) % count;
    const offset = base + wrapped * stride;
    return [
      coords[offset] as number,
      coords[offset + 1] as number,
      coords[offset + 2] as number,
    ];
  };
  const boundaryChordSq =
    4 * Math.sin(boundaryEpsilon / 2) * Math.sin(boundaryEpsilon / 2);
  const sinBoundarySq = Math.sin(boundaryEpsilon) * Math.sin(boundaryEpsilon);
  let winding = 0;
  let previous = coord(0);
  for (let i = 1; i <= count; i += 1) {
    const a = previous;
    const b = coord(i);
    // Vertex boundary check (chord distance).
    const dax = (a[0] as number) - px;
    const day = (a[1] as number) - py;
    const daz = (a[2] as number) - pz;
    if (dax * dax + day * day + daz * daz <= boundaryChordSq) return true;
    const dbx = (b[0] as number) - px;
    const dby = (b[1] as number) - py;
    const dbz = (b[2] as number) - pz;
    if (dbx * dbx + dby * dby + dbz * dbz <= boundaryChordSq) return true;

    const n = cross(a, b);
    const nLenSq = dot(n, n);
    if (nLenSq > 1e-30) {
      const planeDist =
        px * (n[0] as number) + py * (n[1] as number) + pz * (n[2] as number);
      if (planeDist * planeDist <= nLenSq * sinBoundarySq) {
        // On the great circle plane: check that p lies on the minor arc a-b.
        const ab = dot(a, b);
        const pa =
          px * (a[0] as number) + py * (a[1] as number) + pz * (a[2] as number);
        const pb =
          px * (b[0] as number) + py * (b[1] as number) + pz * (b[2] as number);
        if (pa >= ab - 1e-12 && pb >= ab - 1e-12) return true;
      }
    }

    const numerator =
      px * (n[0] as number) + py * (n[1] as number) + pz * (n[2] as number);
    const denominator =
      dot(a, b) -
      (px * (a[0] as number) + py * (a[1] as number) + pz * (a[2] as number)) *
        (px * (b[0] as number) + py * (b[1] as number) + pz * (b[2] as number));
    winding += Math.atan2(numerator, denominator);
    previous = b;
  }
  return Math.abs(winding) > Math.PI;
}
