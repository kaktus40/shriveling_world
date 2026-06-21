import finalConesShaderSource from '../../../kernels/final-cones/webgpu.wgsl?raw';
import {
	createWebGpuComputePipeline,
	dispatchWebGpuComputePass,
	measureAndDispatchWebGpuComputePass,
	resolveWebGpuShaderModule,
} from '../../../gpu';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { ComputeResult, StageTiming } from '../../../core';
import { createZeroStageTiming } from '../../../core/timing';
import type { WebGpuComputeContext, WebGpuComputeResources } from '../../types';
import { type GpuBufferAllocation } from '../../buffers';
import { getGpuBufferUsage } from '../../../shared/compute';
import { encodeFinalConeRestrictionMode } from '../../../shared/final-cone-restriction';
import { createComputeGpuBufferContract } from '../../../gpu';

export interface WebGpuFinalConesPassInput {
    readonly context: WebGpuComputeContext;
    readonly result: ComputeResult;
    readonly resources: WebGpuComputeResources;
    readonly rawConeRim: GpuBufferAllocation;
    readonly ciseledConeRim: GpuBufferAllocation;
    readonly townBoundaryAngular: GpuBufferAllocation;
    readonly townBoundaryEcef: GpuBufferAllocation;
    readonly options: any; // ComputeOptions
}

export interface WebGpuFinalConesPassResult {
    readonly timing: StageTiming;
    readonly diagnostics: DatasetDiagnostic[];
    readonly finalConeGeometryEcef: GpuBufferAllocation;
}

/** Public export documented for Typedoc. */
export async function runWebGpuFinalConesPass(
    input: WebGpuFinalConesPassInput,
): Promise<WebGpuFinalConesPassResult> {
    const { device, queue } = input.context;
    const usage = getGpuBufferUsage();
    
    // Shader compilation
    const shaderModule = resolveWebGpuShaderModule(
        device,
        input.resources.shaderModuleCache,
        'final-cones',
        finalConesShaderSource,
    );
    const pipeline = await createWebGpuComputePipeline(device, shaderModule);

    const cityCount = input.result.preparedDataset.cityCount;
    const azimuthSampleCount = input.result.rawCones?.azimuthSampleCount ?? 360;
    const finalConeRestrictionMode = encodeFinalConeRestrictionMode(input.options.finalConeRestrictionMode ?? 'country-and-cones');

    if (cityCount <= 0 || azimuthSampleCount <= 0) {
        const emptyFinalConeGeometryEcef = device.createBuffer({
            size: Float32Array.BYTES_PER_ELEMENT,
            usage: usage.STORAGE | usage.COPY_SRC,
        });
        return {
            timing: createZeroStageTiming('final-cones-precompute', 'precompute', 'webgpu'),
            diagnostics: [],
            finalConeGeometryEcef: {
                buffer: emptyFinalConeGeometryEcef,
                contract: createComputeGpuBufferContract('finalConeGeometryEcef', 0, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
                    notes: ['Empty final cone geometry emitted when the dataset has no cities or azimuths'],
                }),
            },
        };
    }
    
    // Output Buffer
    const finalConeGeometryEcef = device.createBuffer({
        size: cityCount * azimuthSampleCount * 32, // vec4<f32>
        usage: usage.STORAGE | usage.COPY_SRC,
    });

    // Uniform buffer setup - FinalConeUniforms: 4 * vec4<f32> = 64 bytes
    const uniformBuffer = device.createBuffer({
        size: 64, 
        usage: usage.UNIFORM | usage.COPY_DST,
    });
    const restrictionModeBuffer = device.createBuffer({
        size: 16,
        usage: usage.UNIFORM | usage.COPY_DST,
    });
    
    // Inject projection parameters
    const proj = input.options.projection;
    const settings = proj?.settings;
    const uniformData = new Float32Array([
        // values: vec4<f32>(earthRadius, cityCount, azimuthSampleCount, globeRadius)
        6371e3, cityCount, azimuthSampleCount, 12,
        // projection: vec4<f32>(startModeIndex, endModeIndex, percent, 0)
        proj?.start === 'none' ? 0 : 1, proj?.end === 'none' ? 0 : 1, proj?.percent ?? 0, 0,
        // projection_settings_a: vec4<f32>(refLon, refLat, refHeight, zCoeff)
        settings?.referenceLongitudeRadians ?? 0,
        settings?.referenceLatitudeRadians ?? 0,
        settings?.referenceHeightMeters ?? 0,
        settings?.zCoefficient ?? 1,
        // projection_settings_b: vec4<f32>(standardParallel1, standardParallel2, 0, 0)
        settings?.standardParallel1Radians ?? 0,
        settings?.standardParallel2Radians ?? 0,
        0, 0
    ]);
    queue.writeBuffer(uniformBuffer, 0, uniformData);
    queue.writeBuffer(restrictionModeBuffer, 0, new Float32Array([finalConeRestrictionMode, 0, 0, 0]));

    const bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
            { binding: 0, resource: { buffer: input.ciseledConeRim.buffer } },
            { binding: 1, resource: { buffer: input.townBoundaryAngular.buffer } },
            { binding: 2, resource: { buffer: input.townBoundaryEcef.buffer } },
            { binding: 3, resource: { buffer: input.rawConeRim.buffer } },
            { binding: 4, resource: { buffer: restrictionModeBuffer } },
            { binding: 5, resource: { buffer: uniformBuffer } },
            { binding: 6, resource: { buffer: finalConeGeometryEcef } },
        ],
    });

	const { timing } = await measureAndDispatchWebGpuComputePass(
		'final-cones-precompute',
		'precompute',
		'webgpu',
		() => {
			dispatchWebGpuComputePass(
				device,
				queue,
				pipeline,
				bindGroup,
				[azimuthSampleCount, cityCount, 1],
			);
		},
	);

    return {
        timing,
        diagnostics: [],
        finalConeGeometryEcef: { 
            buffer: finalConeGeometryEcef, 
            contract: createComputeGpuBufferContract('finalConeGeometryEcef', cityCount * azimuthSampleCount, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
                linearUnit: 'meters',
                coordinateOrder: 'ecef',
                notes: ['Final cone geometry in display projection space, ready to display'],
            }) 
        }
    };
}
