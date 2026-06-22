/**
 * Small WebGPU helper layer used to reduce boilerplate without hiding backend
 * semantics.
 */
import type { ComputeProfile, ComputeStage, ComputeStageScope, StageTiming } from '../core';
import { measureAsyncStage } from '../core/timing';

/** Resolves a cached shader module or creates a new one from source. */
export function resolveWebGpuShaderModule(
	device: GPUDevice,
	shaderModuleCache: Map<string, GPUShaderModule> | undefined,
	name: string,
	source: string,
): GPUShaderModule {
	return shaderModuleCache?.get(name) ?? device.createShaderModule({ code: source });
}

/** Creates a set of named WebGPU shader modules from source strings. */
export function createWebGpuShaderModuleBundle(
	device: GPUDevice,
	entries: readonly { readonly name: string; readonly source: string }[],
): Map<string, GPUShaderModule> {
	return new Map(
		entries.map((entry) => [
			entry.name,
			device.createShaderModule({ code: entry.source }),
		]),
	);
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

/** Creates the canonical group-0 bind group used by the migration compute passes. */
export function createWebGpuBindGroup(
	device: GPUDevice,
	pipeline: GPUComputePipeline,
	entries: GPUBindGroupEntry[],
): GPUBindGroup {
	return device.createBindGroup({
		layout: pipeline.getBindGroupLayout(0),
		entries,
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

/**
 * Measures and dispatches one WebGPU compute pass using the canonical backend boilerplate.
 */
export async function measureAndDispatchWebGpuComputePass<T>(
	stage: ComputeStage,
	scope: ComputeStageScope,
	profile: ComputeProfile,
	dispatch: () => void | Promise<T>,
): Promise<{ timing: StageTiming; value: T }> {
	return measureAsyncStage(stage, scope, profile, async () => (await dispatch()) as T);
}
