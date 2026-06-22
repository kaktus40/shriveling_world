import type {
	WebGl2FinalConesDispatchInput,
	WebGl2FinalConesDispatchResources,
} from '../../buffers';
import { createComputeGpuBufferContract } from '../../../gpu';

import { getOrCreateGlDoubleBuffer } from '../../../runtime/double-buffer';
import { configureGlVertexArray } from '../shared/resource-helpers';

/** Creates the GPU allocations required by the final-cones WebGL2 pass. */
export function createFinalConesDispatchResources(
	gl: WebGL2RenderingContext,
	program: WebGLProgram,
	input: WebGl2FinalConesDispatchInput,
): WebGl2FinalConesDispatchResources {
	const vertexArray = gl.createVertexArray();
	let finalConeGeometryEcefBuffer = gl.createBuffer();
	const rawConeRimEcefBuffer = input.rawConeRimEcef;
	const uniformLocation = gl.getUniformLocation(program, 'u_uniforms');
	const projectionUniformLocation = gl.getUniformLocation(program, 'u_projection');
	const projectionSettingsStartALocation = gl.getUniformLocation(program, 'u_projection_settings_start_a');
	const projectionSettingsStartBLocation = gl.getUniformLocation(program, 'u_projection_settings_start_b');
	const projectionSettingsEndALocation = gl.getUniformLocation(program, 'u_projection_settings_end_a');
	const projectionSettingsEndBLocation = gl.getUniformLocation(program, 'u_projection_settings_end_b');
	const finalConeRestrictionModeLocation = gl.getUniformLocation(program, 'u_finalConeRestrictionMode');
	if (
		!vertexArray ||
		!finalConeGeometryEcefBuffer ||
		!uniformLocation ||
		!projectionUniformLocation ||
		!projectionSettingsStartALocation ||
		!projectionSettingsStartBLocation ||
		!projectionSettingsEndALocation ||
		!projectionSettingsEndBLocation ||
		!finalConeRestrictionModeLocation
	) {
		throw new Error('WebGL2 final cones resource allocation failed');
	}

	const outputCount = Math.max(input.cityCount * input.azimuthSampleCount, 1);

	const finalSet = getOrCreateGlDoubleBuffer(gl, 'webgl2-final-cones:finalConeGeometryEcef', gl.TRANSFORM_FEEDBACK_BUFFER, outputCount * 4 * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_COPY);
	finalConeGeometryEcefBuffer = finalSet.back;
	configureGlVertexArray(gl, vertexArray, [
		{ index: 0, buffer: input.ciseledConeRimEcef, size: 4, type: gl.FLOAT, divisor: 1 },
		{ index: 3, buffer: rawConeRimEcefBuffer, size: 4, type: gl.FLOAT, divisor: 1 },
		{ index: 1, buffer: input.townBoundaryAngular, size: 4, type: gl.FLOAT, divisor: 1 },
		{ index: 2, buffer: input.townBoundaryEcef, size: 4, type: gl.FLOAT, divisor: 1 },
	]);

	gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, finalConeGeometryEcefBuffer);
	gl.bufferData(
		gl.TRANSFORM_FEEDBACK_BUFFER,
		outputCount * 4 * Float32Array.BYTES_PER_ELEMENT,
		gl.DYNAMIC_COPY,
	);
	gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, null);
	gl.bindVertexArray(null);

	return {
		vertexArray,
		program,
		rawConeRimEcefBuffer,
		ciseledConeRimEcefBuffer: input.ciseledConeRimEcef,
		townBoundaryAngularBuffer: input.townBoundaryAngular,
		townBoundaryEcefBuffer: input.townBoundaryEcef,
		finalConeGeometryEcefBuffer,
		uniformLocation,
		projectionUniformLocation,
		projectionSettingsStartALocation,
		projectionSettingsStartBLocation,
		projectionSettingsEndALocation,
		projectionSettingsEndBLocation,
		finalConeRestrictionModeLocation,
		ciseledConeRimEcefContract: createComputeGpuBufferContract(
			'ciseledConeRimEcef',
			input.cityCount * input.azimuthSampleCount,
			'float32',
			4 * Float32Array.BYTES_PER_ELEMENT,
			{
				linearUnit: 'meters',
				coordinateOrder: 'ecef',
				notes: ['Ciseled cone rims reused as vertex inputs for the final pass'],
			},
		),
		townBoundaryAngularContract: createComputeGpuBufferContract(
			'townBoundaryAngular',
			input.cityCount * input.azimuthSampleCount,
			'float32',
			4 * Float32Array.BYTES_PER_ELEMENT,
			{
				angularUnit: 'radians',
				notes: ['Boundary angular data reused as vertex inputs for the final pass'],
			},
		),
		townBoundaryEcefContract: createComputeGpuBufferContract(
			'townBoundaryEcef',
			input.cityCount * input.azimuthSampleCount,
			'float32',
			4 * Float32Array.BYTES_PER_ELEMENT,
			{
				linearUnit: 'meters',
				coordinateOrder: 'ecef',
				notes: ['Boundary ECEF data reused as vertex inputs for the final pass'],
			},
		),
		finalConeGeometryEcefContract: createComputeGpuBufferContract(
			'finalConeGeometryEcef',
			input.cityCount * input.azimuthSampleCount,
			'float32',
			4 * Float32Array.BYTES_PER_ELEMENT,
			{
				linearUnit: 'meters',
				coordinateOrder: 'ecef',
				notes: ['Final cone geometry in display projection space, ready to display'],
			},
		),
	};
}
