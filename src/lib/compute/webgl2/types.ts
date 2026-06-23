import type { ComputeBackendProfile } from '../core/types';
import type { GpuBackendState } from '../gpu/contracts';

/** Persistent WebGL2 backend state. */
export interface WebGl2BackendState extends GpuBackendState {
	readonly profile: ComputeBackendProfile;
}
