import finalConesShaderSource from '../../../kernels/final-cones/webgpu.wgsl?raw';
import {
	createWebGpuComputePipeline,
	dispatchWebGpuComputePass,
	createWebGpuBindGroup,
	measureAndDispatchWebGpuComputePass,
	createAndWriteWebGpuBuffer,
	createComputeGpuBufferContract,
	createWebGpuBuffer,
	resolveWebGpuShaderModule,
} from '../../../gpu';
import type { DatasetDiagnostic } from '../../../../domain/data';
import type { ComputeResult, StageTiming } from '../../../core';
import { createZeroStageTiming } from '../../../core/timing';
import type { WebGpuComputeContext, WebGpuComputeResources } from '../../types';
import { type GpuBufferAllocation } from '../../buffers';
import { getGpuBufferUsage } from '../../../shared/compute';
import { encodeFinalConeRestrictionMode } from '../../../shared/final-cone-restriction';
import { DEFAULT_PROJECTION_SETTINGS, projectionModeToIndex } from '$lib/shared/math';
import {
	packProjectionDualSettingsUniformBlock,
	toProjectionSettingsUniformInput,
} from '../../../shared/projection-uniforms';

export interface WebGpuFinalConesPassInput {
    readonly context: WebGpuComputeContext;
    readonly result: ComputeResult;
    readonly resources: WebGpuComputeResources;
    readonly rawConeRim: GpuBufferAllocation;
    readonly ciseledConeRim: GpuBufferAllocation;
    readonly townBoundaryAngular: GpuBufferAllocation;
    readonly townBoundaryEcef: GpuBufferAllocation;
    readonly options: any; // ComputeOptions
    readonly onProgress?: (detail: string) => void;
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
    const emitProgress = (detail: string): void => {
        input.onProgress?.(detail);
    };
    const { device, queue } = input.context;
    const usage = getGpuBufferUsage();
    
    // Shader compilation
    emitProgress('Preparing WebGPU final cones pipeline.');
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
    const proj = input.options.projection;
    const startSettings = proj?.startSettings ?? proj?.settings;
    const endSettings = proj?.endSettings ?? proj?.settings ?? startSettings;
    const globeRadius = startSettings?.globeRadius ?? endSettings?.globeRadius ?? DEFAULT_PROJECTION_SETTINGS.globeRadius;

    if (cityCount <= 0 || azimuthSampleCount <= 0) {
        return {
            timing: createZeroStageTiming('final-cones-precompute', 'precompute', 'webgpu'),
            diagnostics: [],
            finalConeGeometryEcef: {
                buffer: createWebGpuBuffer(device, Float32Array.BYTES_PER_ELEMENT, usage.STORAGE | usage.COPY_SRC),
                contract: createComputeGpuBufferContract('finalConeGeometryEcef', 0, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
                    notes: ['Empty final cone geometry emitted when the dataset has no cities or azimuths'],
                }),
            },
        };
    }
    
    // Output Buffer
    const finalConeGeometryEcef = createWebGpuBuffer(device, cityCount * azimuthSampleCount * 32, usage.STORAGE | usage.COPY_SRC);

    // Uniform buffer setup - FinalConeUniforms: 6 * vec4<f32> = 96 bytes
    const uniformBuffer = createAndWriteWebGpuBuffer(
        device,
        96,
        usage.UNIFORM | usage.COPY_DST,
        packProjectionDualSettingsUniformBlock(
            [6371e3, cityCount, azimuthSampleCount, globeRadius],
            {
                projectionInit: projectionModeToIndex(proj?.start ?? 'none'),
                projectionEnd: projectionModeToIndex(proj?.end ?? 'none'),
                projectionPercent: proj?.percent ?? 0,
                globeRadius,
            },
            {
                start: toProjectionSettingsUniformInput(startSettings ?? DEFAULT_PROJECTION_SETTINGS),
                end: toProjectionSettingsUniformInput(endSettings ?? DEFAULT_PROJECTION_SETTINGS),
            },
        ),
    );
    const restrictionModeBuffer = createAndWriteWebGpuBuffer(
        device,
        16,
        usage.UNIFORM | usage.COPY_DST,
        new Float32Array([finalConeRestrictionMode, 0, 0, 0]),
    );
    const bindGroup = createWebGpuBindGroup(device, pipeline, [
        { binding: 0, resource: { buffer: input.ciseledConeRim.buffer } },
        { binding: 1, resource: { buffer: input.townBoundaryAngular.buffer } },
        { binding: 2, resource: { buffer: input.townBoundaryEcef.buffer } },
        { binding: 3, resource: { buffer: input.rawConeRim.buffer } },
        { binding: 4, resource: { buffer: restrictionModeBuffer } },
        { binding: 5, resource: { buffer: uniformBuffer } },
        { binding: 6, resource: { buffer: finalConeGeometryEcef } },
    ]);

	emitProgress('Dispatching WebGPU final cones compute pass.');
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

    emitProgress('WebGPU final cones pass completed.');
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
