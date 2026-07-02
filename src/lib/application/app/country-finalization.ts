import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { computeFinalCountriesCpu } from '$lib/domain/precompute/cpu';
import type { FinalCountries } from '$lib/domain/precompute';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import { finalizeCountryGeometry, projectionModeToIndex, type FinalCountryGeometryInput } from '$lib/compute/shared/final-country-geometry';
import {
	disposeWebGl2FinalCountriesContext,
	prepareWebGl2FinalCountriesContext,
	runWebGl2FinalCountriesPass,
} from '$lib/compute/webgl2/passes/final-countries';
import {
	disposeWebGpuFinalCountriesContext,
	prepareWebGpuFinalCountriesContext,
	runWebGpuFinalCountriesPass,
} from '$lib/compute/webgpu/passes/final-countries';
import type { WebGl2FinalCountriesContext } from '$lib/compute/webgl2/passes/final-countries/buffers';
import type { WebGpuFinalCountriesContext } from '$lib/compute/webgpu/passes/final-countries/buffers';
import type { WebGpuComputeBackend } from '$lib/compute/backends/webgpu-backend';
import type { WebGl2ComputeBackend } from '$lib/compute/backends/webgl2-backend';
import type { BindableBuffer } from '$lib/compute/backends/types';
import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from './geometry';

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
	readonly webGpuBackend?: WebGpuComputeBackend | null;
	readonly webGl2Backend?: WebGl2ComputeBackend | null;
}

type CountryFinalizationRuntime =
	| {
			readonly backend: 'webgpu';
			readonly device: WebGpuComputeBackend;
			readonly signature: string;
			readonly context: WebGpuFinalCountriesContext;
	  }
	| {
			readonly backend: 'webgl2';
			readonly gl: WebGl2ComputeBackend;
			readonly signature: string;
			readonly context: WebGl2FinalCountriesContext;
	  };

let countryFinalizationRuntime: CountryFinalizationRuntime | null = null;

function geometrySignature(input: FinalCountryLayerInput): string {
	const totalVertices = input.countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
	return `${input.datasetKey}|${input.countryGeometries.length}|${totalVertices}`;
}

export function disposeCountryFinalizationRuntime(): void {
	if (!countryFinalizationRuntime) {
		return;
	}
	if (countryFinalizationRuntime.backend === 'webgpu') {
		disposeWebGpuFinalCountriesContext(countryFinalizationRuntime.context);
	} else {
		disposeWebGl2FinalCountriesContext(countryFinalizationRuntime.context);
	}
	countryFinalizationRuntime = null;
}

function resolveCountryBackend(input: FinalCountryLayerInput): 'webgpu' | 'webgl2' | 'cpu' {
	if (input.profile === 'webgpu') {
		return input.webGpuBackend ? 'webgpu' : input.webGl2Backend ? 'webgl2' : 'cpu';
	}
	if (input.profile === 'webgl2') {
		return input.webGl2Backend ? 'webgl2' : input.webGpuBackend ? 'webgpu' : 'cpu';
	}
	return 'cpu';
}

function ensureWebGpuContext(input: FinalCountryLayerInput): WebGpuFinalCountriesContext | null {
	const backend = input.webGpuBackend;
	if (!backend) {
		return null;
	}
	const signature = geometrySignature(input);
	if (
		countryFinalizationRuntime?.backend === 'webgpu' &&
		countryFinalizationRuntime.device === backend &&
		countryFinalizationRuntime.signature === signature
	) {
		return countryFinalizationRuntime.context;
	}
	disposeCountryFinalizationRuntime();
	const context = prepareWebGpuFinalCountriesContext(backend, input.countryGeometries);
	if (context) {
		countryFinalizationRuntime = { backend: 'webgpu', device: backend, signature, context };
	}
	return context;
}

function ensureWebGl2Context(input: FinalCountryLayerInput): WebGl2FinalCountriesContext | null {
	const backend = input.webGl2Backend;
	if (!backend) {
		return null;
	}
	const signature = geometrySignature(input);
	if (
		countryFinalizationRuntime?.backend === 'webgl2' &&
		countryFinalizationRuntime.gl === backend &&
		countryFinalizationRuntime.signature === signature
	) {
		return countryFinalizationRuntime.context;
	}
	disposeCountryFinalizationRuntime();
	const context = prepareWebGl2FinalCountriesContext(backend, input.countryGeometries);
	if (context) {
		countryFinalizationRuntime = { backend: 'webgl2', gl: backend, signature, context };
	}
	return context;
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

export type FinalCountriesResult =
	| { readonly kind: 'cpureadback'; readonly finalCountries: FinalCountries }
	| { readonly kind: 'native'; readonly bindableBuffer: BindableBuffer };

export async function projectFinalCountries(input: FinalCountryLayerInput): Promise<FinalCountriesResult | null> {
	const backend = resolveCountryBackend(input);

	if (backend === 'webgpu') {
		const context = ensureWebGpuContext(input);
		if (context) {
			return {
				kind: 'native',
				bindableBuffer: (await runWebGpuFinalCountriesPass(context, {
					countryGeometries: input.countryGeometries,
					datasetKey: input.datasetKey,
					projectionStart: input.projectionStart,
					projectionEnd: input.projectionEnd,
					projectionPercent: input.projectionPercent,
					projectionStartSettings: input.projectionStartSettings,
					projectionEndSettings: input.projectionEndSettings,
					extrusionPercent: input.extrusionPercent,
				})).bindableBuffer,
			};
		}
	}

	if (backend === 'webgl2') {
		const context = ensureWebGl2Context(input);
		if (context) {
			const passResult = await runWebGl2FinalCountriesPass(context, {
				countryGeometries: input.countryGeometries,
				datasetKey: input.datasetKey,
				projectionStart: input.projectionStart,
				projectionEnd: input.projectionEnd,
				projectionPercent: input.projectionPercent,
				projectionStartSettings: input.projectionStartSettings,
				projectionEndSettings: input.projectionEndSettings,
				extrusionPercent: input.extrusionPercent,
			});
			const clampedExtrusionPercent = Math.max(0, Math.min(100, input.extrusionPercent));
			const extrusionHeightMeters = APP_COUNTRY_EXTRUSION_LIMIT_METERS * (clampedExtrusionPercent / 100);
			const finalCountries: FinalCountries = {
				datasetKey: input.datasetKey,
				projection: {
					begin: projectionModeToIndex(input.projectionStart),
					end: projectionModeToIndex(input.projectionEnd),
					percent: input.projectionPercent,
				},
				extrusionHeightMeters,
				countryVertexPositions: passResult.positions,
				countryTriangleIndices: context.cachedCountryTriangleIndices,
				countryUvCoordinates: context.cachedCountryUvCoordinates,
			};
			return { kind: 'cpureadback', finalCountries };
		}
	}

	const finalCountries = buildCpuFinalCountries(input);
	return { kind: 'cpureadback', finalCountries };
}

export function projectFinalCountryGeometry(input: FinalCountryGeometryInput) {
	return finalizeCountryGeometry(input);
}
