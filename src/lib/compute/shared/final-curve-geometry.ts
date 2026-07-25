import { packProjectionDualSettingsUniformBlock, toProjectionSettingsUniformInput } from './projection-uniforms';
import { projectionModeToIndex } from './final-country-geometry';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';

export interface CurveFinalizationUniformInput {
	readonly curveCount: number;
	readonly pointsPerCurve: number;
	readonly roadAlpha: number;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
}

export function buildCurveUniformBlock(input: CurveFinalizationUniformInput): Float32Array {
	const totalSamples = input.curveCount * input.pointsPerCurve;
	return packProjectionDualSettingsUniformBlock(
		[totalSamples, input.curveCount, input.pointsPerCurve, input.roadAlpha],
		{
			projectionInit: projectionModeToIndex(input.projectionStart),
			projectionEnd: projectionModeToIndex(input.projectionEnd),
			projectionPercent: input.projectionPercent,
			globeRadius: input.projectionStartSettings.globeRadius,
		},
		{
			start: toProjectionSettingsUniformInput(input.projectionStartSettings),
			end: toProjectionSettingsUniformInput(input.projectionEndSettings),
		},
	);
}
