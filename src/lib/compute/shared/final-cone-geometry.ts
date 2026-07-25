import type { StaticTownPrecompute } from '$lib/domain/precompute';
import { EARTH_RADIUS_METERS } from './constants';
import { projectionModeToIndex } from './final-country-geometry';
import {
	packProjectionDualSettingsUniformBlock,
	toProjectionSettingsUniformInput,
} from './projection-uniforms';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';

export const CONE_MATRIX_COLUMN_COUNT = 4;

export function extractCitySummitsEcef(
	staticTown: StaticTownPrecompute,
	cityCount: number,
): Float32Array {
	const m = staticTown.cityNed2EcefMatrices;
	const summits = new Float32Array(cityCount * 3);
	for (let i = 0; i < cityCount; i++) {
		const matrixOffset = i * 16;
		summits[i * 3] = m[matrixOffset + 12];
		summits[i * 3 + 1] = m[matrixOffset + 13];
		summits[i * 3 + 2] = m[matrixOffset + 14];
	}
	return summits;
}

export function packCityMatricesColumns(
	staticTown: StaticTownPrecompute,
	cityCount: number,
): Float32Array {
	const m = staticTown.cityNed2EcefMatrices;
	const packed = new Float32Array(cityCount * 16);
	packed.set(m.subarray(0, cityCount * 16), 0);
	return packed;
}

export function buildConeRawUniformBlock(
	cityCount: number,
	azimuthSampleCount: number,
	coneLengthMeters: number,
	roadAlpha: number,
	attenuationRadians: number,
	rawRimTextureWidth: number,
	rawRimTextureHeight: number,
): Float32Array {
	const totalRays = cityCount * azimuthSampleCount;
	return new Float32Array([
		totalRays,
		cityCount,
		azimuthSampleCount,
		roadAlpha,
		coneLengthMeters,
		attenuationRadians,
		rawRimTextureWidth,
		rawRimTextureHeight,
	]);
}

export function computeRawRimTextureDimensions(
	cityCount: number,
	azimuthSampleCount: number,
	maxTextureSize: number,
): { readonly width: number; readonly height: number } {
	const rayCount = cityCount * azimuthSampleCount;
	if (cityCount > 0 && azimuthSampleCount > 0 && cityCount <= maxTextureSize && azimuthSampleCount <= maxTextureSize) {
		return { width: azimuthSampleCount, height: cityCount };
	}
	const width = Math.min(Math.max(rayCount, 1), maxTextureSize);
	return { width, height: Math.max(1, Math.ceil(rayCount / width)) };
}

export function buildConeIntersectionUniformBlock(
	cityCount: number,
	azimuthSampleCount: number,
	neighborLimit: number,
	stabilityLimit: number,
	algorithmMode: number = 0,
): Float32Array {
	const totalRays = cityCount * azimuthSampleCount;
	return new Float32Array([
		totalRays,
		cityCount,
		azimuthSampleCount,
		neighborLimit,
		stabilityLimit,
		algorithmMode,
		0,
		0,
	]);
}

export interface ConeFinalizationInputUniforms {
	cityCount: number;
	azimuthSampleCount: number;
	restrictionMode: number;
	projectionStart: AppProjectionMode;
	projectionEnd: AppProjectionMode;
	projectionPercent: number;
	projectionStartSettings: ProjectionSettings;
	projectionEndSettings: ProjectionSettings;
}

export function buildConeFinalUniformBlock(
	input: ConeFinalizationInputUniforms,
): Float32Array {
	const totalRays = input.cityCount * input.azimuthSampleCount;
	return packProjectionDualSettingsUniformBlock(
		[
			totalRays,
			input.cityCount,
			input.azimuthSampleCount,
			input.restrictionMode,
		],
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

export const CONE_RAW_UNIFORM_FLOAT_COUNT = 8;
export const CONE_INTERSECTION_UNIFORM_FLOAT_COUNT = 8;
export const CONE_FINAL_UNIFORM_FLOAT_COUNT = 24;
export const COMBINED_RAW_FINAL_UNIFORM_FLOAT_COUNT = 28;

export interface CombinedRawFinalInputUniforms extends ConeFinalizationInputUniforms {
	coneLengthMeters: number;
	userScale: number;
}

export function buildCombinedRawFinalUniformBlock(
	input: CombinedRawFinalInputUniforms,
): Float32Array {
	const totalRays = input.cityCount * input.azimuthSampleCount;
	const startSettings = toProjectionSettingsUniformInput(input.projectionStartSettings);
	const endSettings = toProjectionSettingsUniformInput(input.projectionEndSettings);
	return new Float32Array([
		totalRays,
		input.cityCount,
		input.azimuthSampleCount,
		input.restrictionMode,
		input.coneLengthMeters,
		input.userScale,
		EARTH_RADIUS_METERS,
		0,
		projectionModeToIndex(input.projectionStart),
		projectionModeToIndex(input.projectionEnd),
		input.projectionPercent,
		input.projectionStartSettings.globeRadius,
		startSettings.referenceLongitudeRadians,
		startSettings.referenceLatitudeRadians,
		startSettings.referenceHeightMeters,
		startSettings.standardParallel1Radians,
		startSettings.standardParallel2Radians,
		startSettings.zCoefficient,
		0,
		0,
		endSettings.referenceLongitudeRadians,
		endSettings.referenceLatitudeRadians,
		endSettings.referenceHeightMeters,
		endSettings.standardParallel1Radians,
		endSettings.standardParallel2Radians,
		endSettings.zCoefficient,
		0,
		0,
	]);
}

export const RAW_CONE_RIM_BYTES_PER_RAY = 4 * Float32Array.BYTES_PER_ELEMENT;
export const CISELED_CONE_RIM_BYTES_PER_RAY = 4 * Float32Array.BYTES_PER_ELEMENT;
export const T_CONES_BYTES_PER_RAY = 1 * Float32Array.BYTES_PER_ELEMENT;

export function computeRawConeBufferByteLength(
	cityCount: number,
	azimuthSampleCount: number,
): number {
	return cityCount * azimuthSampleCount * RAW_CONE_RIM_BYTES_PER_RAY;
}

export function computeCiseledConeBufferByteLength(
	cityCount: number,
	azimuthSampleCount: number,
): number {
	return cityCount * azimuthSampleCount * T_CONES_BYTES_PER_RAY;
}

export function computeIntersectionMetadataByteLength(
	cityCount: number,
	azimuthSampleCount: number,
): number {
	const rayCount = cityCount * azimuthSampleCount;
	return rayCount * (Float32Array.BYTES_PER_ELEMENT + Uint32Array.BYTES_PER_ELEMENT * 3);
}

export function computeFinalConeGeometryByteLength(
	cityCount: number,
	azimuthSampleCount: number,
): number {
	return cityCount * azimuthSampleCount * 4 * Float32Array.BYTES_PER_ELEMENT;
}

export function computeFinalConeUvsByteLength(
	cityCount: number,
	azimuthSampleCount: number,
): number {
	return cityCount * (azimuthSampleCount + 1) * 2 * Float32Array.BYTES_PER_ELEMENT;
}
