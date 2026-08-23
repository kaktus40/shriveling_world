// Browser-only: requires Vite ?raw imports for WGSL shader sources.
// Creates a WebGpuRawConeEngine directly from the WebGPU API (no Babylon.js),
// used by browser diagnostics and benchmarks. The render app keeps using
// WebGpuConeGpuEngine via createBabylonEngine.
import rawConesShaderSource from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import tpaysShaderSource from '$lib/compute/kernels/country-ray-cast/webgpu.wgsl?raw';
import coneIntersectionsShaderSource from '$lib/compute/kernels/cone-intersections/webgpu.wgsl?raw';
import finalConesShaderSource from '$lib/compute/kernels/final-cones/webgpu.wgsl?raw';
import projectionShaderSource from '$lib/compute/kernels/shared/projection/webgpu.wgsl?raw';
import staticTownShaderSource from '$lib/compute/kernels/static-town/webgpu.wgsl?raw';
import { RawGpuDevice, WebGpuRawConeEngine } from './webgpu-raw-cone';

export interface RawWebGpuConeEngineHandle {
	readonly engine: WebGpuRawConeEngine;
	readonly adapter: GPUAdapter;
	readonly device: GPUDevice;
	dispose(): void;
}

/**
 * Creates a WebGpuRawConeEngine from navigator.gpu (no Babylon dependency).
 * Optional requiredFeatures are filtered to those supported by the adapter.
 */
export async function createRawWebGpuConeEngine(options: {
	readonly requiredFeatures?: Iterable<GPUFeatureName>;
} = {}): Promise<RawWebGpuConeEngineHandle> {
	const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
	if (!adapter) {
		throw new Error('Raw WebGPU engine creation failed: no adapter available.');
	}
	const supportedFeatures = new Set(adapter.features);
	const requestedFeatures = [...(options.requiredFeatures ?? [])].filter((feature) => supportedFeatures.has(feature));
	// Request the adapter's maximum buffer limits: the pairwise table binds a single
	// storage buffer of cityCount² × 8 bytes (200 MB at 5000 cities), far above the
	// 128 MiB default maxStorageBufferBindingSize.
	const requiredLimits: Record<string, number> = {};
	if (adapter.limits.maxStorageBufferBindingSize > 134217728) {
		requiredLimits.maxStorageBufferBindingSize = adapter.limits.maxStorageBufferBindingSize;
	}
	if (adapter.limits.maxBufferSize > 268435456) {
		requiredLimits.maxBufferSize = adapter.limits.maxBufferSize;
	}
	const device = await adapter.requestDevice({ requiredFeatures: requestedFeatures, requiredLimits });
	device.lost.then((info) => {
		console.error(`[GPU-LOSS] WebGPU device lost — reason=${info.reason} message=${info.message || '(none)'}`);
	});
	const engine = new WebGpuRawConeEngine(new RawGpuDevice(device), {
		rawCones: rawConesShaderSource,
		tpays: tpaysShaderSource,
		coneIntersections: coneIntersectionsShaderSource,
		finalCones: finalConesShaderSource,
		projection: projectionShaderSource,
		staticTown: staticTownShaderSource,
	});
	return {
		engine,
		adapter,
		device,
		dispose(): void {
			engine.dispose();
			device.destroy();
		},
	};
}
