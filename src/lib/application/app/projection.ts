/** Canonical projection settings shared by the app shell UI. */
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
	globeRadius: 1,
	referenceLongitudeRadians: 0,
	referenceLatitudeRadians: 0,
	referenceHeightMeters: 0,
	standardParallel1Radians: (30 * Math.PI) / 180,
	standardParallel2Radians: (45 * Math.PI) / 180,
	zCoefficient: 1,
};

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

function lerp(start: number, end: number, ratio: number): number {
	return start + (end - start) * ratio;
}
