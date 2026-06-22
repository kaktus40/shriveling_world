import type { GpuPassContract } from './contracts';
import type { ComputeBackendProfile } from '../core/types';

/** Creates a minimal WebGL2 pass descriptor. */
export function createWebGl2PassContract(name: string): GpuPassContract {
	return {
		name,
		profile: 'webgl2' satisfies ComputeBackendProfile,
	};
}

