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

/** Packs the canonical 16-float projection uniform block used by the final geometry passes. */
export function packProjectionUniformBlock(
	values: readonly [number, number, number, number],
	projection: ProjectionTransitionUniformInput,
	settings: ProjectionSettingsUniformInput,
): Float32Array {
	return new Float32Array([
		values[0],
		values[1],
		values[2],
		values[3],
		projection.projectionInit,
		projection.projectionEnd,
		projection.projectionPercent,
		projection.globeRadius,
		settings.projectionReferenceLongitudeRadians,
		settings.projectionReferenceLatitudeRadians,
		settings.projectionReferenceHeightMeters,
		settings.projectionZCoefficient,
		settings.projectionStandardParallel1Radians,
		settings.projectionStandardParallel2Radians,
		0,
		0,
	]);
}
