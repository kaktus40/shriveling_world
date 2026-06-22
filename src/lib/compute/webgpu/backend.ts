import { createSharedPassFactory } from '../gpu/shared-pass-factory';
import { createWebGpuBufferContract } from '../gpu/webgpu-buffer';
import { createWebGpuPassContract } from '../gpu/webgpu-pass';
import type { GpuBufferContract, GpuPassContract } from '../gpu/contracts';
import type { WebGpuBackendState } from './types';

/** Builds a persistent WebGPU backend shell. */
export function createWebGpuBackendState(): WebGpuBackendState {
	const factory = createSharedPassFactory(createWebGpuPassContract);
	const passes: readonly GpuPassContract[] = factory.createPasses(['raw-cones-precompute', 'final-cones-precompute']);
	const buffers: readonly GpuBufferContract[] = [
		createWebGpuBufferContract('annual-cache', 0),
		createWebGpuBufferContract('final-geometry', 0),
	];

	return {
		profile: 'webgpu',
		warm: true,
		passes,
		buffers,
	};
}

