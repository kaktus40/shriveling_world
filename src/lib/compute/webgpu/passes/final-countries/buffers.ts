import type {
	FinalCountriesDispatchInput,
	FinalCountriesDispatchResources,
	GpuBufferAllocation,
	GpuBufferUsageFlags,
} from '../../buffers';
import { createAndWriteWebGpuBuffer, createComputeGpuBufferContract, createWebGpuBuffer } from '../../../gpu';
import { flattenCountryVertices } from '../../../shared/final-country-geometry';
import { packProjectionUniformBlock } from '../../../shared/projection-uniforms';

/** Creates the GPU allocations required by the final-country WGSL pass. */
export function createFinalCountriesDispatchResources(
	device: GPUDevice,
	usage: GpuBufferUsageFlags,
	input: FinalCountriesDispatchInput,
): FinalCountriesDispatchResources {
	const countryGeometries = input.countryGeometries;

	const inputVertices = flattenCountryVertices(countryGeometries);
	const inputVerticesBuffer = createAndWriteWebGpuBuffer(device, Math.max(inputVertices.byteLength, Float32Array.BYTES_PER_ELEMENT), usage.STORAGE | usage.COPY_DST, inputVertices);
	const uniformBuffer = createAndWriteWebGpuBuffer(
		device,
		64,
		usage.UNIFORM | usage.COPY_DST,
		packProjectionUniformBlock(
			[inputVertices.length / 3, input.projectionEarthRadiusMeters, countryGeometries.length, input.projectionGlobeRadius],
			{
				projectionInit: input.projectionInit,
				projectionEnd: input.projectionEnd,
				projectionPercent: input.projectionPercent,
				globeRadius: input.projectionGlobeRadius,
			},
			{
				projectionReferenceLongitudeRadians: input.projectionReferenceLongitudeRadians,
				projectionReferenceLatitudeRadians: input.projectionReferenceLatitudeRadians,
				projectionReferenceHeightMeters: input.projectionReferenceHeightMeters,
				projectionStandardParallel1Radians: input.projectionStandardParallel1Radians,
				projectionStandardParallel2Radians: input.projectionStandardParallel2Radians,
				projectionZCoefficient: input.projectionZCoefficient,
			},
		),
	);
	const outputVerticesBuffer = createWebGpuBuffer(device, Math.max(inputVertices.byteLength, Float32Array.BYTES_PER_ELEMENT), usage.STORAGE | usage.COPY_SRC);

	return {
		inputVertices: bufferAllocation(
			inputVerticesBuffer,
			createComputeGpuBufferContract('finalCountryInputVertices', inputVertices.length, 'float32', Float32Array.BYTES_PER_ELEMENT, {
				notes: ['Flattened geographic vertex scalars for the final-country GPU projection pass'],
			}),
		),
		uniform: bufferAllocation(
			uniformBuffer,
			createComputeGpuBufferContract('finalCountriesUniforms', 1, 'float32', 64, {
				notes: ['[vertexCount, earthRadiusMeters, countryCount, globeRadius] for final country geometry emission'],
			}),
		),
		outputVertices: bufferAllocation(
			outputVerticesBuffer,
			createComputeGpuBufferContract('finalCountryOutputVertices', inputVertices.length, 'float32', Float32Array.BYTES_PER_ELEMENT, {
				notes: ['GPU output vertices projected into display space'],
			}),
		),
	};
}

function bufferAllocation(
	buffer: GPUBuffer,
	contract: GpuBufferAllocation['contract'],
): GpuBufferAllocation {
	return {
		buffer,
		contract,
	};
}
