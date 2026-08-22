import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from '$lib/application/app/geometry';
import {
	APP_DEFAULT_PROJECTION_SETTINGS,
	projectAppGeographicPoint,
	type AppProjectionMode,
	type ProjectionSettings,
} from '$lib/application/app/projection';
import type { CountryRenderPreGeometry } from '$lib/domain/geography';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import {
	packProjectionDualSettingsUniformBlock,
	toProjectionSettingsUniformInput,
} from '$lib/compute/shared/projection-uniforms';
import type { FinalCountriesDispatchInput } from '$lib/compute/backends/compute-backend';

/** Input contract used by the country finalization kernels. */
export interface FinalCountryGeometryInput {
	readonly source: CountryRenderPreGeometry;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings?: ProjectionSettings;
	readonly projectionEndSettings?: ProjectionSettings;
	readonly extrusionPercent: number;
}

/** Output contract emitted by the country finalization kernels. */
export interface FinalCountryGeometryOutput {
	readonly positions: Float32Array;
	readonly indices: Uint32Array;
	readonly uvs: Float32Array;
}

/** Minimal input required to rebuild the country dispatch contract. */
export interface FinalCountriesContractInput {
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly extrusionPercent: number;
}

/** Maps an application projection mode to the canonical final-country index. */
export function projectionModeToIndex(mode: AppProjectionMode): number {
	switch (mode) {
		case 'none':
			return 0;
		case 'equirectangular':
			return 1;
		case 'Mercator':
			return 2;
		case 'Winkel':
			return 3;
		case 'Eckert':
			return 4;
		case 'vanDerGrinten':
			return 5;
		case 'conicEquidistant':
			return 6;
		default:
			return 0;
	}
}

/** Flattens stable country triangle indices into one Babylon-ready buffer. */
export function flattenCountryIndices(countryGeometries: readonly CountryRenderPreGeometry[]): Uint32Array {
	const totalLength = countryGeometries.reduce((sum, geometry) => sum + geometry.indexes.length, 0);
	const indices = new Uint32Array(totalLength);
	let indexOffset = 0;
	let vertexOffset = 0;
	for (const geometry of countryGeometries) {
		for (let localIndex = 0; localIndex < geometry.indexes.length; localIndex += 1) {
			indices[indexOffset++] = (geometry.indexes[localIndex] ?? 0) + vertexOffset / 3;
		}
		vertexOffset += geometry.vertices.length;
	}
	return indices;
}

/** Flattens stable country UV coordinates into one Babylon-ready buffer. */
export function flattenCountryUvs(countryGeometries: readonly CountryRenderPreGeometry[]): Float32Array {
	const totalLength = countryGeometries.reduce((sum, geometry) => sum + geometry.uvs.length, 0);
	const uvs = new Float32Array(totalLength);
	let offset = 0;
	for (const geometry of countryGeometries) {
		uvs.set(geometry.uvs, offset);
		offset += geometry.uvs.length;
	}
	return uvs;
}

function clampPercent(value: number): number {
	return Math.max(0, Math.min(100, value));
}

/**
 * Packs all country vertex data into a flat `Float32Array` with a 4-float
 * stride per vertex: `[longitude, latitude, z, isExtruded]`.
 *
 * Shared by both WebGPU (storage buffer upload) and WebGL2 (RGBA32F texture).
 */
export function buildCountryVertexPayload(
	countryGeometries: readonly CountryRenderPreGeometry[],
): Float32Array {
	const totalVertices = countryGeometries.reduce((sum, g) => sum + g.vertices.length / 3, 0);
	const payload = new Float32Array(totalVertices * 4);
	let offset = 0;
	for (const geometry of countryGeometries) {
		const vertexCount = geometry.vertices.length / 3;
		const bottomVertexCount = geometry.bottomVertexCount;
		for (let index = 0; index < vertexCount; index += 1) {
			const base = index * 3;
			payload[offset++] = geometry.vertices[base] ?? 0;
			payload[offset++] = geometry.vertices[base + 1] ?? 0;
			payload[offset++] = geometry.vertices[base + 2] ?? 0;
			payload[offset++] = index >= bottomVertexCount ? 1 : 0;
		}
	}
	return payload;
}

/**
 * Builds the 24-float uniform block consumed by both the WGSL and GLSL
 * final-country kernels.
 *
 * Layout (6 `vec4`s):
 * - `[0..3]` totalVertices, earthRadius, extrusionHeight, globeRadius
 * - `[4..7]` projectionInit, projectionEnd, projectionPercent, globeRadius
 * - `[8..15]` start reference + standardParallels + zCoeff
 * - `[16..23]` end reference + standardParallels + zCoeff
 */
export function buildCountryUniformBlock(input: FinalCountriesDispatchInput): Float32Array {
	const totalVertices = input.countryGeometries.reduce(
		(sum, g) => sum + g.vertices.length / 3,
		0,
	);
	const extrusionHeightMeters =
		APP_COUNTRY_EXTRUSION_LIMIT_METERS * (Math.max(0, Math.min(100, input.extrusionPercent)) / 100);
	return packProjectionDualSettingsUniformBlock(
		[totalVertices, EARTH_RADIUS_METERS, extrusionHeightMeters, input.projectionStartSettings.globeRadius],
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

/**
 * Finalizes one prepared country geometry for rendering.
 *
 * The stable topology contract stays untouched: indices and UVs are preserved
 * by the caller and only vertex positions are replayed here.
 */
export function finalizeCountryGeometry(input: FinalCountryGeometryInput): FinalCountryGeometryOutput {
	const positions = new Float32Array(input.source.vertices.length);
	const extrusionMeters =
		APP_COUNTRY_EXTRUSION_LIMIT_METERS * (clampPercent(input.extrusionPercent) / 100);
	const startSettings = input.projectionStartSettings ?? APP_DEFAULT_PROJECTION_SETTINGS;
	const endSettings = input.projectionEndSettings ?? startSettings;

	for (let index = 0; index < input.source.vertices.length; index += 3) {
		const vertexIndex = index / 3;
		const heightMeters = vertexIndex >= input.source.bottomVertexCount ? -extrusionMeters : 0;
		const [x, y, z] = projectAppGeographicPoint(
			input.source.vertices[index] ?? 0,
			input.source.vertices[index + 1] ?? 0,
			heightMeters,
			input.projectionStart,
			input.projectionEnd,
			input.projectionPercent,
			startSettings,
			endSettings,
		);
		positions[index] = x;
		positions[index + 1] = y;
		positions[index + 2] = z;
	}

	return {
		positions,
		indices: input.source.indexes,
		uvs: input.source.uvs,
	};
}
