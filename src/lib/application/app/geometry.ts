import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';

/** Radius used by the Babylon globe shell in the application viewport. */
export const APP_GLOBE_RADIUS = 1.25;

/** Scale factor from ECEF meters to the app globe space. */
export const ECEF_TO_APP_SCALE = APP_GLOBE_RADIUS / EARTH_RADIUS_METERS;

/**
 * Historical country extrusion limit used by the application.
 *
 * The legacy code drove the lower country surface almost to the Earth center
 * with `intrudedHeightRatio = 0.99`, so the effective maximum extrusion was
 * `0.99 * EARTH_RADIUS_METERS`.
 */
export const APP_COUNTRY_EXTRUSION_LIMIT_METERS = EARTH_RADIUS_METERS * 0.99;

/** App-space 3D point used by cone descriptors. */
export type AppPoint3 = readonly [number, number, number];

/** Converts a vec4 ECEF buffer (xyz + 1) into app-space AppPoint3 entries. */
export function scaleEcefVec4TriplesToAppPoints(
	ecefArray: Float32Array,
	scale: number,
): readonly AppPoint3[] {
	const count = ecefArray.length >> 2;
	const points: AppPoint3[] = new Array(count);
	for (let index = 0; index < count; index += 1) {
		const offset = index << 2;
		points[index] = [
			(ecefArray[offset] ?? 0) * scale,
			(ecefArray[offset + 1] ?? 0) * scale,
			(ecefArray[offset + 2] ?? 0) * scale,
		];
	}
	return points;
}

/** Converts a flat Float32Array of ECEF xyz triples into app space. */
export function scaleEcefFloat32TriplesToApp(ecefArray: Float32Array, scale: number): Float32Array {
	const result = new Float32Array(ecefArray.length);
	for (let index = 0; index < ecefArray.length; index += 1) {
		result[index] = (ecefArray[index] ?? 0) * scale;
	}
	return result;
}
