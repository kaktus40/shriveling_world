/** Generic two-slot buffer container used by the compute runtime. */
export type BufferSet<T> = {
	front: T;
	back: T;
};

/** Allocates a pair of buffers using the provided allocator. */
export function createDoubleBufferManager<T>(allocate: () => T): BufferSet<T> {
	const a = allocate();
	const b = allocate();
	return { front: a, back: b };
}

/** Swaps the visible and writable slots of one buffer set. */
export function swapBuffers<T>(set: BufferSet<T>): void {
	const tmp = set.front;
	set.front = set.back;
	set.back = tmp;
}

const __gpuDoubleBuffers: WeakMap<GPUDevice, Map<string, BufferSet<GPUBuffer>>> = new WeakMap();
const __glDoubleBuffers: WeakMap<WebGL2RenderingContext, Map<string, BufferSet<WebGLBuffer>>> = new WeakMap();

/** Returns a persistent double buffer pair for one GPU device and key. */
export function getOrCreateGpuDoubleBuffer(device: GPUDevice, key: string, size: number, usage: number): BufferSet<GPUBuffer> {
	let map = __gpuDoubleBuffers.get(device);
	if (!map) {
		map = new Map();
		__gpuDoubleBuffers.set(device, map);
	}
	let set = map.get(key);
	if (set) return set;
	const a = device.createBuffer({ size, usage });
	const b = device.createBuffer({ size, usage });
	set = { front: a, back: b };
	map.set(key, set);
	return set;
}

/** Swaps the visible and writable GPU buffers for one device/key pair. */
export function swapGpuDoubleBuffer(device: GPUDevice, key: string): void {
	const map = __gpuDoubleBuffers.get(device);
	const set = map?.get(key);
	if (set) swapBuffers(set);
}

/** Returns a persistent double buffer pair for one WebGL2 context and key. */
export function getOrCreateGlDoubleBuffer(gl: WebGL2RenderingContext, key: string, target: number, size: number, usage: number): BufferSet<WebGLBuffer> {
	let map = __glDoubleBuffers.get(gl);
	if (!map) {
		map = new Map();
		__glDoubleBuffers.set(gl, map);
	}
	let set = map.get(key);
	if (set) return set;
	const a = gl.createBuffer();
	const b = gl.createBuffer();
	set = { front: a!, back: b! };
	map.set(key, set);
	return set;
}

/** Swaps the visible and writable WebGL2 buffers for one context/key pair. */
export function swapGlDoubleBuffer(gl: WebGL2RenderingContext, key: string): void {
	const map = __glDoubleBuffers.get(gl);
	const set = map?.get(key);
	if (set) swapBuffers(set);
}
