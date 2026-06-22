/** Shared helpers to create and initialize WebGPU buffers with less boilerplate. */
export function createWebGpuBuffer(
	device: GPUDevice,
	sizeBytes: number,
	usage: number,
): GPUBuffer {
	const buffer = device.createBuffer({
		size: Math.max(sizeBytes, 1),
		usage,
	});
	if (!buffer) {
		throw new Error('WebGPU buffer allocation failed');
	}
	return buffer;
}

/** Creates a WebGPU buffer and immediately writes the provided data into it. */
export function createAndWriteWebGpuBuffer(
	device: GPUDevice,
	sizeBytes: number,
	usage: number,
	data: ArrayBufferView,
): GPUBuffer {
	const buffer = createWebGpuBuffer(device, sizeBytes, usage);
	device.queue.writeBuffer(buffer, 0, data);
	return buffer;
}
