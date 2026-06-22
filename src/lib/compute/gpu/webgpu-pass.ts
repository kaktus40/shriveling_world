import type { GpuPassContract } from './contracts';
import type { ComputeBackendProfile } from '../core/types';

/** Creates a minimal WebGPU pass descriptor. */
export function createWebGpuPassContract(name: string): GpuPassContract {
	return {
		name,
		profile: 'webgpu' satisfies ComputeBackendProfile,
	};
}

