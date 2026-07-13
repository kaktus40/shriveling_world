import { createBrowserGpuBackendState } from '../gpu/backend-factory';
import { createWebGl2BufferContract } from '../gpu/webgl2-buffer';
import { createWebGl2PassContract } from '../gpu/webgl2-pass';
import type { WebGl2BackendState } from './types';

/** Builds a persistent WebGL2 backend shell. */
export function createWebGl2BackendState(): WebGl2BackendState {
	return createBrowserGpuBackendState(
		'webgl2',
		createWebGl2PassContract,
		createWebGl2BufferContract,
		['raw-cones-precompute', 'final-cones-precompute', 'final-countries'],
		['session-state', 'final-geometry'],
	);
}
