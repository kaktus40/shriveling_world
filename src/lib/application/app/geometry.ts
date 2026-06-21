/** Canonical Babylon globe radius used by the operational app shell. */
export const APP_GLOBE_RADIUS = 12;

/**
 * Projects a city expressed in spherical coordinates to the app globe space.
 *
 * The convention stays aligned with the legacy Babylon shell:
 * - x grows toward the local east-west axis;
 * - y is flipped to preserve the historical screen-space orientation;
 * - z grows toward the local north-south vertical axis.
 */
export function projectCityToAppPoint(
	longitudeRadians: number,
	latitudeRadians: number,
	radius = APP_GLOBE_RADIUS,
): readonly [number, number, number] {
	const cLatitude = Math.cos(latitudeRadians);
	const sLatitude = Math.sin(latitudeRadians);
	const cLongitude = Math.cos(longitudeRadians);
	const sLongitude = Math.sin(longitudeRadians);

	return [cLongitude * cLatitude * radius, -sLongitude * cLatitude * radius, sLatitude * radius];
}

/** Scales one ECEF vector buffer from meters to the app globe space. */
export function scaleEcefFloat32TriplesToApp(vertices: Float32Array, scaleFactor: number): Float32Array {
	const scaled = new Float32Array(vertices.length);
	for (let vertexIndex = 0; vertexIndex < vertices.length; vertexIndex += 3) {
		scaled[vertexIndex] = vertices[vertexIndex] * scaleFactor;
		scaled[vertexIndex + 1] = vertices[vertexIndex + 1] * scaleFactor;
		scaled[vertexIndex + 2] = vertices[vertexIndex + 2] * scaleFactor;
	}
	return scaled;
}

/** Converts an ECEF vec4 buffer into Babylon-ready 3D points in app space. */
export function scaleEcefVec4TriplesToAppPoints(vertices: Float32Array, scaleFactor: number): readonly [number, number, number][] {
	const points: [number, number, number][] = [];
	const tripleCount = Math.floor(vertices.length / 4);
	for (let index = 0; index < tripleCount; index += 1) {
		const offset = index * 4;
		points.push([
			vertices[offset] * scaleFactor,
			vertices[offset + 1] * scaleFactor,
			vertices[offset + 2] * scaleFactor,
		]);
	}
	return points;
}
