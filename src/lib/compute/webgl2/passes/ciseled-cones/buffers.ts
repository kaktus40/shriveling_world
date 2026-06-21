import {
	createFloatTexture2D,
	createIntTexture2D,
} from '../shared/resource-helpers';
import { createComputeGpuBufferContract } from '../../../gpu';
import type {
	WebGl2CiseledConesDispatchInput,
	WebGl2CiseledConesDispatchResources,
} from '../../buffers';

import { getOrCreateGlDoubleBuffer } from '../../../runtime/double-buffer';

/** Creates the GPU allocations required by the ciseled-cones WebGL2 pass. */
export function createCiseledConesDispatchResources(
	gl: WebGL2RenderingContext,
	program: WebGLProgram,
	input: WebGl2CiseledConesDispatchInput,
): WebGl2CiseledConesDispatchResources {
	const vertexArray = gl.createVertexArray();
	const uniformLocation = gl.getUniformLocation(program, 'u_uniforms');
	const heuristicUniformLocation = gl.getUniformLocation(program, 'u_heuristics');
	if (
		!vertexArray ||
		!uniformLocation ||
		!heuristicUniformLocation
	) {
		throw new Error('WebGL2 ciseled cones resource allocation failed');
	}

	const outputCount = Math.max(input.cityCount * input.azimuthSampleCount, 1);
	const matrixCount = Math.max(input.cityCount, 1);
	const candidateTextureWidth = Math.max(input.neighborLimit, 1);
	const candidateTextureHeight = matrixCount;
	const rimTextureWidth = outputCount;

	const cityMatricesTexture = createFloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		4,
		matrixCount,
		input.cityNed2EcefMatrices.length > 0
			? input.cityNed2EcefMatrices
			: new Float32Array(matrixCount * 16),
	);
	const overlapCandidatesTexture = createIntTexture2D(
		gl,
		gl.R32UI,
		gl.RED_INTEGER,
		gl.UNSIGNED_INT,
		candidateTextureWidth,
		candidateTextureHeight,
		input.overlapCandidates.length > 0
			? input.overlapCandidates
			: new Uint32Array(candidateTextureWidth * candidateTextureHeight),
	);
	const overlapCandidateCountsTexture = createIntTexture2D(
		gl,
		gl.R32UI,
		gl.RED_INTEGER,
		gl.UNSIGNED_INT,
		matrixCount,
		1,
		input.overlapCandidateCounts.length > 0
			? input.overlapCandidateCounts
			: new Uint32Array(matrixCount),
	);
	const rawConeRimEcefTexture = createFloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		rimTextureWidth,
		1,
		input.rawConeRimEcef.length > 0
			? input.rawConeRimEcef
			: new Float32Array(rimTextureWidth * 4),
	);
	const cityPairInvariantsTexture = createFloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		Math.max(input.cityCount * input.cityCount, 1),
		1,
		input.cityPairInvariants.length > 0
			? input.cityPairInvariants
			: new Float32Array(Math.max(input.cityCount * input.cityCount, 1) * 4),
	);
	const coneAlphaRadiansTexture = createFloatTexture2D(
		gl,
		gl.R32F,
		gl.RED,
		Math.max(input.azimuthSampleCount, 1),
		Math.max(input.cityCount, 1),
		input.coneAlphaRadians.length > 0
			? input.coneAlphaRadians
			: new Float32Array(Math.max(input.cityCount, 1) * Math.max(input.azimuthSampleCount, 1)),
	);
	const distanceSet = getOrCreateGlDoubleBuffer(gl, 'webgl2-ciseled-cones:distance', gl.TRANSFORM_FEEDBACK_BUFFER, outputCount * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_COPY);
	const ciseledSet = getOrCreateGlDoubleBuffer(gl, 'webgl2-ciseled-cones:rim', gl.TRANSFORM_FEEDBACK_BUFFER, outputCount * 4 * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_COPY);
	const coneIntersectionDistanceMetersBuffer = distanceSet.back;
	const ciseledConeRimEcefBuffer = ciseledSet.back;
	gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, coneIntersectionDistanceMetersBuffer);
	gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, outputCount * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_COPY);
	gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, ciseledConeRimEcefBuffer);
	gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, outputCount * 4 * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_COPY);
	gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, null);
	gl.bindVertexArray(vertexArray);
	gl.bindVertexArray(null);

	return {
		vertexArray,
		program,
		cityMatricesTexture,
		overlapCandidatesTexture,
		overlapCandidateCountsTexture,
		rawConeRimEcefTexture,
		cityPairInvariantsTexture,
		coneAlphaRadiansTexture,
		coneIntersectionDistanceMetersBuffer,
		ciseledConeRimEcefBuffer,
		uniformLocation,
		heuristicUniformLocation,
		cityMatricesContract: createComputeGpuBufferContract('cityNed2EcefMatrices', input.cityCount, 'float32', 16 * Float32Array.BYTES_PER_ELEMENT, {
			linearUnit: 'meters',
			coordinateOrder: 'ecef',
			notes: ['Column-major NED-to-ECEF matrices per city sampled as a RGBA32F texture'],
		}),
		overlapCandidatesContract: createComputeGpuBufferContract('overlapCandidates', input.overlapCandidates.length, 'uint32', Uint32Array.BYTES_PER_ELEMENT, {
			notes: ['Dense overlap candidates sampled as a R32UI texture'],
		}),
		overlapCandidateCountsContract: createComputeGpuBufferContract('overlapCandidateCounts', input.overlapCandidateCounts.length, 'uint32', Uint32Array.BYTES_PER_ELEMENT, {
			notes: ['Number of valid overlap candidates retained for every city'],
		}),
		rawConeRimEcefContract: createComputeGpuBufferContract('rawConeRimEcef', input.rawConeRimEcef.length / 4, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
			linearUnit: 'meters',
			coordinateOrder: 'ecef',
			notes: ['Raw cone rims sampled as a RGBA32F texture'],
		}),
		cityPairInvariantsContract: createComputeGpuBufferContract('cityPairInvariants', input.cityPairInvariants.length / 4, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
			notes: ['Ordered city-pair invariants sampled as a RGBA32F texture'],
		}),
		coneAlphaRadiansContract: createComputeGpuBufferContract('coneAlphaRadians', input.coneAlphaRadians.length, 'float32', Float32Array.BYTES_PER_ELEMENT, {
			angularUnit: 'radians',
			notes: ['Raw cone alpha samples sampled as a R32F texture'],
		}),
		coneIntersectionDistanceMetersContract: createComputeGpuBufferContract('coneIntersectionDistanceMeters', outputCount, 'float32', Float32Array.BYTES_PER_ELEMENT, {
			linearUnit: 'meters',
			notes: ['Minimum ciseled intersection distance per ray'],
		}),
		ciseledConeRimEcefContract: createComputeGpuBufferContract('ciseledConeRimEcef', outputCount, 'float32', 4 * Float32Array.BYTES_PER_ELEMENT, {
			linearUnit: 'meters',
			coordinateOrder: 'ecef',
			notes: ['Ciseled rim positions retained after cone/cone clipping'],
		}),
	};
}
