import type {
	WebGl2FinalCountriesDispatchInput,
	WebGl2FinalCountriesDispatchResources,
} from '../../buffers';
import { getOrCreateGlDoubleBuffer } from '../../../runtime/double-buffer';
import type { CountryRenderPreGeometry } from '../../../../domain/geojson';

/** Creates the GPU allocations required by the final-country WebGL2 pass. */
export function createFinalCountriesDispatchResources(
	gl: WebGL2RenderingContext,
	program: WebGLProgram,
	input: WebGl2FinalCountriesDispatchInput,
): WebGl2FinalCountriesDispatchResources {
	const vertexArray = gl.createVertexArray();
	const uniformLocation = gl.getUniformLocation(program, 'u_uniforms');
	const projectionUniformLocation = gl.getUniformLocation(program, 'u_projection');
	const projectionSettingsALocation = gl.getUniformLocation(program, 'u_projection_settings_a');
	const projectionSettingsBLocation = gl.getUniformLocation(program, 'u_projection_settings_b');
	if (!vertexArray || !uniformLocation || !projectionUniformLocation || !projectionSettingsALocation || !projectionSettingsBLocation) {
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

	gl.bindVertexArray(vertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, inputVerticesBuffer);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
	gl.vertexAttribDivisor?.(0, 0);
	gl.bindVertexArray(null);
	gl.bindBuffer(gl.ARRAY_BUFFER, null);

	return {
		vertexArray,
		program,
		inputVerticesBuffer,
		outputVerticesBuffer,
		uniformLocation,
		projectionUniformLocation,
		projectionSettingsALocation,
		projectionSettingsBLocation,
		inputVerticesContract: {
			name: 'finalCountryInputVertices',
			elementType: 'float32',
			strideBytes: Float32Array.BYTES_PER_ELEMENT,
			count: inputVertices.length,
			notes: ['Flattened geographic vertex scalars for the final-country WebGL2 projection pass'],
		},
		outputVerticesContract: {
			name: 'finalCountryOutputVertices',
			elementType: 'float32',
			strideBytes: Float32Array.BYTES_PER_ELEMENT,
			count: inputVertices.length,
			notes: ['Final country vertices projected into display space'],
		},
	};
}

function flattenCountryVertices(geometries: readonly CountryRenderPreGeometry[]): Float32Array {
	const totalLength = geometries.reduce((sum, geometry) => sum + geometry.vertices.length, 0);
	const flattened = new Float32Array(Math.max(totalLength, 1));
	let offset = 0;
	for (const geometry of geometries) {
		flattened.set(geometry.vertices, offset);
		offset += geometry.vertices.length;
	}
	return flattened.subarray(0, totalLength);
}
