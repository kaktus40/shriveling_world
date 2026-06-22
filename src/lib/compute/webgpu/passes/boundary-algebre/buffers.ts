import type {
	BoundaryAlgebreDispatchInput,
	BoundaryAlgebreDispatchResources,
	GpuBufferUsageFlags,
} from '../../buffers';
import { createAndWriteWebGpuBuffer, createComputeGpuBufferContract, createWebGpuBuffer } from '../../../gpu';

/** Creates the GPU allocations required by the boundary raycast WGSL pass. */
export function createBoundaryAlgebreDispatchResources(
	device: GPUDevice,
	usage: GpuBufferUsageFlags,
	input: BoundaryAlgebreDispatchInput,
): BoundaryAlgebreDispatchResources {
	const outputCount = input.cityCount * input.azimuthIntervalCount;
	const outputStrideBytes = 4 * Float32Array.BYTES_PER_ELEMENT;
	const cityMatricesBuffer = createAndWriteWebGpuBuffer(device, input.cityNed2EcefMatrices.byteLength, usage.STORAGE | usage.COPY_DST, input.cityNed2EcefMatrices);
	const cityContourIndexesBuffer = createAndWriteWebGpuBuffer(device, input.cityContourIndexes.byteLength, usage.STORAGE | usage.COPY_DST, input.cityContourIndexes);
	const contourNVectorBuffer = createAndWriteWebGpuBuffer(device, input.countryContourNVectorBuffer.byteLength, usage.STORAGE | usage.COPY_DST, input.countryContourNVectorBuffer);
	const contourOffsetsBuffer = createAndWriteWebGpuBuffer(device, input.countryContourOffsets.byteLength, usage.STORAGE | usage.COPY_DST, input.countryContourOffsets);
	const contourSizesBuffer = createAndWriteWebGpuBuffer(device, input.countryContourSizes.byteLength, usage.STORAGE | usage.COPY_DST, input.countryContourSizes);
	const azimuthBuffer = createAndWriteWebGpuBuffer(device, input.azimuthIntervals.byteLength, usage.STORAGE | usage.COPY_DST, input.azimuthIntervals);
	const uniformBuffer = createAndWriteWebGpuBuffer(
		device,
		16,
		usage.UNIFORM | usage.COPY_DST,
		new Float32Array([input.earthRadiusMeters, input.cityCount, input.azimuthIntervalCount, input.contourCount]),
	);
	const angularBuffer = createWebGpuBuffer(device, outputCount * outputStrideBytes, usage.STORAGE | usage.COPY_SRC);
	const ecefBuffer = createWebGpuBuffer(device, outputCount * outputStrideBytes, usage.STORAGE | usage.COPY_SRC);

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
