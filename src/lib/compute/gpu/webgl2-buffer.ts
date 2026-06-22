import type { GpuBufferContract } from './contracts';

/** Creates a plain WebGL2 buffer contract. */
export function createWebGl2BufferContract(name: string, byteLength: number): GpuBufferContract {
	return { name, byteLength };
}

