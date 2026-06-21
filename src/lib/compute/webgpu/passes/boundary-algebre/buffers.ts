import type {
	BoundaryAlgebreDispatchInput,
	BoundaryAlgebreDispatchResources,
	GpuBufferUsageFlags,
} from '../../buffers';
import { createComputeGpuBufferContract } from '../../../gpu';

/** Creates the GPU allocations required by the boundary raycast WGSL pass. */
export function createBoundaryAlgebreDispatchResources(
	device: GPUDevice,
	usage: GpuBufferUsageFlags,
	input: BoundaryAlgebreDispatchInput,
): BoundaryAlgebreDispatchResources {
	const outputCount = input.cityCount * input.azimuthIntervalCount;
	const outputStrideBytes = 4 * Float32Array.BYTES_PER_ELEMENT;
	const cityMatricesBuffer = device.createBuffer({
		size: input.cityNed2EcefMatrices.byteLength,
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const cityContourIndexesBuffer = device.createBuffer({
		size: input.cityContourIndexes.byteLength,
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const contourNVectorBuffer = device.createBuffer({
		size: input.countryContourNVectorBuffer.byteLength,
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const contourOffsetsBuffer = device.createBuffer({
		size: input.countryContourOffsets.byteLength,
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const contourSizesBuffer = device.createBuffer({
		size: input.countryContourSizes.byteLength,
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const azimuthBuffer = device.createBuffer({
		size: input.azimuthIntervals.byteLength,
		usage: usage.STORAGE | usage.COPY_DST,
	});
	const uniformBuffer = device.createBuffer({
		size: 16,
		usage: usage.UNIFORM | usage.COPY_DST,
	});
	const angularBuffer = device.createBuffer({
		size: outputCount * outputStrideBytes,
		usage: usage.STORAGE | usage.COPY_SRC,
	});
	const ecefBuffer = device.createBuffer({
		size: outputCount * outputStrideBytes,
		usage: usage.STORAGE | usage.COPY_SRC,
	});

	device.queue.writeBuffer(cityMatricesBuffer, 0, input.cityNed2EcefMatrices);
	device.queue.writeBuffer(cityContourIndexesBuffer, 0, input.cityContourIndexes);
	device.queue.writeBuffer(contourNVectorBuffer, 0, input.countryContourNVectorBuffer);
	device.queue.writeBuffer(contourOffsetsBuffer, 0, input.countryContourOffsets);
	device.queue.writeBuffer(contourSizesBuffer, 0, input.countryContourSizes);
	device.queue.writeBuffer(azimuthBuffer, 0, input.azimuthIntervals);
	device.queue.writeBuffer(
		uniformBuffer,
		0,
		new Float32Array([input.earthRadiusMeters, input.cityCount, input.azimuthIntervalCount, input.contourCount]),
	);

	return {
		cityMatrices: {
			buffer: cityMatricesBuffer,
			contract: createComputeGpuBufferContract('cityNed2EcefMatrices', input.cityCount, 'float32', 16 * Float32Array.BYTES_PER_ELEMENT, {
				linearUnit: 'meters',
				coordinateOrder: 'ecef',
				notes: ['Column-major NED-to-ECEF matrices per city'],
			}),
		},
		cityContourIndexes: {
			buffer: cityContourIndexesBuffer,
			contract: createComputeGpuBufferContract('cityContourIndexes', input.cityCount, 'int32', Int32Array.BYTES_PER_ELEMENT, {
				notes: ['Dense city-to-contour association; -1 means no contour'],
			}),
		},
		contourNVectors: {
			buffer: contourNVectorBuffer,
			contract: createComputeGpuBufferContract('countryContourNVectorBuffer', input.countryContourNVectorBuffer.length / 4, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
				linearUnit: 'unitless',
				coordinateOrder: 'ecef',
				notes: ['Contour vertices converted to unit n-vectors'],
			}),
		},
		contourOffsets: {
			buffer: contourOffsetsBuffer,
			contract: createComputeGpuBufferContract('countryContourOffsets', input.countryContourOffsets.length, 'int32', Int32Array.BYTES_PER_ELEMENT, {
				notes: ['Start offset of each contour in the packed contour buffers'],
			}),
		},
		contourSizes: {
			buffer: contourSizesBuffer,
			contract: createComputeGpuBufferContract('countryContourSizes', input.countryContourSizes.length, 'int32', Int32Array.BYTES_PER_ELEMENT, {
				notes: ['Number of points per retained contour'],
			}),
		},
		azimuthIntervals: {
			buffer: azimuthBuffer,
			contract: createComputeGpuBufferContract('azimuthIntervals', input.azimuthIntervalCount, 'float32', 2 * Float32Array.BYTES_PER_ELEMENT, {
				angularUnit: 'radians',
				notes: ['Packed as [minRadians, maxRadians]'],
			}),
		},
		uniform: {
			buffer: uniformBuffer,
			contract: createComputeGpuBufferContract('boundaryUniforms', 1, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
				linearUnit: 'meters',
				notes: ['[earthRadiusMeters, cityCount, azimuthIntervalCount, contourCount]'],
			}),
		},
		townBoundaryAngular: {
			buffer: angularBuffer,
			contract: createComputeGpuBufferContract('townBoundaryAngular', outputCount, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
				angularUnit: 'radians',
				notes: ['[longitudeRadians, latitudeRadians, angularDistanceRadians, validFlag]'],
			}),
		},
		townBoundaryEcef: {
			buffer: ecefBuffer,
			contract: createComputeGpuBufferContract('townBoundaryEcef', outputCount, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
				linearUnit: 'meters',
				coordinateOrder: 'ecef',
				notes: ['[xMeters, yMeters, zMeters, validFlag]'],
			}),
		},
	};
}
