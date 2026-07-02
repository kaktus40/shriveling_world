import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import type { WebGl2ComputeBackend } from '$lib/compute/backends/webgl2-backend';
import type { FinalCountriesContractInput } from '../../../shared/final-country-geometry';
import type { ProjectionSettings } from '$lib/application/app/projection';
import type { BindableBuffer } from '$lib/compute/backends/types';

/**
 * Static WebGL2 TF resources allocated once per dataset for the final-country
 * kernel.
 */
export interface WebGl2FinalCountriesContext {
	readonly backend: WebGl2ComputeBackend;
	readonly gl: WebGL2RenderingContext;
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly inputTexture: WebGLTexture;
	readonly outputBuffer: WebGLBuffer;
	readonly vertexCount: number;
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly cachedCountryTriangleIndices: Uint32Array;
	readonly cachedCountryUvCoordinates: Float32Array;
	readonly uniformLocations: WebGl2FinalCountriesUniformLocations;
}

/** Cached uniform locations for the TF program. */
export interface WebGl2FinalCountriesUniformLocations {
	readonly inputVertices: WebGLUniformLocation | null;
	readonly uniforms: WebGLUniformLocation | null;
	readonly projection: WebGLUniformLocation | null;
	readonly projectionSettingsStartA: WebGLUniformLocation | null;
	readonly projectionSettingsStartB: WebGLUniformLocation | null;
	readonly projectionSettingsEndA: WebGLUniformLocation | null;
	readonly projectionSettingsEndB: WebGLUniformLocation | null;
}

/** Per-replay projection input. */
export interface WebGl2FinalCountriesDispatchInput extends FinalCountriesContractInput {
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
}

/** Output contract — native buffer bound directly as vertex buffer. */
export interface WebGl2FinalCountriesPassResult {
	readonly bindableBuffer: BindableBuffer;
}
