/** ECEF position tuple in meters. */
export type EcefVector = readonly [x: number, y: number, z: number];

const EARTH_RADIUS_METERS = 6_371_000;

function projectToSphere(x: number, y: number, z: number, earthRadiusMeters: number): [number, number, number] {
	const length = Math.hypot(x, y, z);
	if (length === 0) {
		return [0, 0, 0];
	}
	const scale = earthRadiusMeters / length;
	return [x * scale, y * scale, z * scale];
}

/**
 * Builds the four cubic Bezier control points [A, P, Q, B] in ECEF meters for
 * the curve between origin (A) and destination (B). P and Q are obtained by
 * interpolating the chord AB at 1/4 and 3/4 (`Ptemp = A + AB/4`,
 * `Qtemp = A + 3·AB/4`), then re-projecting the resulting points onto the
 * sphere so they stay on its surface.
 */
export function buildCurveControlPointsEcef(
	origin: EcefVector,
	destination: EcefVector,
): [EcefVector, EcefVector, EcefVector, EcefVector] {
	const [ax, ay, az] = origin;
	const [bx, by, bz] = destination;
	const pointP = projectToSphere(ax + (bx - ax) / 4, ay + (by - ay) / 4, az + (bz - az) / 4, EARTH_RADIUS_METERS);
	const pointQ = projectToSphere(ax + (3 * (bx - ax)) / 4, ay + (3 * (by - ay)) / 4, az + (3 * (bz - az)) / 4, EARTH_RADIUS_METERS);
	return [origin, pointP, pointQ, destination];
}