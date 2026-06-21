import {
	createFloatTexture2D,
	createIntTexture2D,
} from '../shared/resource-helpers';
import { createComputeGpuBufferContract } from '../../../gpu';
import type {
	WebGl2BoundaryAlgebreDispatchInput,
	WebGl2BoundaryAlgebreDispatchResources,
} from '../../buffers';

/** Creates the GPU allocations required by the boundary raycast pass. */
export function createBoundaryAlgebreDispatchResources(
	gl: WebGL2RenderingContext,
	program: WebGLProgram,
	input: WebGl2BoundaryAlgebreDispatchInput,
): WebGl2BoundaryAlgebreDispatchResources {
	const outputCount = input.cityCount * input.azimuthIntervalCount;
	const vertexArray = gl.createVertexArray();
	const angularOutputBuffer = gl.createBuffer();
	const ecefOutputBuffer = gl.createBuffer();
	const uniformLocation = gl.getUniformLocation(program, 'u_uniforms');
	if (!vertexArray || !angularOutputBuffer || !ecefOutputBuffer || !uniformLocation) {
		throw new Error('WebGL2 boundary raycast resource allocation failed');
	}

	const cityMatricesTexture = createFloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		4,
		Math.max(input.cityCount, 1),
		input.cityNed2EcefMatrices.length > 0
			? input.cityNed2EcefMatrices
			: new Float32Array(Math.max(input.cityCount, 1) * 16),
	);
	const cityContourIndexesTexture = createIntTexture2D(
		gl,
		gl.R32I,
		gl.RED_INTEGER,
		gl.INT,
		Math.max(input.cityCount, 1),
		1,
		input.cityContourIndexes.length > 0 ? input.cityContourIndexes : new Int32Array(Math.max(input.cityCount, 1)),
	);
	const contourNVectorsTexture = createFloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		Math.max(input.countryContourNVectorBuffer.length / 4, 1),
		1,
		input.countryContourNVectorBuffer.length > 0
			? input.countryContourNVectorBuffer
			: new Float32Array(Math.max(input.countryContourNVectorBuffer.length / 4, 1) * 4),
	);
	const contourOffsetsTexture = createIntTexture2D(
		gl,
		gl.R32I,
		gl.RED_INTEGER,
		gl.INT,
		Math.max(input.countryContourOffsets.length, 1),
		1,
		input.countryContourOffsets.length > 0
			? input.countryContourOffsets
			: new Int32Array(Math.max(input.countryContourOffsets.length, 1)),
	);
	const contourSizesTexture = createIntTexture2D(
		gl,
		gl.R32I,
		gl.RED_INTEGER,
		gl.INT,
		Math.max(input.countryContourSizes.length, 1),
		1,
		input.countryContourSizes.length > 0
			? input.countryContourSizes
			: new Int32Array(Math.max(input.countryContourSizes.length, 1)),
	);
	const azimuthIntervalsTexture = createFloatTexture2D(
		gl,
		gl.RG32F,
		gl.RG,
		Math.max(input.azimuthIntervals.length / 2, 1),
		1,
		input.azimuthIntervals.length > 0
			? input.azimuthIntervals
			: new Float32Array(Math.max(input.azimuthIntervalCount, 1) * 2),
	);

	gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, angularOutputBuffer);
	gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, Math.max(outputCount, 1) * 4 * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_COPY);
	gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, ecefOutputBuffer);
	gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, Math.max(outputCount, 1) * 4 * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_COPY);
	gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, null);

	gl.bindVertexArray(vertexArray);
	gl.bindVertexArray(null);

	return {
		vertexArray,
		program,
		cityMatricesTexture,
		cityContourIndexesTexture,
		contourNVectorsTexture,
		contourOffsetsTexture,
		contourSizesTexture,
		azimuthIntervalsTexture,
		angularOutputBuffer,
		ecefOutputBuffer,
		uniformLocation,
		cityMatricesContract: createComputeGpuBufferContract('cityNed2EcefMatrices', input.cityCount, 'float32', 16 * Float32Array.BYTES_PER_ELEMENT, {
			linearUnit: 'meters',
			coordinateOrder: 'ecef',
			notes: ['Column-major NED-to-ECEF matrices per city sampled as a RGBA32F texture'],
		}),
		cityContourIndexesContract: createComputeGpuBufferContract('cityContourIndexes', input.cityCount, 'int32', Int32Array.BYTES_PER_ELEMENT, {
			notes: ['Dense city-to-contour association; -1 means no contour'],
		}),
		contourNVectorsContract: createComputeGpuBufferContract('countryContourNVectorBuffer', input.countryContourNVectorBuffer.length / 4, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
			linearUnit: 'unitless',
			coordinateOrder: 'ecef',
			notes: ['Contour vertices converted to unit n-vectors sampled as a RGBA32F texture'],
		}),
		contourOffsetsContract: createComputeGpuBufferContract('countryContourOffsets', input.countryContourOffsets.length, 'int32', Int32Array.BYTES_PER_ELEMENT, {
			notes: ['Start offset of each contour in the packed contour buffers'],
		}),
		contourSizesContract: createComputeGpuBufferContract('countryContourSizes', input.countryContourSizes.length, 'int32', Int32Array.BYTES_PER_ELEMENT, {
			notes: ['Number of points per retained contour'],
		}),
		azimuthIntervalsContract: createComputeGpuBufferContract('azimuthIntervals', input.azimuthIntervalCount, 'float32', 2 * Float32Array.BYTES_PER_ELEMENT, {
			angularUnit: 'radians',
			notes: ['Packed as [minRadians, maxRadians] in an RG32F texture'],
		}),
		angularOutputContract: createComputeGpuBufferContract('townBoundaryAngular', outputCount, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
			angularUnit: 'radians',
			notes: ['[longitudeRadians, latitudeRadians, angularDistanceRadians, validFlag]'],
		}),
		ecefOutputContract: createComputeGpuBufferContract('townBoundaryEcef', outputCount, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
			linearUnit: 'meters',
			coordinateOrder: 'ecef',
			notes: ['[xMeters, yMeters, zMeters, validFlag]'],
		}),
	};
}
