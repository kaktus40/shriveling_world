import type { ProjectionSettingsUniformInput } from '../shared/projection-uniforms';

/** Returns the canonical fullscreen quad vertex count for WebGL2 shells. */
export function getWebGl2QuadVertexCount(): number {
	return 6;
}

/** Concatenates shader source fragments into one compile-ready source string. */
export function composeWebGl2ShaderSource(...sources: readonly string[]): string {
	return sources.join('\n');
}

/** Compiles one WebGL2 shader and throws a readable error on failure. */
export function compileWebGl2Shader(
	gl: WebGL2RenderingContext,
	type: number,
	source: string,
): WebGLShader {
	const shader = gl.createShader(type);
	if (!shader) {
		throw new Error('WebGL2 shader allocation failed');
	}
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		const log = gl.getShaderInfoLog(shader) ?? 'unknown shader compile error';
		gl.deleteShader(shader);
		throw new Error(`WebGL2 shader compile failed: ${log}`);
	}
	return shader;
}

/** Links a WebGL2 program, optionally wiring transform-feedback varyings. */
export function createWebGl2Program(
	gl: WebGL2RenderingContext,
	vertexSource: string,
	fragmentSource = '#version 300 es\nprecision highp float;\nout vec4 color;\nvoid main() { color = vec4(0.0); }\n',
	transformFeedbackVaryings: readonly string[] = [],
): WebGLProgram {
	const program = gl.createProgram();
	if (!program) {
		throw new Error('WebGL2 program allocation failed');
	}
	const vertexShader = compileWebGl2Shader(gl, gl.VERTEX_SHADER, vertexSource);
	const fragmentShader = compileWebGl2Shader(gl, gl.FRAGMENT_SHADER, fragmentSource);
	gl.attachShader(program, vertexShader);
	gl.attachShader(program, fragmentShader);
	if (transformFeedbackVaryings.length > 0) {
		gl.transformFeedbackVaryings(program, [...transformFeedbackVaryings], gl.SEPARATE_ATTRIBS);
	}
	gl.linkProgram(program);
	gl.deleteShader(vertexShader);
	gl.deleteShader(fragmentShader);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		const log = gl.getProgramInfoLog(program) ?? 'unknown program link error';
		gl.deleteProgram(program);
		throw new Error(`WebGL2 program link failed: ${log}`);
	}
	return program;
}

/** Creates a vertex array object and fails loudly if the browser cannot allocate one. */
export function createWebGl2VertexArray(gl: WebGL2RenderingContext): WebGLVertexArrayObject {
	const vertexArray = gl.createVertexArray();
	if (!vertexArray) {
		throw new Error('WebGL2 vertex array allocation failed');
	}
	return vertexArray;
}

/** Runs one transform-feedback draw with the canonical WebGL2 state transitions. */
export function runWebGl2TransformFeedbackPass(
	gl: WebGL2RenderingContext,
	transformFeedback: WebGLTransformFeedback,
	vertexArray: WebGLVertexArrayObject,
	outputBuffer: WebGLBuffer,
	draw: () => void,
): void {
	gl.bindVertexArray(vertexArray);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
	gl.enable(gl.RASTERIZER_DISCARD);
	gl.beginTransformFeedback(gl.POINTS);
	draw();
	gl.endTransformFeedback();
	gl.disable(gl.RASTERIZER_DISCARD);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
	gl.bindVertexArray(null);
}

/** Creates a buffer and uploads the provided payload. */
export function createWebGl2Buffer(
	gl: WebGL2RenderingContext,
	target: number,
	usage: number,
	data: ArrayBufferView,
): WebGLBuffer {
	const buffer = gl.createBuffer();
	if (!buffer) {
		throw new Error('WebGL2 buffer allocation failed');
	}
	gl.bindBuffer(target, buffer);
	gl.bufferData(target, data, usage);
	gl.bindBuffer(target, null);
	return buffer;
}

/** Reads back one WebGL2 floating-point buffer into a typed array. */
export function readBackWebGl2Float32Buffer(
	gl: WebGL2RenderingContext,
	target: number,
	buffer: WebGLBuffer,
	elementCount: number,
): Float32Array {
	const result = new Float32Array(elementCount);
	gl.bindBuffer(target, buffer);
	gl.getBufferSubData(target, 0, result);
	gl.bindBuffer(target, null);
	return result;
}

/** Writes the shared dual-projection uniform block used by final display kernels. */
export function writeWebGl2ProjectionUniforms(
	gl: WebGL2RenderingContext,
	locations: {
		readonly projection: WebGLUniformLocation;
		readonly projectionSettingsStartA: WebGLUniformLocation;
		readonly projectionSettingsStartB: WebGLUniformLocation;
		readonly projectionSettingsEndA: WebGLUniformLocation;
		readonly projectionSettingsEndB: WebGLUniformLocation;
	},
	values: {
		readonly projectionInit: number;
		readonly projectionEnd: number;
		readonly projectionPercent: number;
		readonly globeRadius: number;
		readonly startSettings: ProjectionSettingsUniformInput;
		readonly endSettings: ProjectionSettingsUniformInput;
	},
): void {
	gl.uniform4f(
		locations.projection,
		values.projectionInit,
		values.projectionEnd,
		values.projectionPercent,
		values.globeRadius,
	);
	gl.uniform4f(
		locations.projectionSettingsStartA,
		values.startSettings.referenceLongitudeRadians,
		values.startSettings.referenceLatitudeRadians,
		values.startSettings.referenceHeightMeters,
		values.startSettings.standardParallel1Radians,
	);
	gl.uniform4f(
		locations.projectionSettingsStartB,
		values.startSettings.standardParallel2Radians,
		values.startSettings.zCoefficient,
		0,
		0,
	);
	gl.uniform4f(
		locations.projectionSettingsEndA,
		values.endSettings.referenceLongitudeRadians,
		values.endSettings.referenceLatitudeRadians,
		values.endSettings.referenceHeightMeters,
		values.endSettings.standardParallel1Radians,
	);
	gl.uniform4f(
		locations.projectionSettingsEndB,
		values.endSettings.standardParallel2Radians,
		values.endSettings.zCoefficient,
		0,
		0,
	);
}
