import type { ComputeBackendProfile } from '../core/types';
import type { GpuBackendState } from '../gpu/contracts';

/** Persistent WebGPU backend state. */
export interface WebGpuBackendState extends GpuBackendState {
	readonly profile: ComputeBackendProfile;
}
