/** Reports whether the WebGPU path is available in the current environment. */
export function canUseWebGpuBackend(): boolean {
	return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

