import type { ComputeBackendProfile } from '../core/types';
import type { GpuBufferContract, GpuPassContract } from '../gpu/contracts';

/** Persistent WebGPU backend state. */
export interface WebGpuBackendState {
	readonly profile: ComputeBackendProfile;
	readonly warm: boolean;
	readonly passes: readonly GpuPassContract[];
	readonly buffers: readonly GpuBufferContract[];
}

