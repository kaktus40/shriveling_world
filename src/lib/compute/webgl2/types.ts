import type { ComputeBackendProfile } from '../core/types';
import type { GpuBufferContract, GpuPassContract } from '../gpu/contracts';

/** Persistent WebGL2 backend state. */
export interface WebGl2BackendState {
	readonly profile: ComputeBackendProfile;
	readonly warm: boolean;
	readonly passes: readonly GpuPassContract[];
	readonly buffers: readonly GpuBufferContract[];
}

