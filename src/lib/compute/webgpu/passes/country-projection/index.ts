import countryProjectionShaderSource from '../../../kernels/country-projection/webgpu.wgsl?raw';
import projectionShaderSource from '../../../kernels/shared/projection/webgpu.wgsl?raw';
import sharedMathShaderSource from '../../../kernels/shared/math/webgpu.wgsl?raw';
import {
	createWebGpuComputePipeline,
	dispatchWebGpuComputePass,
	measureAndDispatchWebGpuComputePass,
	createAndWriteWebGpuBuffer,
	createComputeGpuBufferContract,
	createWebGpuBuffer,
	resolveWebGpuShaderModule,
} from '../../../gpu';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { ComputeResult, StageTiming } from '../../../core';
import type { WebGpuComputeContext, WebGpuComputeResources } from '../../types';
import { type GpuBufferAllocation } from '../../buffers';
import { getGpuBufferUsage } from '../../../shared/compute';

export interface WebGpuCountryProjectionPassInput {
    readonly context: WebGpuComputeContext;
    readonly result: ComputeResult;
    readonly resources: WebGpuComputeResources;
    readonly countryVertices: GpuBufferAllocation; // Buffer from Phase 2 [lon, lat, h]
    readonly options: any;
}

export interface WebGpuCountryProjectionPassResult {
    readonly timing: StageTiming;
    readonly diagnostics: DatasetDiagnostic[];
    readonly projectedVertices: GpuBufferAllocation;
}

/** Public export documented for Typedoc. */
export async function runWebGpuCountryProjectionPass(
    input: WebGpuCountryProjectionPassInput,
): Promise<WebGpuCountryProjectionPassResult> {
    const { device, queue } = input.context;
    const usage = getGpuBufferUsage();
    
    // Shader compilation
    const shaderModule = resolveWebGpuShaderModule(
        device,
        input.resources.shaderModuleCache,
        'country-projection',
        `${sharedMathShaderSource}\n${projectionShaderSource}\n${countryProjectionShaderSource}`,
    );
    const pipeline = await createWebGpuComputePipeline(device, shaderModule);
    
    const vertexCount = input.countryVertices.contract.count;
    const proj = input.options.projection;
    const settings = proj?.settings;
    
    // Output Buffer: 4 * f32 per vertex
    const projectedVertices = createWebGpuBuffer(device, vertexCount * 16, usage.STORAGE | usage.COPY_SRC);

    // Uniform buffer setup
    const uniformBuffer = createAndWriteWebGpuBuffer(
        device,
        64,
        usage.UNIFORM | usage.COPY_DST,
        new Float32Array([
            proj?.start === 'none' ? 0 : 1, proj?.end === 'none' ? 0 : 1, proj?.percent ?? 0, 0,
            settings?.referenceLongitudeRadians ?? 0,
            settings?.referenceLatitudeRadians ?? 0,
            settings?.referenceHeightMeters ?? 0,
            settings?.zCoefficient ?? 1,
            settings?.standardParallel1Radians ?? 0,
            settings?.standardParallel2Radians ?? 0,
            0, 0,
            proj?.percent ?? 1.0, settings?.zCoefficient ?? 1.0, 0, 0
        ]),
    );
    const bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
            { binding: 0, resource: { buffer: input.countryVertices.buffer } },
            { binding: 1, resource: { buffer: uniformBuffer } },
            { binding: 2, resource: { buffer: projectedVertices } },
        ],
    });

    const { timing } = await measureAndDispatchWebGpuComputePass(
		'country-projection-precompute',
		'precompute',
		'webgpu',
		() => {
            dispatchWebGpuComputePass(
                device,
                queue,
                pipeline,
                bindGroup,
                [Math.ceil(vertexCount / 64), 1, 1],
            );
        },
    );

    return {
        timing,
        diagnostics: [],
        projectedVertices: { 
            buffer: projectedVertices, 
            contract: createComputeGpuBufferContract('projectedVertices', vertexCount, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
                linearUnit: 'meters',
                coordinateOrder: 'ecef',
                notes: ['Projected country vertices ready for Babylon.js rendering'],
            }),
        }
    };
}
