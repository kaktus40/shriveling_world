import type { ProjectionMixSelection } from '../core/types';
import type { ProjectionSettings } from '$lib/application/app/projection';

/** Creates the uniform bundle used by final projection passes. */
export function createProjectionUniforms(selection: ProjectionMixSelection): ProjectionMixSelection {
	return {
		begin: selection.begin,
		end: selection.end,
		percent: selection.percent,
	};
}

/** Settings packed in the canonical 4-float blocks shared by GPU kernels. */
export interface ProjectionSettingsUniformInput {
	readonly referenceLongitudeRadians: number;
	readonly referenceLatitudeRadians: number;
	readonly referenceHeightMeters: number;
	readonly standardParallel1Radians: number;
	readonly standardParallel2Radians: number;
	readonly zCoefficient: number;
}

/** Normalizes app projection settings into the GPU uniform shape. */
export function toProjectionSettingsUniformInput(
	settings: ProjectionSettings,
): ProjectionSettingsUniformInput {
	return {
		referenceLongitudeRadians: settings.referenceLongitudeRadians,
		referenceLatitudeRadians: settings.referenceLatitudeRadians,
		referenceHeightMeters: settings.referenceHeightMeters,
		standardParallel1Radians: settings.standardParallel1Radians,
		standardParallel2Radians: settings.standardParallel2Radians,
		zCoefficient: settings.zCoefficient,
	};
}

/**
 * Packs the dual projection settings block used by the final display kernels.
 *
 * The output order matches the historical migration shader contract.
 */
export function packProjectionDualSettingsUniformBlock(
	values: [number, number, number, number],
	projection: {
		readonly projectionInit: number;
		readonly projectionEnd: number;
		readonly projectionPercent: number;
		readonly globeRadius: number;
	},
	settings: {
		readonly start: ProjectionSettingsUniformInput;
		readonly end: ProjectionSettingsUniformInput;
	},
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
		settings.start.referenceLongitudeRadians,
		settings.start.referenceLatitudeRadians,
		settings.start.referenceHeightMeters,
		settings.start.standardParallel1Radians,
		settings.start.standardParallel2Radians,
		settings.start.zCoefficient,
		0,
		0,
		settings.end.referenceLongitudeRadians,
		settings.end.referenceLatitudeRadians,
		settings.end.referenceHeightMeters,
		settings.end.standardParallel1Radians,
		settings.end.standardParallel2Radians,
		settings.end.zCoefficient,
		0,
		0,
	]);
}
