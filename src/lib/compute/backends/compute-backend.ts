import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import type { ProjectionSettings } from '$lib/application/app/projection';
import type { BindableBuffer } from './types';
import type { FinalCountriesContractInput } from '../shared/final-country-geometry';

// ── Public types ──────────────────────────────────────────────────────────

/** Dispatch input shared by all profiles for the final-country kernel. */
export interface FinalCountriesDispatchInput extends FinalCountriesContractInput {
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
}

/**
 * Opaque context returned by `prepare` and consumed by `dispatch`/`dispose`.
 *
 * Contains the shared fields every caller needs (vertex count, cached topology)
 * plus an opaque `resources` bag each backend fills with its own GPU handles.
 */
export interface PreparedCountryContext {
	readonly vertexCount: number;
	readonly cachedCountryTriangleIndices: Uint32Array;
	readonly cachedCountryUvCoordinates: Float32Array;
}

/** Result of a country projection dispatch. */
export type FinalCountriesDispatchResult =
	| { readonly kind: 'native'; readonly bindableBuffer: BindableBuffer }
	| { readonly kind: 'float32'; readonly data: Float32Array };

/**
 * Uniform interface every compute profile implements for the final-country
 * kernel.
 *
 * Each backend owns its internal GPU resources (compute shaders, TF programs,
 * storage buffers, GL state). Callers see only the three-phase lifecycle:
 *
 * 1. `prepare` — allocate persistent resources once per dataset.
 * 2. `dispatch` — rewrite projection uniforms and run the kernel; returns
 *    either a native `BindableBuffer` (zero-copy, WebGPU) or a readback
 *    `Float32Array` (WebGL2).
 * 3. `dispose` — release all GPU resources.
 *
 * The context returned by `prepare` is opaque: it carries shared metadata plus
 * a profile-specific `resources` bag the backend casts back internally.
 */
export interface CountryComputeKernel {
	readonly profile: 'webgpu' | 'webgl2';

	disposeResources?(): void;

	prepare(geometries: readonly CountryRenderPreGeometry[]): PreparedCountryContext | null;

	dispose(context: PreparedCountryContext): void;

	dispatch(
		context: PreparedCountryContext,
		input: FinalCountriesDispatchInput,
	): Promise<FinalCountriesDispatchResult>;
}
