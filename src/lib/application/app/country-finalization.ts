import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { computeFinalCountriesCpu } from '$lib/domain/precompute/cpu';
import type { FinalCountries } from '$lib/domain/precompute';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import { finalizeCountryGeometry, type FinalCountryGeometryInput } from '$lib/compute/shared/final-country-geometry';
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

type CountryFinalizationRuntime =
	| {
			readonly backend: 'webgpu';
			readonly device: GPUDevice;
			readonly signature: string;
			readonly context: WebGpuFinalCountriesContext;
	  }
	| {
			readonly backend: 'webgl2';
			readonly gl: WebGL2RenderingContext;
			readonly signature: string;
			readonly context: WebGl2FinalCountriesContext;
	  };

let countryFinalizationRuntime: CountryFinalizationRuntime | null = null;

function geometrySignature(input: FinalCountryLayerInput): string {
	const totalVertices = input.countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
	return `${input.datasetKey}|${input.countryGeometries.length}|${totalVertices}`;
}

/** Releases the active GPU context, if any. Call on dataset reset or unmount. */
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
		return input.webGpuDevice ? 'webgpu' : input.webGl2Context ? 'webgl2' : 'cpu';
	}
	if (input.profile === 'webgl2') {
		return input.webGl2Context ? 'webgl2' : input.webGpuDevice ? 'webgpu' : 'cpu';
	}
	return 'cpu';
}

function ensureWebGpuContext(input: FinalCountryLayerInput): WebGpuFinalCountriesContext | null {
	const device = input.webGpuDevice;
	if (!device) {
		return null;
	}
	const signature = geometrySignature(input);
	if (
		countryFinalizationRuntime?.backend === 'webgpu' &&
		countryFinalizationRuntime.device === device &&
		countryFinalizationRuntime.signature === signature
	) {
		return countryFinalizationRuntime.context;
	}
	disposeCountryFinalizationRuntime();
	const context = prepareWebGpuFinalCountriesContext(device, input.countryGeometries);
	if (context) {
		countryFinalizationRuntime = { backend: 'webgpu', device, signature, context };
	}
	return context;
}

function ensureWebGl2Context(input: FinalCountryLayerInput): WebGl2FinalCountriesContext | null {
	const gl = input.webGl2Context;
	if (!gl) {
		return null;
	}
	const signature = geometrySignature(input);
	if (
		countryFinalizationRuntime?.backend === 'webgl2' &&
		countryFinalizationRuntime.gl === gl &&
		countryFinalizationRuntime.signature === signature
	) {
		return countryFinalizationRuntime.context;
	}
	disposeCountryFinalizationRuntime();
	const context = prepareWebGl2FinalCountriesContext(gl, input.countryGeometries);
	if (context) {
		countryFinalizationRuntime = { backend: 'webgl2', gl, signature, context };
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

/**
 * Finalizes the country layer through the persistent GPU backend when available.
 *
 * GPU resources are allocated once per dataset and reused across projection and
 * extrusion replays. A dataset change resets the runtime. The stable indices
 * and UVs are untouched; only vertex positions are replayed for the active mix.
 */
export async function projectFinalCountries(input: FinalCountryLayerInput): Promise<FinalCountries> {
	const backend = resolveCountryBackend(input);

	if (backend === 'webgpu') {
		const context = ensureWebGpuContext(input);
		if (context) {
			const result = await runWebGpuFinalCountriesPass(context, {
				countryGeometries: input.countryGeometries,
				datasetKey: input.datasetKey,
				projectionStart: input.projectionStart,
				projectionEnd: input.projectionEnd,
				projectionPercent: input.projectionPercent,
				projectionStartSettings: input.projectionStartSettings,
				projectionEndSettings: input.projectionEndSettings,
				extrusionPercent: input.extrusionPercent,
			});
			return result.finalCountries;
		}
	}

	if (backend === 'webgl2') {
		const context = ensureWebGl2Context(input);
		if (context) {
			const result = await runWebGl2FinalCountriesPass(context, {
				countryGeometries: input.countryGeometries,
				datasetKey: input.datasetKey,
				projectionStart: input.projectionStart,
				projectionEnd: input.projectionEnd,
				projectionPercent: input.projectionPercent,
				projectionStartSettings: input.projectionStartSettings,
				projectionEndSettings: input.projectionEndSettings,
				extrusionPercent: input.extrusionPercent,
			});
			return result.finalCountries;
		}
	}

	return buildCpuFinalCountries(input);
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
