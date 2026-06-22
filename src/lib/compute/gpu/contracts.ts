import type { ComputeBackendProfile } from '../core/types';

/** Shared buffer contract for browser GPU backends. */
export interface GpuBufferContract {
	readonly name: string;
	readonly byteLength: number;
}

/** Shared pass contract for WebGL2 and WebGPU. */
export interface GpuPassContract {
	readonly name: string;
	readonly profile: ComputeBackendProfile;
}

/** Shared runtime contract used by the factory helpers. */
export interface GpuPassRuntime {
	readonly profile: ComputeBackendProfile;
	readonly buffers: readonly GpuBufferContract[];
}

