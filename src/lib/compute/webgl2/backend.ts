import { createSharedPassFactory } from '../gpu/shared-pass-factory';
import { createWebGl2BufferContract } from '../gpu/webgl2-buffer';
import { createWebGl2PassContract } from '../gpu/webgl2-pass';
import type { GpuBufferContract, GpuPassContract } from '../gpu/contracts';
import type { WebGl2BackendState } from './types';

/** Builds a persistent WebGL2 backend shell. */
export function createWebGl2BackendState(): WebGl2BackendState {
	const factory = createSharedPassFactory(createWebGl2PassContract);
	const passes: readonly GpuPassContract[] = factory.createPasses(['raw-cones-precompute', 'final-cones-precompute']);
	const buffers: readonly GpuBufferContract[] = [
		createWebGl2BufferContract('annual-cache', 0),
		createWebGl2BufferContract('final-geometry', 0),
	];

	return {
		profile: 'webgl2',
		warm: true,
		passes,
		buffers,
	};
}

