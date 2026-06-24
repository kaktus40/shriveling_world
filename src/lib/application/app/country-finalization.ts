import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { computeFinalCountriesCpu } from '$lib/domain/precompute/cpu';
import type { FinalCountries } from '$lib/domain/precompute';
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

function buildCpuFinalCountries(input: FinalCountryLayerInput): FinalCountries {
	return computeFinalCountriesCpu(
		input.countryGeometries,
		input.projectionStart,
		input.projectionEnd,
		input.projectionPercent,
		input.projectionStartSettings,
		input.projectionEndSettings,
		input.extrusionPercent,
		input.datasetKey,
	);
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

	return computeFinalCountriesCpu(
		input.countryGeometries,
		input.projectionStart,
		input.projectionEnd,
		input.projectionPercent,
		input.projectionStartSettings,
		input.projectionEndSettings,
		input.extrusionPercent,
		input.datasetKey,
	);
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
