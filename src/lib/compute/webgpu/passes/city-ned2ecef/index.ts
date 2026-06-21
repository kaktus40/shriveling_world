import cityNed2EcefShaderSource from '../../../kernels/city-ned2ecef/webgpu.wgsl?raw';
import {
	createWebGpuComputePipeline,
	dispatchWebGpuComputePass,
	measureAndDispatchWebGpuComputePass,
	resolveWebGpuShaderModule,
} from '../../../gpu';
import { EARTH_RADIUS_METERS } from '../../../../shared';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { ComputeResult, StageTiming } from '../../../core';
import { createZeroStageTiming } from '../../../core/timing';
import {
	compareFloat32Buffers,
	readBackFloat32Buffer,
} from '../../validation';
import type { WebGpuComputeContext, WebGpuComputeResources } from '../../types';
import {
	type GpuBufferAllocation,
} from '../../buffers';
import { createCityNed2EcefDispatchResources } from './buffers';
import { createComputeGpuBufferContract } from '../../../gpu';

export interface GpuBufferUsage {
	readonly STORAGE: number;
	readonly COPY_DST: number;
	readonly COPY_SRC: number;
	readonly UNIFORM: number;
	readonly MAP_READ: number;
}

export interface WebGpuCityMatrixPassInput {
	readonly context: WebGpuComputeContext;
	readonly result: ComputeResult;
	readonly resources: WebGpuComputeResources;
	readonly usage: GpuBufferUsage;
}

export interface WebGpuCityMatrixPassResult {
	readonly timing: StageTiming;
	readonly diagnostics: DatasetDiagnostic[];
	readonly cityMatricesBuffer?: GpuBufferAllocation;
}

/** Public export documented for Typedoc. */
export async function runWebGpuCityMatrixPass(
	input: WebGpuCityMatrixPassInput,
): Promise<WebGpuCityMatrixPassResult> {
	const prepared = input.result.preparedDataset;
	const cityCount = prepared.cityCount;
	if (input.resources.staticInvariants?.has("city-ned2ecef:matrices")) {
		return {
			timing: createZeroStageTiming("static-town-precompute", "precompute", "webgpu"),
			diagnostics: [],
			cityMatricesBuffer: {
				buffer: input.resources.staticInvariants.get("city-ned2ecef:matrices")!,
				contract: createComputeGpuBufferContract('cityNed2EcefMatrices', cityCount, 'float32', 16 * Float32Array.BYTES_PER_ELEMENT, {
					linearUnit: 'meters',
					coordinateOrder: 'ecef',
				}),
			},
		};
	}
	if (cityCount <= 0) {
		return {
			timing: createZeroStageTiming('static-town-precompute', 'precompute', 'webgpu'),
			diagnostics: [],
		};
	}

	const lonLat = new Float32Array(prepared.cityLonLatRadians);
	const buffers = createCityNed2EcefDispatchResources(
		input.context.device,
		input.usage,
		{
			cityLonLatRadians: lonLat,
			cityCount,
			earthRadiusMeters: EARTH_RADIUS_METERS,
		},
	);
	const shaderModule = resolveWebGpuShaderModule(
		input.context.device,
		input.resources.shaderModuleCache,
		'city-ned2ecef',
		cityNed2EcefShaderSource,
	);
	const pipeline = await createWebGpuComputePipeline(input.context.device, shaderModule);
	const bindGroup = input.context.device.createBindGroup({
		layout: pipeline.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: buffers.input.buffer } },
			{ binding: 1, resource: { buffer: buffers.output.buffer } },
			{ binding: 2, resource: { buffer: buffers.uniform.buffer } },
		],
	});

	const { timing } = await measureAndDispatchWebGpuComputePass(
		'static-town-precompute',
		'precompute',
		'webgpu',
		() => {
			dispatchWebGpuComputePass(
				input.context.device,
				input.context.queue,
				pipeline,
				bindGroup,
				[cityCount, 1, 1],
			);
		},
	);

	const diagnostics: DatasetDiagnostic[] = [];
	const cityMatricesReadback = await readBackFloat32Buffer(input.context.device, buffers.output.buffer, cityCount * 16);
	if (cityMatricesReadback) {
		diagnostics.push(
			...compareFloat32Buffers(
				'webgpu-city-matrices',
				input.result.staticTown?.cityNed2EcefMatrices ?? new Float32Array(cityCount * 16),
				cityMatricesReadback,
			),
		);
	}

	if (input.resources.staticInvariants) {
		input.resources.staticInvariants.set("city-ned2ecef:matrices", buffers.output.buffer);
	}
	return { timing, diagnostics, cityMatricesBuffer: buffers.output };
}
