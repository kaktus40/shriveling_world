import {
	getOrCreateGpuDoubleBuffer,
} from '../../../runtime/double-buffer';
import type {
	FinalConesDispatchInput,
	FinalConesDispatchResources,
	GpuBufferAllocation,
	GpuBufferUsageFlags,
} from '../../buffers';
import { createAndWriteWebGpuBuffer, createComputeGpuBufferContract } from '../../../gpu';
import {
	packProjectionDualSettingsUniformBlock,
	toProjectionSettingsUniformInput,
} from '../../../shared/projection-uniforms';

/** Creates the GPU allocations required by the final-cones WGSL pass. */
export function createFinalConesDispatchResources(
	device: GPUDevice,
	usage: GpuBufferUsageFlags,
	input: FinalConesDispatchInput,
): FinalConesDispatchResources {
	const rayCount = input.cityCount * input.azimuthSampleCount;
	const outputSize = Math.max(rayCount, 1) * 4 * Float32Array.BYTES_PER_ELEMENT;
	const finalSet = getOrCreateGpuDoubleBuffer(
		device,
		'final-cones:finalConeGeometryEcef',
		outputSize,
		usage.STORAGE | usage.COPY_SRC,
	);
	const rawConeRimEcef = input.rawConeRimEcef;

	const uniformBuffer = createAndWriteWebGpuBuffer(
		device,
		96,
		usage.UNIFORM | usage.COPY_DST,
		packProjectionDualSettingsUniformBlock(
			[input.earthRadiusMeters, input.cityCount, input.azimuthSampleCount, input.globeRadius],
			{
				projectionInit: input.projectionInit,
				projectionEnd: input.projectionEnd,
				projectionPercent: input.projectionPercent,
				globeRadius: input.globeRadius,
			},
			{
				start: toProjectionSettingsUniformInput(input.projectionStartSettings),
				end: toProjectionSettingsUniformInput(input.projectionEndSettings),
			},
		),
	);
	const restrictionModeBuffer = createAndWriteWebGpuBuffer(
		device,
		16,
		usage.UNIFORM | usage.COPY_DST,
		new Float32Array([input.finalConeRestrictionMode, 0, 0, 0]),
	);

	return {
		rawConeRimEcef,
		ciseledConeRimEcef: input.ciseledConeRimEcef,
		townBoundaryAngular: input.townBoundaryAngular,
		townBoundaryEcef: input.townBoundaryEcef,
		uniform: {
			buffer: uniformBuffer,
			contract: createComputeGpuBufferContract('finalConeUniforms', 1, 'float32', 96, {
				linearUnit: 'meters',
				notes: ['[earthRadiusMeters, cityCount, azimuthSampleCount, globeRadius, projection, startSettings, endSettings] for final cone geometry emission'],
			}),
		},
		restrictionMode: {
			buffer: restrictionModeBuffer,
			contract: createComputeGpuBufferContract('finalConeRestrictionMode', 1, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
				notes: ['Canonical final cone restriction mode encoded as a scalar uniform'],
			}),
		},
		finalConeGeometryEcef: {
			buffer: finalSet.back,
			contract: createComputeGpuBufferContract('finalConeGeometryEcef', rayCount, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
				linearUnit: 'meters',
				coordinateOrder: 'ecef',
				notes: ['Final cone geometry in display projection space, ready to display'],
			}),
		},
	};
}
