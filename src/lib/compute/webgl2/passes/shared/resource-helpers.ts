/** Shared WebGL2 texture packing helpers for pass-local resource builders. */
export interface GlVertexAttribBinding {
	readonly index: number;
	readonly buffer: WebGLBuffer;
	readonly size: number;
	readonly type: number;
	readonly normalized?: boolean;
	readonly strideBytes?: number;
	readonly offsetBytes?: number;
	readonly divisor?: number;
}

/** Canonical WebGL2 projection uniform locations used by the final geometry passes. */
export interface GlProjectionUniformLocations {
	readonly projection: WebGLUniformLocation;
	readonly projectionSettingsStartA: WebGLUniformLocation;
	readonly projectionSettingsStartB: WebGLUniformLocation;
	readonly projectionSettingsEndA: WebGLUniformLocation;
	readonly projectionSettingsEndB: WebGLUniformLocation;
}

/** Canonical WebGL2 projection settings block used by the final geometry passes. */
export interface GlProjectionSettingsUniformValues {
	readonly referenceLongitudeRadians: number;
	readonly referenceLatitudeRadians: number;
	readonly referenceHeightMeters: number;
	readonly standardParallel1Radians: number;
	readonly standardParallel2Radians: number;
	readonly zCoefficient: number;
}

/** Canonical WebGL2 projection values used by the final geometry passes. */
export interface GlProjectionUniformValues {
	readonly projectionInit: number;
	readonly projectionEnd: number;
	readonly projectionPercent: number;
	readonly globeRadius: number;
	readonly startSettings: GlProjectionSettingsUniformValues;
	readonly endSettings: GlProjectionSettingsUniformValues;
}

/** Transform feedback target binding used by the WebGL2 passes. */
export interface GlTransformFeedbackTarget {
	readonly index: number;
	readonly buffer: WebGLBuffer | null;
}

/** Configures a VAO with a list of ARRAY_BUFFER vertex attribute bindings. */
export function configureGlVertexArray(
	gl: WebGL2RenderingContext,
	vertexArray: WebGLVertexArrayObject,
	bindings: readonly GlVertexAttribBinding[],
): void {
	gl.bindVertexArray(vertexArray);
	for (const binding of bindings) {
		gl.bindBuffer(gl.ARRAY_BUFFER, binding.buffer);
		gl.enableVertexAttribArray(binding.index);
		gl.vertexAttribPointer(
			binding.index,
			binding.size,
			binding.type,
			binding.normalized ?? false,
			binding.strideBytes ?? 0,
			binding.offsetBytes ?? 0,
		);
		gl.vertexAttribDivisor?.(binding.index, binding.divisor ?? 0);
	}
	gl.bindBuffer(gl.ARRAY_BUFFER, null);
	gl.bindVertexArray(null);
}

/** Binds or clears one list of transform-feedback buffers. */
export function configureGlTransformFeedbackTargets(
	gl: WebGL2RenderingContext,
	targets: readonly GlTransformFeedbackTarget[],
): void {
	for (const target of targets) {
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, target.index, target.buffer);
	}
}

/** Clears one list of transform-feedback buffer slots. */
export function clearGlTransformFeedbackTargets(
	gl: WebGL2RenderingContext,
	targets: readonly GlTransformFeedbackTarget[],
): void {
	for (const target of targets) {
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, target.index, null);
	}
}

/** Runs one transform-feedback draw with the canonical WebGL2 state transitions. */
export function runGlTransformFeedbackPass(
	gl: WebGL2RenderingContext,
	transformFeedback: WebGLTransformFeedback,
	vertexArray: WebGLVertexArrayObject,
	targets: readonly GlTransformFeedbackTarget[],
	draw: () => void,
): void {
	gl.bindVertexArray(vertexArray);
	configureGlTransformFeedbackTargets(gl, targets);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
	gl.enable(gl.RASTERIZER_DISCARD);
	gl.beginTransformFeedback(gl.POINTS);
	draw();
	gl.endTransformFeedback();
	gl.disable(gl.RASTERIZER_DISCARD);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
	clearGlTransformFeedbackTargets(gl, targets);
	gl.bindVertexArray(null);
}

/** Writes the canonical projection transition uniforms used by the WebGL2 geometry passes. */
export function writeGlProjectionUniforms(
	gl: WebGL2RenderingContext,
	locations: GlProjectionUniformLocations,
	values: GlProjectionUniformValues,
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

/** Creates a floating-point 2D texture with nearest filtering and clamp-to-edge wrap. */
export function createFloatTexture2D(
	gl: WebGL2RenderingContext,
	internalFormat: number,
	format: number,
	width: number,
	height: number,
	data: Float32Array,
): WebGLTexture {
	return createTexture2D(gl, internalFormat, width, height, format, gl.FLOAT, data);
}

/** Creates an integer 2D texture with nearest filtering and clamp-to-edge wrap. */
export function createIntTexture2D(
	gl: WebGL2RenderingContext,
	internalFormat: number,
	format: number,
	type: number,
	width: number,
	height: number,
	data: ArrayBufferView,
): WebGLTexture {
	return createTexture2D(gl, internalFormat, width, height, format, type, data);
}

/** Creates a 2D texture and uploads the provided packed data. */
export function createTexture2D(
	gl: WebGL2RenderingContext,
	internalFormat: number,
	width: number,
	height: number,
	format: number,
	type: number,
	data: ArrayBufferView,
): WebGLTexture {
	const texture = gl.createTexture();
	if (!texture) {
		throw new Error('WebGL2 texture creation failed');
	}
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, data);
	gl.bindTexture(gl.TEXTURE_2D, null);
	return texture;
}

/** Packs one scalar per pixel into an RGBA float texture payload. */
export function packScalarsAsRgba(values: Float32Array): Float32Array {
	const packed = new Float32Array(values.length * 4);
	for (let index = 0; index < values.length; index += 1) {
		packed[index * 4] = values[index];
	}
	return packed;
}

/** Packs one scalar per pixel into an RGBA unsigned integer texture payload. */
export function packScalarsAsUintRgba(values: Uint32Array): Uint32Array {
	const packed = new Uint32Array(values.length * 4);
	for (let index = 0; index < values.length; index += 1) {
		packed[index * 4] = values[index];
	}
	return packed;
}
