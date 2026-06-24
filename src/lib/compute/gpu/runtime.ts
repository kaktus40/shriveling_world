/** WebGPU buffer usage flags mirrored locally to avoid relying on DOM globals in TypeScript. */
export const WEBGPU_BUFFER_USAGE = {
	MAP_READ: 0x0001,
	MAP_WRITE: 0x0002,
	COPY_SRC: 0x0004,
	COPY_DST: 0x0008,
	INDEX: 0x0010,
	VERTEX: 0x0020,
	UNIFORM: 0x0040,
	STORAGE: 0x0080,
	INDIRECT: 0x0100,
	QUERY_RESOLVE: 0x0200,
} as const;

/** WebGPU map mode flag mirrored locally for the same reason. */
export const WEBGPU_MAP_MODE_READ = 0x0001;

/** Creates one WebGPU shader module from raw WGSL source. */
export function createWebGpuShaderModule(device: GPUDevice, source: string): GPUShaderModule {
	return device.createShaderModule({
		code: source,
	});
}

/** Creates one WebGPU compute pipeline from a shader module. */
export function createWebGpuComputePipeline(
	device: GPUDevice,
	module: GPUShaderModule,
	entryPoint = 'main',
): GPUComputePipeline {
	return device.createComputePipeline({
		layout: 'auto',
		compute: {
			module,
			entryPoint,
		},
	});
}

/** Creates a WebGPU bind group from a list of buffer bindings. */
export function createWebGpuBindGroup(
	device: GPUDevice,
	pipeline: GPUComputePipeline,
	bindings: readonly { readonly binding: number; readonly buffer: GPUBuffer }[],
): GPUBindGroup {
	const layout = pipeline.getBindGroupLayout(0);
	return device.createBindGroup({
		layout,
		entries: bindings.map((binding) => ({
			binding: binding.binding,
			resource: {
				buffer: binding.buffer,
			},
		})),
	});
}

/** Dispatches one WebGPU compute pass and waits for submission completion. */
export async function dispatchWebGpuComputePass(
	device: GPUDevice,
	queue: GPUQueue,
	pipeline: GPUComputePipeline,
	bindGroup: GPUBindGroup,
	dispatch: readonly [number, number, number],
): Promise<void> {
	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass();
	pass.setPipeline(pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatch[0], dispatch[1], dispatch[2]);
	pass.end();
	queue.submit([encoder.finish()]);
	await queue.onSubmittedWorkDone();
}

/** Creates a GPU buffer with the requested usage. */
export function createWebGpuBuffer(
	device: GPUDevice,
	byteLength: number,
	usage: GPUBufferUsageFlags,
): GPUBuffer {
	return device.createBuffer({
		size: Math.max(byteLength, 4),
		usage,
	});
}

/** Writes the provided data into a GPU buffer. */
export function createAndWriteWebGpuBuffer(
	device: GPUDevice,
	usage: GPUBufferUsageFlags,
	data: ArrayBufferView,
): GPUBuffer {
	const buffer = createWebGpuBuffer(
		device,
		data.byteLength,
		usage | WEBGPU_BUFFER_USAGE.COPY_DST,
	);
	device.queue.writeBuffer(buffer, 0, data.buffer, data.byteOffset, data.byteLength);
	return buffer;
}

/** Reads back a GPU buffer as a Float32Array. */
export async function readBackFloat32Buffer(
	device: GPUDevice,
	buffer: GPUBuffer,
	elementCount: number,
): Promise<Float32Array> {
	const staging = device.createBuffer({
		size: Math.max(elementCount * Float32Array.BYTES_PER_ELEMENT, Float32Array.BYTES_PER_ELEMENT),
		usage: WEBGPU_BUFFER_USAGE.COPY_DST | WEBGPU_BUFFER_USAGE.MAP_READ,
	});
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(
		buffer,
		0,
		staging,
		0,
		elementCount * Float32Array.BYTES_PER_ELEMENT,
	);
	device.queue.submit([encoder.finish()]);
	await staging.mapAsync(WEBGPU_MAP_MODE_READ);
	const array = staging.getMappedRange();
	const result = new Float32Array(array.slice(0));
	staging.unmap();
	staging.destroy();
	return result;
}
