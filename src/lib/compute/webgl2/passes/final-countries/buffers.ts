import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import type { FinalCountries } from '$lib/domain/precompute';

/** Input contract for the WebGL2 final-country kernel. */
export interface WebGl2FinalCountriesPassInput {
	readonly gl: WebGL2RenderingContext;
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly extrusionPercent: number;
	readonly datasetKey: string;
}

/** Output contract for the WebGL2 final-country kernel. */
export interface WebGl2FinalCountriesPassResult {
	readonly finalCountries: FinalCountries;
}
