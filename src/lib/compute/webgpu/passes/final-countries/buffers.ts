import type { ProjectionSettings } from '$lib/application/app/projection';
import type { FinalCountries } from '$lib/domain/precompute';
import type { FinalCountriesContractInput } from '../../../shared/final-country-geometry';

/** Input contract for the WebGPU final-country kernel. */
export interface WebGpuFinalCountriesPassInput extends FinalCountriesContractInput {
	readonly device: GPUDevice;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
}

/** Output contract for the WebGPU final-country kernel. */
export interface WebGpuFinalCountriesPassResult {
	readonly finalCountries: FinalCountries;
}
