import type { GpuBufferLayout, GpuResourceRegistry } from './contracts';

/** Creates a shared resource registry descriptor. */
export function createGpuResourceRegistry(names: readonly string[]): GpuResourceRegistry {
	return { names };
}

/** Creates a shared buffer layout descriptor. */
export function createGpuBufferLayout(name: string, byteLength: number): GpuBufferLayout {
	return { name, byteLength };
}
