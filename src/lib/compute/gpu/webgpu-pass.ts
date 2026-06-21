/**
 * Small WebGPU helper layer used to reduce boilerplate without hiding backend
 * semantics.
 */

/** Resolves a cached shader module or creates a new one from source. */
export function resolveWebGpuShaderModule(
	device: GPUDevice,
	shaderModuleCache: Map<string, GPUShaderModule> | undefined,
	name: string,
	source: string,
): GPUShaderModule {
	return shaderModuleCache?.get(name) ?? device.createShaderModule({ code: source });
}

/** Creates a compute pipeline from a resolved shader module. */
export async function createWebGpuComputePipeline(
	device: GPUDevice,
	module: GPUShaderModule,
	entryPoint = 'main',
): Promise<GPUComputePipeline> {
	return device.createComputePipelineAsync({
		layout: 'auto',
		compute: {
			module,
			entryPoint,
		},
	});
}

/** Dispatches one compute pass and submits the command buffer. */
export function dispatchWebGpuComputePass(
	device: GPUDevice,
	queue: GPUQueue,
	pipeline: GPUComputePipeline,
	bindGroup: GPUBindGroup,
	dispatchSize: readonly [number, number, number],
): void {
	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass();
	pass.setPipeline(pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchSize[0], dispatchSize[1], dispatchSize[2]);
	pass.end();
	queue.submit([encoder.finish()]);
}
