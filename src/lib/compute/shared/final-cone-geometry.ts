import type { StaticTownPrecompute } from '$lib/domain/topology';
import { EARTH_RADIUS_METERS } from './constants';
import { projectionModeToIndex } from './final-country-geometry';
import {
	packProjectionDualSettingsUniformBlock,
	toProjectionSettingsUniformInput,
} from './projection-uniforms';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';

export function packCityMatricesColumns(
	staticTown: StaticTownPrecompute,
	cityCount: number,
): Float32Array {
	const m = staticTown.cityNed2EcefMatrices;
	// cityNed2EcefMatrices is per-city: [north0, east0, down0, summit0, north1, ...]
	// Texture expects row-major: [north0, north1, ..., east0, east1, ...]
	const packed = new Float32Array(cityCount * 16);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const srcBase = cityIndex * 16;
		for (let row = 0; row < 4; row += 1) {
			const dstBase = row * cityCount * 4 + cityIndex * 4;
			packed[dstBase] = m[srcBase + row * 4];
			packed[dstBase + 1] = m[srcBase + row * 4 + 1];
			packed[dstBase + 2] = m[srcBase + row * 4 + 2];
			packed[dstBase + 3] = m[srcBase + row * 4 + 3];
		}
	}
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
	algorithmMode: number = 1,
): Float32Array {
	const totalRays = cityCount * azimuthSampleCount;
	return new Float32Array([
		totalRays,
		cityCount,
		azimuthSampleCount,
		neighborLimit,
		360,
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

export const CONE_RAW_UNIFORM_FLOAT_COUNT = 8;
export const CONE_INTERSECTION_UNIFORM_FLOAT_COUNT = 8;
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

const RAW_CONE_RIM_BYTES_PER_RAY = 4 * Float32Array.BYTES_PER_ELEMENT;
const FUSED_CONES_BYTES_PER_RAY = 4 * Float32Array.BYTES_PER_ELEMENT;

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
	return cityCount * azimuthSampleCount * FUSED_CONES_BYTES_PER_RAY;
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
