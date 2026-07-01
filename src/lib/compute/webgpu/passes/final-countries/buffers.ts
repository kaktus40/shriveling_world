import type { ProjectionSettings } from '$lib/application/app/projection';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import type { FinalCountries } from '$lib/domain/precompute';
import type { FinalCountriesContractInput } from '../../../shared/final-country-geometry';

/**
 * Static WebGPU resources allocated once per dataset for the final-country
 * kernel. Kept alive across projection and extrusion replays.
 */
export interface WebGpuFinalCountriesContext {
	readonly device: GPUDevice;
	readonly shaderModule: GPUShaderModule;
	readonly pipeline: GPUComputePipeline;
	readonly inputVertices: GPUBuffer;
	readonly uniformBuffer: GPUBuffer;
	readonly outputVertices: GPUBuffer;
	readonly bindGroup: GPUBindGroup;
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
	readonly finalCountries: FinalCountries;
}
