import type { ProjectionSettings } from '$lib/application/app/projection';
import type { FinalCountries } from '$lib/domain/precompute';
import type { FinalCountriesContractInput } from '../../../shared/final-country-geometry';

/** Input contract for the WebGL2 final-country kernel. */
export interface WebGl2FinalCountriesPassInput extends FinalCountriesContractInput {
	readonly gl: WebGL2RenderingContext;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
}

/** Output contract for the WebGL2 final-country kernel. */
export interface WebGl2FinalCountriesPassResult {
	readonly finalCountries: FinalCountries;
}
