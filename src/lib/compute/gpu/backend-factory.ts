import type { ComputeBackendProfile } from '../core/types';
import type { GpuBackendState, GpuBufferContract, GpuPassContract } from './contracts';
import { createSharedPassFactory } from './shared-pass-factory';

/** Builds a minimal browser GPU backend shell from the backend-specific factories. */
export function createBrowserGpuBackendState(
	profile: ComputeBackendProfile,
	createPass: (name: string) => GpuPassContract,
	createBuffer: (name: string, byteLength: number) => GpuBufferContract,
	passNames: readonly string[],
	bufferNames: readonly string[],
): GpuBackendState {
	const factory = createSharedPassFactory(createPass);
	return {
		profile,
		warm: true,
		passes: factory.createPasses(passNames),
		buffers: bufferNames.map((name) => createBuffer(name, 0)),
	};
}
