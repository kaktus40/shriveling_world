import { createBrowserGpuBackendState } from '../gpu/backend-factory';
import { createWebGpuBufferContract } from '../gpu/webgpu-buffer';
import { createWebGpuPassContract } from '../gpu/webgpu-pass';
import type { WebGpuBackendState } from './types';

/** Builds a persistent WebGPU backend shell. */
export function createWebGpuBackendState(): WebGpuBackendState {
	return createBrowserGpuBackendState(
		'webgpu',
		createWebGpuPassContract,
		createWebGpuBufferContract,
		['raw-cones-precompute', 'final-cones-precompute', 'final-countries'],
		['session-state', 'final-geometry'],
	);
}
