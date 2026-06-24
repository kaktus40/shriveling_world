import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import type { FinalCountries } from '$lib/domain/precompute';

/** Input contract for the WebGPU final-country kernel. */
export interface WebGpuFinalCountriesPassInput {
	readonly device: GPUDevice;
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly extrusionPercent: number;
	readonly datasetKey: string;
}

/** Output contract for the WebGPU final-country kernel. */
export interface WebGpuFinalCountriesPassResult {
	readonly finalCountries: FinalCountries;
}
