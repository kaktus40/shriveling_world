import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { computeFinalCountriesCpu } from '$lib/domain/precompute/cpu';
import type { FinalCountries } from '$lib/domain/precompute';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import {
	finalizeCountryGeometry,
	buildFinalCountriesWithCachedTopology,
	type FinalCountryGeometryInput,
} from '$lib/compute/shared/final-country-geometry';
import type { CountryComputeKernel, FinalCountriesDispatchInput } from '$lib/compute/backends/compute-backend';
import type { BindableBuffer } from '$lib/compute/backends/types';

export type FinalCountryRuntimeProfile = 'cpu' | 'webgl2' | 'webgpu';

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
	readonly kernel?: CountryComputeKernel | null;
}

export type FinalCountriesResult =
	| { readonly kind: 'cpureadback'; readonly finalCountries: FinalCountries }
	| { readonly kind: 'native'; readonly bindableBuffer: BindableBuffer };

// ── Runtime cache ─────────────────────────────────────────────────────────

interface CachedKernel {
	readonly kernel: CountryComputeKernel;
	readonly signature: string;
	readonly context: import('$lib/compute/backends/compute-backend').PreparedCountryContext;
}

let cachedKernel: CachedKernel | null = null;

function geometrySignature(input: FinalCountryLayerInput): string {
	const totalVertices = input.countryGeometries.reduce((sum, g) => sum + g.vertices.length, 0);
	return `${input.datasetKey}|${input.countryGeometries.length}|${totalVertices}`;
}

export function disposeCountryFinalizationRuntime(): void {
	if (cachedKernel) {
		cachedKernel.kernel.dispose(cachedKernel.context);
		cachedKernel = null;
	}
}

function resolveKernel(input: FinalCountryLayerInput): CountryComputeKernel | null {
	const kernel = input.kernel;
	if (!kernel) return null;
	if (input.profile === kernel.profile) return kernel;
	// Profile mismatch — the caller switched profiles since last dispatch
	return null;
}

function ensureContext(input: FinalCountryLayerInput, kernel: CountryComputeKernel) {
	const signature = geometrySignature(input);
	if (cachedKernel?.kernel === kernel && cachedKernel?.signature === signature) {
		return cachedKernel.context;
	}
	disposeCountryFinalizationRuntime();
	const context = kernel.prepare(input.countryGeometries);
	if (context) {
		cachedKernel = { kernel, signature, context };
	}
	return context;
}

function buildDispatchInput(input: FinalCountryLayerInput): FinalCountriesDispatchInput {
	return {
		countryGeometries: input.countryGeometries,
		datasetKey: input.datasetKey,
		projectionStart: input.projectionStart,
		projectionEnd: input.projectionEnd,
		projectionPercent: input.projectionPercent,
		projectionStartSettings: input.projectionStartSettings,
		projectionEndSettings: input.projectionEndSettings,
		extrusionPercent: input.extrusionPercent,
	};
}

// ── Public API ────────────────────────────────────────────────────────────

export async function projectFinalCountries(input: FinalCountryLayerInput): Promise<FinalCountriesResult | null> {
	const kernel = resolveKernel(input);

	if (kernel) {
		const context = ensureContext(input, kernel);
		if (context) {
			const result = await kernel.dispatch(context, buildDispatchInput(input));

			if (result.kind === 'native') {
				return { kind: 'native', bindableBuffer: result.bindableBuffer };
			}

			// readback — construct FinalCountries from GPU positions + cached topology
			const dispatchInput = buildDispatchInput(input);
			const finalCountries = buildFinalCountriesWithCachedTopology(
				dispatchInput,
				result.positions,
				context.cachedCountryTriangleIndices,
				context.cachedCountryUvCoordinates,
			);
			return { kind: 'cpureadback', finalCountries };
		}
	}

	// CPU fallback
	const finalCountries = computeFinalCountriesCpu(
		input.countryGeometries,
		input.projectionStart,
		input.projectionEnd,
		input.projectionPercent,
		input.projectionStartSettings,
		input.projectionEndSettings,
		input.extrusionPercent,
		input.datasetKey,
	);
	return { kind: 'cpureadback', finalCountries };
}

export function projectFinalCountryGeometry(input: FinalCountryGeometryInput) {
	return finalizeCountryGeometry(input);
}
