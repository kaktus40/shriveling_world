import type { ComputeBackendProfile } from './types';

/** Browser capabilities used to select an active backend. */
export interface ComputeCapabilities {
	readonly webgpu?: boolean;
	readonly webgl2?: boolean;
}

/** Selects the preferred backend in order of compute power. */
export function selectComputeProfile(capabilities: ComputeCapabilities): ComputeBackendProfile {
	if (capabilities.webgpu) {
		return 'webgpu';
	}
	if (capabilities.webgl2) {
		return 'webgl2';
	}
	throw new Error('No GPU compute backend is available');
}
