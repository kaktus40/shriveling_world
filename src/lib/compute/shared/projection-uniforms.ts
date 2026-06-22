/** Values required by the canonical projection transition block. */
export interface ProjectionTransitionUniformInput {
	readonly projectionInit: number;
	readonly projectionEnd: number;
	readonly projectionPercent: number;
	readonly globeRadius: number;
}

/** Values required by the canonical projection settings block. */
export interface ProjectionSettingsUniformInput {
	readonly projectionReferenceLongitudeRadians: number;
	readonly projectionReferenceLatitudeRadians: number;
	readonly projectionReferenceHeightMeters: number;
	readonly projectionStandardParallel1Radians: number;
	readonly projectionStandardParallel2Radians: number;
	readonly projectionZCoefficient: number;
}

/** Packs the 4-float projection transition block. */
export function packProjectionTransitionUniformBlock(
	projection: ProjectionTransitionUniformInput,
): Float32Array {
	return new Float32Array([
		projection.projectionInit,
		projection.projectionEnd,
		projection.projectionPercent,
		projection.globeRadius,
	]);
}

/** Packs the 8-float projection settings block. */
export function packProjectionSettingsUniformBlock(
	settings: ProjectionSettingsUniformInput,
): Float32Array {
	return new Float32Array([
		settings.projectionReferenceLongitudeRadians,
		settings.projectionReferenceLatitudeRadians,
		settings.projectionReferenceHeightMeters,
		settings.projectionStandardParallel1Radians,
		settings.projectionStandardParallel2Radians,
		settings.projectionZCoefficient,
		0,
		0,
	]);
}

/** Packs the canonical 16-float projection uniform block used by the final geometry passes. */
export function packProjectionUniformBlock(
	values: readonly [number, number, number, number],
	projection: ProjectionTransitionUniformInput,
	settings: ProjectionSettingsUniformInput,
): Float32Array {
	const projectionTransition = packProjectionTransitionUniformBlock(projection);
	const projectionSettings = packProjectionSettingsUniformBlock(settings);
	return new Float32Array([
		values[0],
		values[1],
		values[2],
		values[3],
		projectionTransition[0],
		projectionTransition[1],
		projectionTransition[2],
		projectionTransition[3],
		projectionSettings[0],
		projectionSettings[1],
		projectionSettings[2],
		projectionSettings[3],
		projectionSettings[4],
		projectionSettings[5],
		projectionSettings[6],
		projectionSettings[7],
	]);
}
