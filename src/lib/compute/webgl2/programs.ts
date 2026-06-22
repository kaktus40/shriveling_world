/** WebGL2 program compilation helpers for the migration compute passes. */
const WEBGL2_VERTEX_SHADER_PREAMBLE = `precision highp float;
precision highp int;
precision highp sampler2D;
precision highp isampler2D;
precision highp usampler2D;
`;

/** Compiles a WebGL2 shader and throws with the info log on failure. */
export function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
	const shader = gl.createShader(type);
	if (!shader) {
		throw new Error('WebGL2 shader creation failed');
	}
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		const message = gl.getShaderInfoLog(shader) ?? 'unknown WebGL2 compile error';
		gl.deleteShader(shader);
		throw new Error(`WebGL2 shader compile failed: ${message}`);
	}
	return shader;
}

const passthroughFragmentShaderSource = `#version 300 es
precision highp float;
out vec4 outColor;
void main() {
	outColor = vec4(0.0);
}
`;

function linkTransformFeedbackProgram(
	gl: WebGL2RenderingContext,
	label: string,
	vertexShader: WebGLShader,
	program: WebGLProgram,
): WebGLProgram {
	const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, passthroughFragmentShaderSource);
	gl.attachShader(program, vertexShader);
	gl.attachShader(program, fragmentShader);
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		const message = gl.getProgramInfoLog(program) ?? 'unknown WebGL2 link error';
		gl.deleteProgram(program);
		gl.deleteShader(vertexShader);
		gl.deleteShader(fragmentShader);
		throw new Error(`WebGL2 ${label} program link failed: ${message}`);
	}
	gl.deleteShader(vertexShader);
	gl.deleteShader(fragmentShader);
	return program;
}

/** Compiles a WebGL2 transform-feedback program from one vertex shader source. */
export function createTransformFeedbackProgram(
	gl: WebGL2RenderingContext,
	label: string,
	vertexShaderSource: string,
	varyings: readonly string[],
	bufferMode: GLenum,
): WebGLProgram {
	const vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
	const program = gl.createProgram();
	if (!program) {
		throw new Error(`WebGL2 ${label} program creation failed`);
	}
	gl.transformFeedbackVaryings(program, varyings, bufferMode);
	return linkTransformFeedbackProgram(gl, label, vertexShader, program);
}

/** Composes a WebGL2 vertex shader from shared snippets and a kernel body. */
export function composeWebGl2VertexShaderSource(...sources: string[]): string {
	const body = sources.map(stripLeadingVersion).join('\n');
	return `#version 300 es\n${WEBGL2_VERTEX_SHADER_PREAMBLE}\n${body}`;
}

function stripLeadingVersion(source: string): string {
	return source.replace(/^\s*#version 300 es\s*/i, '');
}

/** Compiles the WebGL2 transform-feedback program for city NED-to-ECEF matrices. */
export function createCityNed2EcefProgram(
	gl: WebGL2RenderingContext,
	vertexShaderSource: string,
): WebGLProgram {
	return createTransformFeedbackProgram(gl, 'city NED-to-ECEF', vertexShaderSource, ['tf_col0', 'tf_col1', 'tf_col2', 'tf_col3'], gl.INTERLEAVED_ATTRIBS);
}

/** Compiles the WebGL2 transform-feedback program for boundary raycasting. */
export function createBoundaryAlgebreProgram(
	gl: WebGL2RenderingContext,
	vertexShaderSource: string,
): WebGLProgram {
	return createTransformFeedbackProgram(gl, 'boundary raycast', vertexShaderSource, ['tf_boundaryAngular', 'tf_boundaryEcef'], gl.SEPARATE_ATTRIBS);
}

/** Compiles the WebGL2 transform-feedback program for raw-cone alpha sampling. */
export function createRawConeAlphasProgram(
	gl: WebGL2RenderingContext,
	vertexShaderSource: string,
): WebGLProgram {
	return createTransformFeedbackProgram(gl, 'raw-cone alpha', vertexShaderSource, ['tf_coneAlphaRadians'], gl.SEPARATE_ATTRIBS);
}

/** Compiles the WebGL2 transform-feedback program for ciseled cones. */
export function createCiseledConesProgram(
	gl: WebGL2RenderingContext,
	vertexShaderSource: string,
): WebGLProgram {
	return createTransformFeedbackProgram(gl, 'ciseled cones', vertexShaderSource, ['tf_coneIntersectionDistanceMeters', 'tf_ciseledConeRimEcef'], gl.SEPARATE_ATTRIBS);
}

/** Compiles the WebGL2 transform-feedback program for final cone geometry. */
export function createFinalConesProgram(
	gl: WebGL2RenderingContext,
	vertexShaderSource: string,
): WebGLProgram {
	return createTransformFeedbackProgram(gl, 'final cones', vertexShaderSource, ['tf_finalConeGeometryEcef'], gl.SEPARATE_ATTRIBS);
}

/** Compiles the WebGL2 transform-feedback program for final country geometry. */
export function createFinalCountriesProgram(
	gl: WebGL2RenderingContext,
	vertexShaderSource: string,
): WebGLProgram {
	return createTransformFeedbackProgram(gl, 'final countries', vertexShaderSource, ['tf_projectedVertex'], gl.SEPARATE_ATTRIBS);
}

/** Compiles the WebGL2 transform-feedback program for curve geometry. */
export function createCurveGeometryProgram(
	gl: WebGL2RenderingContext,
	vertexShaderSource: string,
): WebGLProgram {
	return createTransformFeedbackProgram(gl, 'curve geometry', vertexShaderSource, ['tf_curveVertexPosition'], gl.SEPARATE_ATTRIBS);
}
