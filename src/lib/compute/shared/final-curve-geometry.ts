import { packProjectionDualSettingsUniformBlock, toProjectionSettingsUniformInput } from './projection-uniforms';
import { projectionModeToIndex } from './final-country-geometry';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';

export const CURVE_CONTROL_STRIDE = 16;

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

export function computeCurveOutputByteLength(curveCount: number, pointsPerCurve: number): number {
	return curveCount * pointsPerCurve * 4 * Float32Array.BYTES_PER_ELEMENT;
}

export function buildCurveControlTexturePayload(curveControls: Float32Array): Float32Array {
	return curveControls;
}

export function buildCurveControlPayloadFromStaticTown(curveControls: Float32Array): Float32Array {
	return curveControls;
}

export function buildCurveControlPayloadByteLength(curveCount: number): number {
	return curveCount * CURVE_CONTROL_STRIDE * Float32Array.BYTES_PER_ELEMENT;
}

export function emptyCurveOutput(curveCount: number, pointsPerCurve: number): Float32Array {
	return new Float32Array(curveCount * pointsPerCurve * 4);
}

export const CURVE_UNIFORM_FLOAT_COUNT = 24;
export const CURVE_VERTEX_FLOATS_PER_SAMPLE = 4;
export const CURVE_WEBGPU_WORKGROUP_SIZE = 64;
export const CURVE_OUTPUT_BYTES_PER_SAMPLE = 4 * Float32Array.BYTES_PER_ELEMENT;
export const CURVE_CONTROL_BYTES_PER_EDGE = CURVE_CONTROL_STRIDE * Float32Array.BYTES_PER_ELEMENT;

export function clampPointsPerCurve(pointsPerCurve: number): number {
	return Math.max(5, Math.min(360, Math.round(pointsPerCurve)));
}

export function curveTotalSamples(curveCount: number, pointsPerCurve: number): number {
	return curveCount * clampPointsPerCurve(pointsPerCurve);
}
