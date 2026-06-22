import type { ProjectionSettings } from '$lib/shared/math';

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

/** Values required by the canonical start/end projection settings blocks. */
export interface ProjectionSettingsPairUniformInput {
	readonly start: ProjectionSettingsUniformInput;
	readonly end: ProjectionSettingsUniformInput;
}

/** Converts the canonical projection settings object to the packed uniform layout. */
export function toProjectionSettingsUniformInput(
	settings: ProjectionSettings,
): ProjectionSettingsUniformInput {
	return {
		projectionReferenceLongitudeRadians: settings.referenceLongitudeRadians,
		projectionReferenceLatitudeRadians: settings.referenceLatitudeRadians,
		projectionReferenceHeightMeters: settings.referenceHeightMeters,
		projectionStandardParallel1Radians: settings.standardParallel1Radians,
		projectionStandardParallel2Radians: settings.standardParallel2Radians,
		projectionZCoefficient: settings.zCoefficient,
	};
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

/** Packs the canonical 24-float projection uniform block used when start and end settings differ. */
export function packProjectionDualSettingsUniformBlock(
	values: readonly [number, number, number, number],
	projection: ProjectionTransitionUniformInput,
	settings: ProjectionSettingsPairUniformInput,
): Float32Array {
	const projectionTransition = packProjectionTransitionUniformBlock(projection);
	const startSettings = packProjectionSettingsUniformBlock(settings.start);
	const endSettings = packProjectionSettingsUniformBlock(settings.end);
	return new Float32Array([
		values[0],
		values[1],
		values[2],
		values[3],
		projectionTransition[0],
		projectionTransition[1],
		projectionTransition[2],
		projectionTransition[3],
		startSettings[0],
		startSettings[1],
		startSettings[2],
		startSettings[3],
		startSettings[4],
		startSettings[5],
		startSettings[6],
		startSettings[7],
		endSettings[0],
		endSettings[1],
		endSettings[2],
		endSettings[3],
		endSettings[4],
		endSettings[5],
		endSettings[6],
		endSettings[7],
	]);
}
