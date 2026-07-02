import type { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import type { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import type { ProjectionSettings } from '$lib/application/app/projection';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import type { BindableBuffer } from '$lib/compute/backends/types';
import type { FinalCountriesContractInput } from '../../../shared/final-country-geometry';

/**
 * Static WebGPU resources allocated once per dataset for the final-country
 * kernel, using Babylon's ComputeShader + StorageBuffer.
 */
export interface WebGpuFinalCountriesContext {
	readonly computeShader: ComputeShader;
	readonly inputStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly outputStorage: StorageBuffer;
	readonly vertexCount: number;
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly cachedCountryTriangleIndices: Uint32Array;
	readonly cachedCountryUvCoordinates: Float32Array;
}

/** Per-replay projection parameters for the WebGPU final-country kernel. */
export interface WebGpuFinalCountriesDispatchInput extends FinalCountriesContractInput {
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
}

/** Output contract for the WebGPU final-country kernel. */
export interface WebGpuFinalCountriesPassResult {
	readonly bindableBuffer: BindableBuffer;
}
