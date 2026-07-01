import type { ProjectionSettings } from '$lib/application/app/projection';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import type { FinalCountries } from '$lib/domain/precompute';
import type { FinalCountriesContractInput } from '../../../shared/final-country-geometry';

/** Cached WebGL2 uniform locations for the final-country kernel. */
export interface WebGl2FinalCountriesUniformLocations {
	readonly uniforms: WebGLUniformLocation;
	readonly maxVertexCount: WebGLUniformLocation;
	readonly projection: WebGLUniformLocation;
	readonly projectionSettingsStartA: WebGLUniformLocation;
	readonly projectionSettingsStartB: WebGLUniformLocation;
	readonly projectionSettingsEndA: WebGLUniformLocation;
	readonly projectionSettingsEndB: WebGLUniformLocation;
}

/**
 * Static WebGL2 resources allocated once per dataset for the final-country
 * kernel. Kept alive across projection and extrusion replays.
 */
export interface WebGl2FinalCountriesContext {
	readonly gl: WebGL2RenderingContext;
	readonly program: WebGLProgram;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly quadBuffer: WebGLBuffer;
	readonly countryVertexTexture: WebGLTexture;
	readonly countryVertexCountsTexture: WebGLTexture;
	readonly outputTexture: WebGLTexture;
	readonly outputMetadataTexture: WebGLTexture;
	readonly framebuffer: WebGLFramebuffer;
	readonly uniformLocations: WebGl2FinalCountriesUniformLocations;
	readonly countryVerticesLocation: WebGLUniformLocation;
	readonly countryVertexCountsLocation: WebGLUniformLocation;
	readonly maxVertexCount: number;
	readonly countryCount: number;
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly cachedCountryTriangleIndices: Uint32Array;
	readonly cachedCountryUvCoordinates: Float32Array;
}

/** Per-replay projection parameters for the WebGL2 final-country kernel. */
export interface WebGl2FinalCountriesDispatchInput extends FinalCountriesContractInput {
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
}

/** Output contract for the WebGL2 final-country kernel. */
export interface WebGl2FinalCountriesPassResult {
	readonly finalCountries: FinalCountries;
}
