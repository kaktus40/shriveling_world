import type {
	FinalCountriesDispatchInput,
	FinalCountriesDispatchResources,
	GpuBufferAllocation,
	GpuBufferUsageFlags,
} from '../../buffers';
import { createComputeGpuBufferContract } from '../../../gpu';
import { flattenCountryVertices } from '../../../shared/final-country-geometry';

/** Creates the GPU allocations required by the final-country WGSL pass. */
export function createFinalCountriesDispatchResources(
	device: GPUDevice,
	usage: GpuBufferUsageFlags,
	input: FinalCountriesDispatchInput,
): FinalCountriesDispatchResources {
	const countryGeometries = input.countryGeometries;

	const inputVertices = flattenCountryVertices(countryGeometries);
	const inputVerticesBuffer = device.createBuffer({
		size: Math.max(inputVertices.byteLength, Float32Array.BYTES_PER_ELEMENT),
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const uniformBuffer = device.createBuffer({
		size: 64,
		usage: usage.UNIFORM | usage.COPY_DST,
	});
	const outputVerticesBuffer = device.createBuffer({
		size: Math.max(inputVertices.byteLength, Float32Array.BYTES_PER_ELEMENT),
		usage: usage.STORAGE | usage.COPY_SRC,
	});

	device.queue.writeBuffer(inputVerticesBuffer, 0, inputVertices);
	device.queue.writeBuffer(
		uniformBuffer,
		0,
		new Float32Array([
			inputVertices.length / 3,
			input.projectionEarthRadiusMeters,
			countryGeometries.length,
			input.projectionGlobeRadius,
		]),
	);
	device.queue.writeBuffer(
		uniformBuffer,
		16,
		new Float32Array([
			input.projectionInit,
			input.projectionEnd,
			input.projectionPercent,
			input.projectionGlobeRadius,
		]),
	);
	device.queue.writeBuffer(
		uniformBuffer,
		32,
		new Float32Array([
			input.projectionReferenceLongitudeRadians,
			input.projectionReferenceLatitudeRadians,
			input.projectionReferenceHeightMeters,
			input.projectionZCoefficient,
		]),
	);
	device.queue.writeBuffer(
		uniformBuffer,
		48,
		new Float32Array([
			input.projectionStandardParallel1Radians,
			input.projectionStandardParallel2Radians,
			0,
			0,
		]),
	);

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
