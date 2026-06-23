import { sphericalToCartesian } from '$lib/compute/shared/geo';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import { APP_GLOBE_RADIUS } from './geometry';

/**
 * Canonical projection settings shared by the app shell UI.
 *
 * Internal contract: radians for angular values, meters for linear values.
 * UI layers may convert angles to degrees for display and entry only.
 */
export interface ProjectionSettings {
	readonly globeRadius: number;
	readonly referenceLongitudeRadians: number;
	readonly referenceLatitudeRadians: number;
	readonly referenceHeightMeters: number;
	readonly standardParallel1Radians: number;
	readonly standardParallel2Radians: number;
	readonly zCoefficient: number;
}

/** Projection modes exposed by the application shell. */
export const APP_PROJECTION_MODES = [
	'none',
	'equirectangular',
	'Mercator',
	'Winkel',
	'Eckert',
	'vanDerGrinten',
	'conicEquidistant',
] as const;

/** Projection mode union used by the app shell. */
export type AppProjectionMode = (typeof APP_PROJECTION_MODES)[number];

/** Labels used by the application projection selects. */
export const APP_PROJECTION_LABELS: Record<AppProjectionMode, string> = {
	none: 'Globe 3D',
	equirectangular: 'Equirectangular',
	Mercator: 'Mercator',
	Winkel: 'Winkel Tripel',
	Eckert: 'Eckert VI',
	vanDerGrinten: 'van der Grinten I',
	conicEquidistant: 'Conic Equidistant',
};

/** Default projection settings aligned with the historical project defaults. */
export const APP_DEFAULT_PROJECTION_SETTINGS: ProjectionSettings = {
	globeRadius: APP_GLOBE_RADIUS,
	referenceLongitudeRadians: 0,
	referenceLatitudeRadians: 0,
	referenceHeightMeters: 0,
	standardParallel1Radians: (30 * Math.PI) / 180,
	standardParallel2Radians: (45 * Math.PI) / 180,
	zCoefficient: 1,
};

/** Immutable 3D point used by the projection helpers. */
export type ProjectionPoint3 = readonly [number, number, number];

/** Transition between two projection modes. */
export interface ProjectionTransition {
	readonly start: AppProjectionMode;
	readonly end: AppProjectionMode;
	readonly percent: number;
	readonly settings?: ProjectionSettings;
	readonly startSettings?: ProjectionSettings;
	readonly endSettings?: ProjectionSettings;
}

/** Projects the 3D globe shell used as the historical `none` projection. */
export function projectGlobePoint(
	longitudeRadians: number,
	latitudeRadians: number,
	heightMeters: number,
	settings: ProjectionSettings,
): ProjectionPoint3 {
	const radius =
		settings.globeRadius + (heightMeters / EARTH_RADIUS_METERS) * settings.globeRadius;
	return sphericalToCartesian(longitudeRadians, latitudeRadians, radius);
}

/**
 * Projects an equirectangular view.
 *
 * The app shell keeps the projected longitude mirrored so east/west remains
 * visually aligned with the historical Babylon display contract.
 */
export function projectEquirectangularPoint(
	longitudeRadians: number,
	latitudeRadians: number,
	heightMeters: number,
	settings: ProjectionSettings,
): ProjectionPoint3 {
	const mirroredLongitudeOffset = settings.referenceLongitudeRadians - longitudeRadians;
	return [
		mirroredLongitudeOffset *
			Math.cos(settings.referenceLatitudeRadians) *
			settings.globeRadius,
		(latitudeRadians - settings.referenceLatitudeRadians) * settings.globeRadius,
		((heightMeters - settings.referenceHeightMeters) / EARTH_RADIUS_METERS) *
			settings.globeRadius *
			settings.zCoefficient,
	];
}

/**
 * Projects a Mercator view.
 *
 * The longitude axis stays mirrored to preserve the application-wide
 * east/west orientation used by the Babylon adapter.
 */
export function projectMercatorPoint(
	longitudeRadians: number,
	latitudeRadians: number,
	heightMeters: number,
	settings: ProjectionSettings,
): ProjectionPoint3 {
	const mercatorLatitudeClampRadians = (85 * Math.PI) / 180;
	const clampedLatitude = Math.max(-mercatorLatitudeClampRadians, Math.min(mercatorLatitudeClampRadians, latitudeRadians));
	const mirroredLongitudeOffset = settings.referenceLongitudeRadians - longitudeRadians;
	return [
		mirroredLongitudeOffset * settings.globeRadius,
		Math.log(Math.tan(Math.PI / 4 + clampedLatitude / 2)) * settings.globeRadius,
		((heightMeters - settings.referenceHeightMeters) / EARTH_RADIUS_METERS) *
			settings.globeRadius *
			settings.zCoefficient,
	];
}

/** Projects a Winkel Tripel view with the application longitude convention. */
export function projectWinkelTripelPoint(
	longitudeRadians: number,
	latitudeRadians: number,
	heightMeters: number,
	settings: ProjectionSettings,
): ProjectionPoint3 {
	const mirroredLongitudeOffset = settings.referenceLongitudeRadians - longitudeRadians;
	const cosPhi = Math.cos(latitudeRadians);
	const sinPhi = Math.sin(latitudeRadians);
	const alpha = Math.acos(cosPhi * Math.cos(longitudeRadians / 2));
	const cardinalAlpha = Math.abs(alpha) < 1e-7 ? 1 : Math.sin(alpha) / alpha;
	return [
		((mirroredLongitudeOffset * Math.cos(settings.referenceLatitudeRadians)) +
			(2 * cosPhi * Math.sin(longitudeRadians / 2)) / cardinalAlpha) *
			(settings.globeRadius / 2),
		((latitudeRadians - settings.referenceLatitudeRadians) + sinPhi / cardinalAlpha) *
			(settings.globeRadius / 2),
		((heightMeters - settings.referenceHeightMeters) / EARTH_RADIUS_METERS) *
			settings.globeRadius *
			settings.zCoefficient,
	];
}

/** Projects an Eckert VI view with the application longitude convention. */
export function projectEckertVIPoint(
	longitudeRadians: number,
	latitudeRadians: number,
	heightMeters: number,
	settings: ProjectionSettings,
): ProjectionPoint3 {
	const eckertDeltaConst = 2.57079632679489661923;
	const eckertConst = 2.26750802723822639138;
	const mirroredLongitudeOffset = settings.referenceLongitudeRadians - longitudeRadians;
	let theta = settings.referenceLatitudeRadians;
	for (let iteration = 0; iteration < 40; iteration += 1) {
		const denominator = 1 + Math.cos(theta);
		theta -=
			(theta + Math.sin(theta) - eckertDeltaConst * Math.sin(latitudeRadians)) /
			(denominator === 0 ? 1 : denominator);
	}
	return [
		(mirroredLongitudeOffset * (1 + Math.cos(theta)) * settings.globeRadius) /
			eckertConst,
		(2 * theta * settings.globeRadius) / eckertConst,
		((heightMeters - settings.referenceHeightMeters) / EARTH_RADIUS_METERS) *
			settings.globeRadius *
			settings.zCoefficient,
	];
}

/** Projects a van der Grinten I view with the application longitude convention. */
export function projectVanDerGrintenIPoint(
	longitudeRadians: number,
	latitudeRadians: number,
	heightMeters: number,
	settings: ProjectionSettings,
): ProjectionPoint3 {
	const pi = Math.PI;
	const safeLatitude = Math.max(-1.5707963267948966, Math.min(1.5707963267948966, latitudeRadians));
	const mirroredLongitudeOffset = settings.referenceLongitudeRadians - longitudeRadians;
	const theta = Math.asin(Math.abs((2 * safeLatitude) / pi));
	let x = 0;
	let y = 0;
	if (
		Math.abs(mirroredLongitudeOffset) < 1e-6 ||
		Math.abs(theta - pi / 2) < 1e-6
	) {
		y = Math.sign(safeLatitude) * pi * settings.globeRadius * Math.tan(theta / 2);
	} else if (Math.abs(safeLatitude) < 1e-6) {
		x = mirroredLongitudeOffset * settings.globeRadius;
	} else {
		const delta = mirroredLongitudeOffset;
		const A = 0.5 * Math.abs(pi / delta - delta / pi);
		const sinTheta = Math.sin(theta);
		const cosTheta = Math.cos(theta);
		const G = cosTheta / (sinTheta + cosTheta - 1);
		const P = G * (2 / sinTheta - 1);
		const Q = A * A + G;
		const A2 = A * A;
		const P2 = P * P;
		const denominator = P2 + A2;
		x =
			(Math.sign(delta) * pi * settings.globeRadius) / denominator *
			(A * (G - P2) +
				Math.sqrt(Math.max(0, (A * (G - P2)) ** 2 - (P2 + A2) * (G * G - P2))));
		y =
			(Math.sign(safeLatitude) * pi * settings.globeRadius) / denominator *
			Math.abs(P * Q - A * Math.sqrt(Math.max(0, (A2 + 1) * denominator - Q * Q)));
	}
	return [
		x,
		y,
		((heightMeters - settings.referenceHeightMeters) / EARTH_RADIUS_METERS) *
			settings.globeRadius *
			settings.zCoefficient,
	];
}

/** Projects a conic equidistant view with the application longitude convention. */
export function projectConicEquidistantPoint(
	longitudeRadians: number,
	latitudeRadians: number,
	heightMeters: number,
	settings: ProjectionSettings,
): ProjectionPoint3 {
	const n =
		(Math.cos(settings.standardParallel1Radians) - Math.cos(settings.standardParallel2Radians)) /
		(settings.standardParallel2Radians - settings.standardParallel1Radians || 1);
	const g = Math.cos(settings.standardParallel1Radians) / n + settings.standardParallel1Radians;
	const rho0 = g - settings.referenceLatitudeRadians;
	const theta = n * (settings.referenceLongitudeRadians - longitudeRadians);
	const rho = g - latitudeRadians;
	return [
		rho * Math.sin(theta) * settings.globeRadius,
		(rho0 - rho * Math.cos(theta)) * settings.globeRadius,
		((heightMeters - settings.referenceHeightMeters) / EARTH_RADIUS_METERS) *
			settings.globeRadius *
			settings.zCoefficient,
	];
}

/** Projects one point to a single projection mode. */
export function projectProjectionModePoint(
	longitudeRadians: number,
	latitudeRadians: number,
	heightMeters: number,
	projectionMode: AppProjectionMode,
	settings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS,
): ProjectionPoint3 {
	switch (projectionMode) {
		case 'equirectangular':
			return projectEquirectangularPoint(longitudeRadians, latitudeRadians, heightMeters, settings);
		case 'Mercator':
			return projectMercatorPoint(longitudeRadians, latitudeRadians, heightMeters, settings);
		case 'Winkel':
			return projectWinkelTripelPoint(longitudeRadians, latitudeRadians, heightMeters, settings);
		case 'Eckert':
			return projectEckertVIPoint(longitudeRadians, latitudeRadians, heightMeters, settings);
		case 'vanDerGrinten':
			return projectVanDerGrintenIPoint(longitudeRadians, latitudeRadians, heightMeters, settings);
		case 'conicEquidistant':
			return projectConicEquidistantPoint(longitudeRadians, latitudeRadians, heightMeters, settings);
		case 'none':
		default:
			return projectGlobePoint(longitudeRadians, latitudeRadians, heightMeters, settings);
	}
}

/**
 * Projects one geographic point expressed as longitude/latitude/height to the Babylon application space.
 *
 * The point contract stays internal: radians and meters in, projected units out.
 */
export function projectAppLonLatPoint(
	longitudeRadians: number,
	latitudeRadians: number,
	heightMeters = 0,
	projectionMode: AppProjectionMode,
	settings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS,
): ProjectionPoint3 {
	return projectProjectionModePoint(longitudeRadians, latitudeRadians, heightMeters, projectionMode, settings);
}

/**
 * Projects one geographic point and blends the selected start/end projections.
 *
 * The helper keeps the application longitude convention consistent across both
 * projection endpoints before the final blend is applied.
 */
export function projectAppGeographicPoint(
	longitudeRadians: number,
	latitudeRadians: number,
	heightMeters: number,
	projectionStart: AppProjectionMode,
	projectionEnd: AppProjectionMode,
	projectionPercent: number,
	startSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS,
	endSettings: ProjectionSettings = startSettings,
): ProjectionPoint3 {
	return blendProjectionPoints(
		projectProjectionModePoint(longitudeRadians, latitudeRadians, heightMeters, projectionStart, startSettings),
		projectProjectionModePoint(longitudeRadians, latitudeRadians, heightMeters, projectionEnd, endSettings),
		projectionPercent,
	);
}

/** Projects one ECEF point in meters to the Babylon application space. */
export function projectAppEcefPoint(
	xMeters: number,
	yMeters: number,
	zMeters: number,
	projectionStart: AppProjectionMode,
	projectionEnd: AppProjectionMode,
	projectionPercent: number,
	startSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS,
	endSettings: ProjectionSettings = startSettings,
): ProjectionPoint3 {
	const radius = Math.sqrt(xMeters * xMeters + yMeters * yMeters + zMeters * zMeters);
	if (radius <= 0) {
		return projectAppGeographicPoint(
			0,
			0,
			0,
			projectionStart,
			projectionEnd,
			projectionPercent,
			startSettings,
			endSettings,
		);
	}
	const longitude = Math.atan2(zMeters, xMeters);
	const latitude = Math.asin(Math.max(-1, Math.min(1, yMeters / radius)));
	const heightMeters = radius - EARTH_RADIUS_METERS;
	return projectAppGeographicPoint(
		longitude,
		latitude,
		heightMeters,
		projectionStart,
		projectionEnd,
		projectionPercent,
		startSettings,
		endSettings,
	);
}

/** Keeps the historical blend helper name used by the app tests and adapters. */
export function mixAppProjectionPoints(
	startPoint: ProjectionPoint3,
	endPoint: ProjectionPoint3,
	percent: number,
): ProjectionPoint3 {
	return blendProjectionPoints(startPoint, endPoint, percent);
}

/** Linearly blends two projection settings blocks. */
export function blendProjectionSettings(
	start: ProjectionSettings,
	end: ProjectionSettings,
	percent: number,
): ProjectionSettings {
	const ratio = Math.min(1, Math.max(0, percent / 100));
	return {
		globeRadius: lerp(start.globeRadius, end.globeRadius, ratio),
		referenceLongitudeRadians: lerp(start.referenceLongitudeRadians, end.referenceLongitudeRadians, ratio),
		referenceLatitudeRadians: lerp(start.referenceLatitudeRadians, end.referenceLatitudeRadians, ratio),
		referenceHeightMeters: lerp(start.referenceHeightMeters, end.referenceHeightMeters, ratio),
		standardParallel1Radians: lerp(start.standardParallel1Radians, end.standardParallel1Radians, ratio),
		standardParallel2Radians: lerp(start.standardParallel2Radians, end.standardParallel2Radians, ratio),
		zCoefficient: lerp(start.zCoefficient, end.zCoefficient, ratio),
	};
}

/** Blends two projection results using the provided percentage. */
export function blendProjectionPoints(
	startPoint: ProjectionPoint3,
	endPoint: ProjectionPoint3,
	percent: number,
): ProjectionPoint3 {
	const blend = Math.min(1, Math.max(0, percent / 100));
	return [
		startPoint[0] + (endPoint[0] - startPoint[0]) * blend,
		startPoint[1] + (endPoint[1] - startPoint[1]) * blend,
		startPoint[2] + (endPoint[2] - startPoint[2]) * blend,
	];
}

function lerp(start: number, end: number, ratio: number): number {
	return start + (end - start) * ratio;
}
