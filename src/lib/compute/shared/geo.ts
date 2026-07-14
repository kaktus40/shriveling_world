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

/** Converts a cartesian ECEF position to geographic lon/lat/height in radians/meters. */
export function ecefToGeographic(
	x: number,
	y: number,
	z: number,
	earthRadiusMeters: number,
): [number, number, number] {
	const radius = Math.sqrt((x * x) + (y * y) + (z * z));
	if (radius <= 0) {
		return [0, 0, 0];
	}
	return [
		Math.atan2(z, x),
		Math.asin(Math.max(-1, Math.min(1, y / radius))),
		radius - earthRadiusMeters,
	];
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

/**
 * Builds the local NED basis at a spherical position.
 */
export function createNedBasis(
	longitudeRadians: number,
	latitudeRadians: number,
	radius: number,
	options: SphericalToCartesianOptions = {},
): NedBasis {
	const longitude =
		options.longitudeOrientation === 'mirrored' ? -longitudeRadians : longitudeRadians;
	const cosLatitude = Math.cos(latitudeRadians);
	const sinLatitude = Math.sin(latitudeRadians);
	const cosLongitude = Math.cos(longitude);
	const sinLongitude = Math.sin(longitude);

	const north: [number, number, number] = [
		-sinLatitude * cosLongitude,
		-sinLatitude * sinLongitude,
		cosLatitude,
	];
	const east: [number, number, number] = [-sinLongitude, cosLongitude, 0];
	const down: [number, number, number] = [
		-cosLatitude * cosLongitude,
		-cosLatitude * sinLongitude,
		-sinLatitude,
	];

	return {
		north,
		east,
		down,
		position: sphericalToCartesian(longitudeRadians, latitudeRadians, radius, options),
	};
}
