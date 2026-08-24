import type { ProjectionSettingsUniformInput } from '../shared/projection-uniforms';

/** Maps WebGL2 internal format constants to channel counts. */
function getChannelCount(_gl: WebGL2RenderingContext, internalFormat: number): number {
	switch (internalFormat) {
		case 0x812E: // R32F (33294)
		case 0x8236: // R32UI (33334)
			return 1;
		case 0x8230: // RG32F (33328)
		case 0x823C: // RG32UI (33340)
			return 2;
		case 0x8814: // RGBA32F (34836)
		case 0x8D70: // RGBA32UI (36208)
			return 4;
		default:
			return 4;
	}
}

/** Returns bytes per channel for a WebGL2 typed array type. */
function getBytesPerChannel(type: number): number {
	switch (type) {
		case 0x1406: // FLOAT
		case 0x1405: // UNSIGNED_INT
		case 0x1404: // UNSIGNED_SHORT
		case 0x1403: // UNSIGNED_BYTE
			return 4;
		case 0x1402: // SHORT
		case 0x1407: // HALF_FLOAT
			return 2;
		case 0x1401: // BYTE
			return 1;
		default:
			return 4;
	}
}


/** Canonical WebGL2 shader version directive. */
export const WEBGL2_SHADER_VERSION = '#version 300 es';

/** Canonical fullscreen vertex shader used by render-to-texture WebGL2 compute passes. */
export const WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_position;

void main() {
	gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

/** Texture sampler binding used by the WebGL2 passes. */
export interface WebGl2TextureSamplerBinding {
	readonly unit: number;
	readonly texture: WebGLTexture;
	readonly uniformLocation: WebGLUniformLocation;
}

/** Returns the canonical fullscreen quad vertex count for WebGL2 shells. */
export function getWebGl2QuadVertexCount(): number {
	return 6;
}

/** Concatenates shader source fragments into one compile-ready source string. */
export function composeWebGl2ShaderSource(...sources: readonly string[]): string {
	return sources.join('\n');
}

/** Removes a leading WebGL2 version directive from a shader fragment. */
export function stripWebGl2VersionDirective(source: string): string {
	return source.replace(/^\s*#version\s+300\s+es\s*/i, '');
}

/** Concatenates WebGL2 shader fragments and prefixes the canonical version directive once. */
export function composeWebGl2ShaderSourceWithVersion(...sources: readonly string[]): string {
	return composeWebGl2ShaderSource(WEBGL2_SHADER_VERSION, ...sources.map(stripWebGl2VersionDirective));
}

/** Concatenates WebGL2 shader fragments with the canonical version directive and a precision preamble. */
export function composeWebGl2FragmentShaderSource(...sources: readonly string[]): string {
	return composeWebGl2ShaderSource(
		WEBGL2_SHADER_VERSION,
		'precision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp usampler2D;\n',
		...sources.map(stripWebGl2VersionDirective),
	);
}

/** Verifies that a WebGL2 shader source starts with the canonical version directive and never repeats it. */
export function verifyWebGl2ShaderSource(source: string): void {
	const trimmed = source.trimStart();
	if (!trimmed.startsWith(WEBGL2_SHADER_VERSION)) {
		throw new Error('WebGL2 shader source must start with #version 300 es');
	}
	const versionMatches = trimmed.match(/#version\s+300\s+es/gi) ?? [];
	if (versionMatches.length !== 1) {
		throw new Error('WebGL2 shader source must contain exactly one #version 300 es directive');
	}
}

/** Compiles one WebGL2 shader and throws a readable error on failure. */
export function compileWebGl2Shader(
	gl: WebGL2RenderingContext,
	type: number,
	source: string,
): WebGLShader {
	verifyWebGl2ShaderSource(source);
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
	transformFeedbackMode: number = gl.SEPARATE_ATTRIBS,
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
		gl.transformFeedbackVaryings(program, [...transformFeedbackVaryings], transformFeedbackMode);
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

/** Reads back one WebGL2 unsigned-integer buffer into a typed array. */
export function readBackWebGl2Uint32Buffer(
	gl: WebGL2RenderingContext,
	target: number,
	buffer: WebGLBuffer,
	elementCount: number,
): Uint32Array {
	const result = new Uint32Array(elementCount);
	gl.bindBuffer(target, buffer);
	gl.getBufferSubData(target, 0, result);
	gl.bindBuffer(target, null);
	return result;
}

/** Binds a list of 2D textures to sampler uniforms. */
export function bindWebGl2TextureSamplers(
	gl: WebGL2RenderingContext,
	bindings: readonly WebGl2TextureSamplerBinding[],
): void {
	for (const binding of bindings) {
		gl.activeTexture(gl.TEXTURE0 + binding.unit);
		gl.bindTexture(gl.TEXTURE_2D, binding.texture);
		gl.uniform1i(binding.uniformLocation, binding.unit);
	}
}

/** Creates a floating-point 2D texture with nearest filtering and clamp-to-edge wrap. */
export function createWebGl2FloatTexture2D(
	gl: WebGL2RenderingContext,
	internalFormat: number,
	format: number,
	width: number,
	height: number,
	data: Float32Array,
): WebGLTexture {
	return createWebGl2Texture2D(gl, internalFormat, width, height, format, gl.FLOAT, data);
}

/** Creates an unsigned integer 2D texture with nearest filtering and clamp-to-edge wrap. */
export function createWebGl2UintTexture2D(
	gl: WebGL2RenderingContext,
	internalFormat: number,
	format: number,
	width: number,
	height: number,
	data: Uint32Array,
): WebGLTexture {
	return createWebGl2Texture2D(gl, internalFormat, width, height, format, gl.UNSIGNED_INT, data);
}

/** Creates a 2D texture and uploads the provided payload. */
export function createWebGl2Texture2D(
	gl: WebGL2RenderingContext,
	internalFormat: number,
	width: number,
	height: number,
	format: number,
	type: number,
	data: ArrayBufferView,
): WebGLTexture {
	const savedActiveUnit = gl.getParameter(gl.ACTIVE_TEXTURE);
	const texture = gl.createTexture();
	if (!texture) {
		throw new Error('WebGL2 texture allocation failed');
	}
	gl.activeTexture(gl.TEXTURE7);
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
	gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
	gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
	gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
	gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	const channelCount = getChannelCount(gl, internalFormat);
	const bytesPerChannel = getBytesPerChannel(type);
	const actualBytes = data ? data.byteLength : 0;
	const expectedBytes = width * height * channelCount * bytesPerChannel;
	if (actualBytes > 0 && actualBytes !== expectedBytes) {
		const stack = new Error().stack?.split('\n').slice(2, 5).join(' | ') ?? '(no stack)';
		console.warn(`[createWebGl2Texture2D] size mismatch: expected ${expectedBytes} bytes, got ${actualBytes} (w=${width} h=${height} ch=${channelCount} bpc=${bytesPerChannel}) — ${stack}`);
	}
	gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, data);
	gl.bindTexture(gl.TEXTURE_2D, null);
	gl.activeTexture(savedActiveUnit);
	return texture;
}

/** Creates a TEXTURE_BUFFER from a WebGLBuffer for 1D texel fetch. */
export function createWebGl2TextureBuffer(
	gl: WebGL2RenderingContext,
	internalFormat: number,
	buffer: WebGLBuffer,
	byteLength: number,
): WebGLTexture {
	const texture = gl.createTexture();
	if (!texture) {
		throw new Error('WebGL2 texture buffer allocation failed');
	}
	const glAny = gl as any;
	glAny.bindTexture(glAny.TEXTURE_BUFFER, texture);
	glAny.texBuffer(glAny.TEXTURE_BUFFER, internalFormat, buffer);
	glAny.bindTexture(glAny.TEXTURE_BUFFER, null);
	(texture as WebGLTexture & { __byteLength?: number }).__byteLength = byteLength;
	return texture;
}

/** Creates a framebuffer attached to the provided texture. */
export function createWebGl2FramebufferForTexture(
	gl: WebGL2RenderingContext,
	texture: WebGLTexture,
): WebGLFramebuffer {
	return createWebGl2FramebufferForTextures(gl, [texture]);
}

/** Creates a framebuffer attached to the provided textures and configures MRT draw buffers. */
export function createWebGl2FramebufferForTextures(
	gl: WebGL2RenderingContext,
	textures: readonly WebGLTexture[],
): WebGLFramebuffer {
	const framebuffer = gl.createFramebuffer();
	if (!framebuffer) {
		throw new Error('WebGL2 framebuffer allocation failed');
	}
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	for (let index = 0; index < textures.length; index += 1) {
		const texture = textures[index];
		if (!texture) {
			continue;
		}
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0 + index,
			gl.TEXTURE_2D,
			texture,
			0,
		);
	}
	gl.drawBuffers(textures.map((_, index) => gl.COLOR_ATTACHMENT0 + index));
	const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	if (status !== gl.FRAMEBUFFER_COMPLETE) {
		gl.deleteFramebuffer(framebuffer);
		throw new Error(`WebGL2 framebuffer incomplete: 0x${status.toString(16)}`);
	}
	return framebuffer;
}

/** Reads back a float RGBA texture attached to a framebuffer. */
export function readBackWebGl2Float32Texture(
	gl: WebGL2RenderingContext,
	framebuffer: WebGLFramebuffer,
	attachmentIndex: number,
	width: number,
	height: number,
): Float32Array {
	const result = new Float32Array(width * height * 4);
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	gl.readBuffer(gl.COLOR_ATTACHMENT0 + attachmentIndex);
	gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, result);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	return result;
}

/** Reads back a float RG texture attached to a framebuffer (two channels per texel). */
export function readBackWebGl2Float32TextureRG(
	gl: WebGL2RenderingContext,
	framebuffer: WebGLFramebuffer,
	attachmentIndex: number,
	width: number,
	height: number,
): Float32Array {
	const result = new Float32Array(width * height * 2);
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	gl.readBuffer(gl.COLOR_ATTACHMENT0 + attachmentIndex);
	gl.readPixels(0, 0, width, height, gl.RG, gl.FLOAT, result);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	return result;
}

/** Reads back a float R texture attached to a framebuffer (one channel per texel). */
export function readBackWebGl2Float32TextureR(
	gl: WebGL2RenderingContext,
	framebuffer: WebGLFramebuffer,
	attachmentIndex: number,
	width: number,
	height: number,
): Float32Array {
	const result = new Float32Array(width * height);
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	gl.readBuffer(gl.COLOR_ATTACHMENT0 + attachmentIndex);
	gl.readPixels(0, 0, width, height, gl.RED, gl.FLOAT, result);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	return result;
}

/** Reads back an unsigned-integer R texture attached to a framebuffer (one channel per texel). */
export function readBackWebGl2Uint32Texture(
	gl: WebGL2RenderingContext,
	framebuffer: WebGLFramebuffer,
	attachmentIndex: number,
	width: number,
	height: number,
): Uint32Array {
	const result = new Uint32Array(width * height);
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	gl.readBuffer(gl.COLOR_ATTACHMENT0 + attachmentIndex);
	gl.readPixels(0, 0, width, height, gl.RED_INTEGER, gl.UNSIGNED_INT, result);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	return result;
}

/** Creates a screen-aligned quad buffer used by render-to-texture compute passes. */
export function createWebGl2FullscreenQuadBuffer(gl: WebGL2RenderingContext): WebGLBuffer {
	return createWebGl2Buffer(
		gl,
		gl.ARRAY_BUFFER,
		gl.STATIC_DRAW,
		new Float32Array([
			-1, -1,
			1, -1,
			-1, 1,
			-1, 1,
			1, -1,
			1, 1,
		]),
	);
}

/** Ensures the WebGL2 context can render to unsigned-integer color attachments. */
export function ensureWebGl2IntegerRenderTargets(gl: WebGL2RenderingContext): void {
	if (!gl.getExtension('EXT_color_buffer_integer')) {
		throw new Error('WebGL2 integer render targets unavailable: EXT_color_buffer_integer is missing');
	}
}

/** Ensures the WebGL2 context can render to floating-point color attachments. */
export function ensureWebGl2FloatRenderTargets(gl: WebGL2RenderingContext): void {
	if (!gl.getExtension('EXT_color_buffer_float')) {
		throw new Error('WebGL2 float render targets unavailable: EXT_color_buffer_float is missing');
	}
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
