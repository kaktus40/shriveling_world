/**
 * Geographic spherical conversions shared by compute backends and rendering code.
 *
 * The project uses a y-up 3D world with geographic latitude/longitude in radians:
 * - latitude: -PI / 2 at the south pole, +PI / 2 at the north pole
 * - longitude: -PI at the anti-meridian west, +PI at the anti-meridian east
 *
 * Babylon scenes sometimes need a mirrored longitude to match the external map
 * orientation used by the globe texture and the historical prototype.
 */

export type LongitudeOrientation = 'standard' | 'mirrored';

export interface SphericalToCartesianOptions {
	readonly longitudeOrientation?: LongitudeOrientation;
}

export interface EquirectangularUvOptions {
	readonly longitudeOrientation?: LongitudeOrientation;
}

export interface NedBasis {
	readonly north: [number, number, number];
	readonly east: [number, number, number];
	readonly down: [number, number, number];
	readonly position: [number, number, number];
}

/**
 * Converts geographic spherical coordinates to a 3D cartesian position.
 *
 * Standard orientation:
 * x = r * cos(lat) * cos(lon)
 * y = r * sin(lat)
 * z = r * cos(lat) * sin(lon)
 */
export function sphericalToCartesian(
	longitudeRadians: number,
	latitudeRadians: number,
	radius: number,
	options: SphericalToCartesianOptions = {},
): [number, number, number] {
	const longitude =
		options.longitudeOrientation === 'mirrored' ? -longitudeRadians : longitudeRadians;
	const cosLatitude = Math.cos(latitudeRadians);
	return [
		radius * cosLatitude * Math.cos(longitude),
		radius * Math.sin(latitudeRadians),
		radius * cosLatitude * Math.sin(longitude),
	];
}

/**
 * Converts geographic spherical coordinates to equirectangular UV coordinates.
 *
 * The map convention is:
 * - top-left corner: latitude 90°, longitude -180°
 * - bottom-right corner: latitude -90°, longitude 180°
 */
export function sphericalToEquirectangularUv(
	longitudeRadians: number,
	latitudeRadians: number,
	options: EquirectangularUvOptions = {},
): { readonly u: number; readonly v: number } {
	const longitude =
		options.longitudeOrientation === 'mirrored' ? -longitudeRadians : longitudeRadians;
	const u = (longitude + Math.PI) / (2 * Math.PI);
	const v = (Math.PI / 2 - latitudeRadians) / Math.PI;
	return { u, v };
}
