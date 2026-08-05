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

/** Shared backend state for browser GPU runtimes. */
export interface GpuBackendState {
	readonly profile: ComputeBackendProfile;
	readonly warm: boolean;
	readonly passes: readonly GpuPassContract[];
	readonly buffers: readonly GpuBufferContract[];
}

/** Minimal resource registry shared by browser GPU shells. */
export interface GpuResourceRegistry {
	readonly names: readonly string[];
}

/** Minimal buffer layout shared by browser GPU shells. */
export interface GpuBufferLayout {
	readonly name: string;
	readonly byteLength: number;
}
