import type { CountryRenderPreGeometry } from '$lib/domain/geography';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import {
	finalizeCountryGeometry,
	type FinalCountryGeometryInput,
} from '$lib/compute/shared/final-country-geometry';
import type { CountryComputeKernel, FinalCountriesDispatchInput, FinalCountriesDispatchResult } from '$lib/compute/backends/compute-backend';

export type FinalCountryRuntimeProfile = 'webgl2' | 'webgpu';

export interface FinalCountryLayerInput {
	readonly countryGeometries: readonly CountryRenderPreGeometry[];
	readonly profile: FinalCountryRuntimeProfile;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly extrusionPercent: number;
	readonly kernel?: CountryComputeKernel | null;
}

interface FinalCountryRuntimeState {
	readonly kernel: CountryComputeKernel;
	readonly context: import('$lib/compute/backends/compute-backend').PreparedCountryContext;
	readonly profile: FinalCountryRuntimeProfile;
	readonly signature: string;
}

let activeRuntime: FinalCountryRuntimeState | null = null;

function geometrySignature(input: FinalCountryLayerInput): string {
	const totalVertices = input.countryGeometries.reduce((sum, g) => sum + g.vertices.length, 0);
	return `${input.countryGeometries.length}|${totalVertices}`;
}

export function disposeCountryFinalizationRuntime(): void {
	if (!activeRuntime) {
		return;
	}
	activeRuntime.kernel.dispose(activeRuntime.context);
	activeRuntime = null;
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
	if (activeRuntime && activeRuntime.kernel === kernel && activeRuntime.profile === input.profile && activeRuntime.signature === signature) {
		return activeRuntime.context;
	}
	disposeCountryFinalizationRuntime();
	const context = kernel.prepare(input.countryGeometries);
	if (!context) {
		return null;
	}
	activeRuntime = {
		kernel,
		context,
		profile: input.profile,
		signature,
	};
	return context;
}

function buildDispatchInput(input: FinalCountryLayerInput): FinalCountriesDispatchInput {
	return {
		countryGeometries: input.countryGeometries,
		projectionStart: input.projectionStart,
		projectionEnd: input.projectionEnd,
		projectionPercent: input.projectionPercent,
		projectionStartSettings: input.projectionStartSettings,
		projectionEndSettings: input.projectionEndSettings,
		extrusionPercent: input.extrusionPercent,
	};
}

// ── Public API ────────────────────────────────────────────────────────────

export async function projectFinalCountries(input: FinalCountryLayerInput): Promise<FinalCountriesDispatchResult | null> {
	const kernel = resolveKernel(input);

	if (!kernel) {
		return null;
	}

	try {
		const context = ensureContext(input, kernel);
		if (!context) {
			return null;
		}
		return await kernel.dispatch(context, buildDispatchInput(input));
	} catch (error) {
		const totalVertices = input.countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
		const positions = new Float32Array(totalVertices);
		let offset = 0;
		for (const source of input.countryGeometries) {
			const geometry = projectFinalCountryGeometry({
				source,
				projectionStart: input.projectionStart,
				projectionEnd: input.projectionEnd,
				projectionPercent: input.projectionPercent,
				projectionStartSettings: input.projectionStartSettings,
				projectionEndSettings: input.projectionEndSettings,
				extrusionPercent: input.extrusionPercent,
			});
			positions.set(geometry.positions, offset);
			offset += geometry.positions.length;
		}
		return { kind: 'float32', data: positions };
	}
}

export function projectFinalCountryGeometry(input: FinalCountryGeometryInput) {
	return finalizeCountryGeometry(input);
}
