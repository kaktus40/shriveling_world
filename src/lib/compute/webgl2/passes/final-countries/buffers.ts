import type {
	WebGl2FinalCountriesDispatchInput,
	WebGl2FinalCountriesDispatchResources,
} from '../../buffers';
import { createComputeGpuBufferContract } from '../../../gpu';
import { getOrCreateGlDoubleBuffer } from '../../../runtime/double-buffer';
import { flattenCountryVertices } from '../../../shared/final-country-geometry';
import { configureGlVertexArray } from '../shared/resource-helpers';

/** Creates the GPU allocations required by the final-country WebGL2 pass. */
export function createFinalCountriesDispatchResources(
	gl: WebGL2RenderingContext,
	program: WebGLProgram,
	input: WebGl2FinalCountriesDispatchInput,
): WebGl2FinalCountriesDispatchResources {
	const vertexArray = gl.createVertexArray();
	const uniformLocation = gl.getUniformLocation(program, 'u_uniforms');
	const projectionUniformLocation = gl.getUniformLocation(program, 'u_projection');
	const projectionSettingsStartALocation = gl.getUniformLocation(program, 'u_projection_settings_start_a');
	const projectionSettingsStartBLocation = gl.getUniformLocation(program, 'u_projection_settings_start_b');
	const projectionSettingsEndALocation = gl.getUniformLocation(program, 'u_projection_settings_end_a');
	const projectionSettingsEndBLocation = gl.getUniformLocation(program, 'u_projection_settings_end_b');
	if (!vertexArray || !uniformLocation || !projectionUniformLocation || !projectionSettingsStartALocation || !projectionSettingsStartBLocation || !projectionSettingsEndALocation || !projectionSettingsEndBLocation) {
		throw new Error('WebGL2 final countries resource allocation failed');
	}

	const inputVertices = flattenCountryVertices(input.countryGeometries);
	const vertexCount = inputVertices.length / 3;
	const inputVerticesBuffer = gl.createBuffer();
	if (!inputVerticesBuffer) {
		throw new Error('WebGL2 final countries input buffer allocation failed');
	}
	gl.bindBuffer(gl.ARRAY_BUFFER, inputVerticesBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, inputVertices, gl.STATIC_DRAW);

	const outputSet = getOrCreateGlDoubleBuffer(
		gl,
		'webgl2-final-countries:projectedVertices',
		gl.TRANSFORM_FEEDBACK_BUFFER,
		Math.max(inputVertices.byteLength, Float32Array.BYTES_PER_ELEMENT),
		gl.DYNAMIC_COPY,
	);
	const outputVerticesBuffer = outputSet.back;

	configureGlVertexArray(gl, vertexArray, [
		{ index: 0, buffer: inputVerticesBuffer, size: 3, type: gl.FLOAT, divisor: 0 },
	]);

	return {
		vertexArray,
		program,
		inputVerticesBuffer,
		outputVerticesBuffer,
		uniformLocation,
		projectionUniformLocation,
		projectionSettingsStartALocation,
		projectionSettingsStartBLocation,
		projectionSettingsEndALocation,
		projectionSettingsEndBLocation,
		inputVerticesContract: createComputeGpuBufferContract(
			'finalCountryInputVertices',
			inputVertices.length,
			'float32',
			Float32Array.BYTES_PER_ELEMENT,
			{
				notes: ['Flattened geographic vertex scalars for the final-country WebGL2 projection pass'],
			},
		),
		outputVerticesContract: createComputeGpuBufferContract(
			'finalCountryOutputVertices',
			inputVertices.length,
			'float32',
			Float32Array.BYTES_PER_ELEMENT,
			{
				notes: ['Final country vertices projected into display space'],
			},
		),
	};
}
