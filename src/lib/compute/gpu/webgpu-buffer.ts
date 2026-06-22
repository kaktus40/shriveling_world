import type { GpuBufferContract } from './contracts';

/** Creates a plain WebGPU buffer contract. */
export function createWebGpuBufferContract(name: string, byteLength: number): GpuBufferContract {
	return { name, byteLength };
}

