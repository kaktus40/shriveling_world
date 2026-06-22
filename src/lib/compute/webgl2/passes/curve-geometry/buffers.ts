import type {
	WebGl2CurveGeometryDispatchInput,
	WebGl2CurveGeometryDispatchResources,
} from '../../buffers';
import {
	createFloatTexture2D,
	createIntTexture2D,
	packScalarsAsRgba,
	packScalarsAsUintRgba,
} from '../shared/resource-helpers';
import { createComputeGpuBufferContract } from '../../../gpu';

/** Creates the GPU allocations required by the final curve WebGL2 pass. */
export function createCurveGeometryDispatchResources(
	gl: WebGL2RenderingContext,
	program: WebGLProgram,
	input: WebGl2CurveGeometryDispatchInput,
): WebGl2CurveGeometryDispatchResources {
	const vertexArray = gl.createVertexArray();
	const curveControlPointsEcefTexture = createFloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		4,
		input.curveCount,
		input.curveControlPointsEcef,
	);
	const curveThetaRadiansTexture = createFloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		input.curveCount,
		1,
		packScalarsAsRgba(input.curveThetaRadians),
	);
	const curveSpeedRatioTexture = createFloatTexture2D(
		gl,
		gl.RGBA32F,
		gl.RGBA,
		input.curveCount,
		1,
		packScalarsAsRgba(input.curveSpeedRatio),
	);
	const curveIdsTexture = createIntTexture2D(
		gl,
		gl.R32UI,
		gl.RED_INTEGER,
		gl.UNSIGNED_INT,
		input.curveCount,
		1,
		packScalarsAsUintRgba(input.curveIds),
	);
	const outputBuffer = gl.createBuffer();
	const uniformLocation = gl.getUniformLocation(program, 'u_uniforms');
	const projectionUniformLocation = gl.getUniformLocation(program, 'u_projection');
	const projectionSettingsStartALocation = gl.getUniformLocation(program, 'u_projection_settings_start_a');
	const projectionSettingsStartBLocation = gl.getUniformLocation(program, 'u_projection_settings_start_b');
	const projectionSettingsEndALocation = gl.getUniformLocation(program, 'u_projection_settings_end_a');
	const projectionSettingsEndBLocation = gl.getUniformLocation(program, 'u_projection_settings_end_b');
	if (
		!vertexArray ||
		!outputBuffer ||
		!uniformLocation ||
		!projectionUniformLocation ||
		!projectionSettingsStartALocation ||
		!projectionSettingsStartBLocation ||
		!projectionSettingsEndALocation ||
		!projectionSettingsEndBLocation
	) {
		throw new Error('WebGL2 curve geometry resource allocation failed');
	}

	const outputCount = Math.max(input.curveCount * (input.pointsPerCurve + 1), 1);

	gl.bindVertexArray(vertexArray);
	gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, outputBuffer);
	gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, outputCount * 4 * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_COPY);
	gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, null);
	gl.bindVertexArray(null);

	return {
		vertexArray,
		program,
		curveControlPointsEcefTexture,
		curveThetaRadiansTexture,
		curveSpeedRatioTexture,
		curveIdsTexture,
		outputBuffer,
		uniformLocation,
		projectionUniformLocation,
		projectionSettingsStartALocation,
		projectionSettingsStartBLocation,
		projectionSettingsEndALocation,
		projectionSettingsEndBLocation,
		curveControlPointsEcefContract: createComputeGpuBufferContract(
			'curveControlPointsEcef',
			input.curveCount,
			'float32',
			16 * Float32Array.BYTES_PER_ELEMENT,
			{
				linearUnit: 'meters',
				coordinateOrder: 'ecef',
				notes: ['Packed [A, P, Q, B] control points per curve'],
			},
		),
		curveThetaRadiansContract: createComputeGpuBufferContract(
			'curveThetaRadians',
			input.curveCount,
			'float32',
			Float32Array.BYTES_PER_ELEMENT,
			{
				angularUnit: 'radians',
				notes: ['Great-circle angular distance per curve'],
			},
		),
		curveSpeedRatioContract: createComputeGpuBufferContract(
			'curveSpeedRatio',
			input.curveCount,
			'float32',
			Float32Array.BYTES_PER_ELEMENT,
			{
				notes: ['Yearly ratio maxSpeed / curveSpeed per curve'],
			},
		),
		curveIdsContract: createComputeGpuBufferContract(
			'curveIds',
			input.curveCount,
			'uint32',
			Uint32Array.BYTES_PER_ELEMENT,
			{
				notes: ['Stable curve ids for traceability'],
			},
		),
		outputContract: createComputeGpuBufferContract(
			'curveVertexPositions',
			input.curveCount * (input.pointsPerCurve + 1),
			'float32',
			4 * Float32Array.BYTES_PER_ELEMENT,
			{
				linearUnit: 'meters',
				coordinateOrder: 'ecef',
				notes: ['Final curve geometry in display projection space, ready to display'],
			},
		),
	};
}
