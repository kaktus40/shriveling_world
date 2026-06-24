import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from './geometry';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { computeFinalCountriesCpu } from '$lib/domain/precompute/cpu';
import type { CountryGeometryInput, FinalCountries, ProjectionPair } from '$lib/domain/precompute';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import { finalizeCountryGeometry, type FinalCountryGeometryInput } from '$lib/compute/shared/final-country-geometry';
import { runWebGl2FinalCountriesPass } from '$lib/compute/webgl2/passes/final-countries';
import { runWebGpuFinalCountriesPass } from '$lib/compute/webgpu/passes/final-countries';

/** Final-country runtime profiles supported by the application shell. */
export type FinalCountryRuntimeProfile = 'cpu' | 'webgl2' | 'webgpu';

/** Runtime inputs required to finalize the Babylon-ready country layer. */
export interface FinalCountryLayerInput {
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly datasetKey: string;
	readonly profile: FinalCountryRuntimeProfile;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly extrusionPercent: number;
	readonly webGl2Context?: WebGL2RenderingContext | null;
	readonly webGpuDevice?: GPUDevice | null;
}

function projectionModeToIndex(mode: AppProjectionMode): number {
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

function flattenCountryGeometryInput(
	countryGeometries: readonly CountryRenderPreGeometry[],
): CountryGeometryInput {
	const totalVertexLength = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
	const totalIndexLength = countryGeometries.reduce((sum, geometry) => sum + geometry.indexes.length, 0);
	const totalUvLength = countryGeometries.reduce((sum, geometry) => sum + geometry.uvs.length, 0);
	const countryVertexPositions = new Float32Array(totalVertexLength);
	const countryTriangleIndices = new Uint32Array(totalIndexLength);
	const countryUvCoordinates = new Float32Array(totalUvLength);
	let vertexOffset = 0;
	let indexOffset = 0;
	let uvOffset = 0;
	let triangleVertexOffset = 0;

	for (const geometry of countryGeometries) {
		countryVertexPositions.set(geometry.vertices, vertexOffset);
		countryUvCoordinates.set(geometry.uvs, uvOffset);
		for (let index = 0; index < geometry.indexes.length; index += 1) {
			countryTriangleIndices[indexOffset + index] = (geometry.indexes[index] ?? 0) + triangleVertexOffset;
		}
		vertexOffset += geometry.vertices.length;
		indexOffset += geometry.indexes.length;
		uvOffset += geometry.uvs.length;
		triangleVertexOffset += geometry.vertices.length / 3;
	}

	return {
		countryVertexPositions,
		countryTriangleIndices,
		countryUvCoordinates,
	};
}

function buildCpuFinalCountries(input: FinalCountryLayerInput): FinalCountries {
	const projection: ProjectionPair = {
		begin: projectionModeToIndex(input.projectionStart),
		end: projectionModeToIndex(input.projectionEnd),
		percent: input.projectionPercent,
	};
	const flattened = flattenCountryGeometryInput(input.countryGeometries);
	const cpuFinalCountries = computeFinalCountriesCpu(
		flattened,
		projection,
		APP_COUNTRY_EXTRUSION_LIMIT_METERS * (Math.max(0, Math.min(100, input.extrusionPercent)) / 100),
		input.datasetKey,
	);
	return cpuFinalCountries;
}

/**
 * Finalizes the country layer through the active GPU backend when available.
 *
 * The GPU backends keep the original stable indices and UVs; only the vertex
 * positions are replayed for the active projection mix and extrusion.
 */
export async function projectFinalCountries(input: FinalCountryLayerInput): Promise<FinalCountries> {
	if (input.profile === 'webgpu' && input.webGpuDevice) {
		const result = await runWebGpuFinalCountriesPass({
			device: input.webGpuDevice,
			countryGeometries: input.countryGeometries,
			projectionStart: input.projectionStart,
			projectionEnd: input.projectionEnd,
			projectionPercent: input.projectionPercent,
			projectionStartSettings: input.projectionStartSettings,
			projectionEndSettings: input.projectionEndSettings,
			extrusionPercent: input.extrusionPercent,
			datasetKey: input.datasetKey,
		});
		return result.finalCountries;
	}

	if (input.profile === 'webgpu' && input.webGl2Context) {
		const result = await runWebGl2FinalCountriesPass({
			gl: input.webGl2Context,
			countryGeometries: input.countryGeometries,
			projectionStart: input.projectionStart,
			projectionEnd: input.projectionEnd,
			projectionPercent: input.projectionPercent,
			projectionStartSettings: input.projectionStartSettings,
			projectionEndSettings: input.projectionEndSettings,
			extrusionPercent: input.extrusionPercent,
			datasetKey: input.datasetKey,
		});
		return result.finalCountries;
	}

	if (input.profile === 'webgl2' && input.webGl2Context) {
		const result = await runWebGl2FinalCountriesPass({
			gl: input.webGl2Context,
			countryGeometries: input.countryGeometries,
			projectionStart: input.projectionStart,
			projectionEnd: input.projectionEnd,
			projectionPercent: input.projectionPercent,
			projectionStartSettings: input.projectionStartSettings,
			projectionEndSettings: input.projectionEndSettings,
			extrusionPercent: input.extrusionPercent,
			datasetKey: input.datasetKey,
		});
		return result.finalCountries;
	}

	if (input.profile === 'webgl2' && input.webGpuDevice) {
		const result = await runWebGpuFinalCountriesPass({
			device: input.webGpuDevice,
			countryGeometries: input.countryGeometries,
			projectionStart: input.projectionStart,
			projectionEnd: input.projectionEnd,
			projectionPercent: input.projectionPercent,
			projectionStartSettings: input.projectionStartSettings,
			projectionEndSettings: input.projectionEndSettings,
			extrusionPercent: input.extrusionPercent,
			datasetKey: input.datasetKey,
		});
		return result.finalCountries;
	}

	return buildCpuFinalCountries(input);
}

/**
 * Finalizes one prepared country geometry for rendering.
 *
 * The stable topology contract stays untouched: indices and UVs are preserved
 * by the caller and only vertex positions are replayed here.
 */
export function projectFinalCountryGeometry(input: FinalCountryGeometryInput) {
	return finalizeCountryGeometry(input);
}
