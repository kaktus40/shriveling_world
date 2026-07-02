import { APP_COUNTRY_EXTRUSION_LIMIT_METERS } from '$lib/application/app/geometry';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import {
	flattenCountryIndices,
	flattenCountryUvs,
	projectionModeToIndex,
} from '../../../shared/final-country-geometry';
import {
	toProjectionSettingsUniformInput,
	packProjectionDualSettingsUniformBlock,
} from '../../../shared/projection-uniforms';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import type { ProjectionSettings } from '$lib/application/app/projection';
import type { WebGl2ComputeBackend } from '$lib/compute/backends/webgl2-backend';
import { createWebGl2Texture2D, readBackWebGl2Float32Buffer, composeWebGl2ShaderSourceWithVersion, stripWebGl2VersionDirective } from '$lib/compute/webgl2/pass-utils';
import projectionWebGl2ShaderSource from '../../../kernels/shared/projection/webgl2.glsl?raw';
import finalCountriesVertexWebGl2 from '../../../kernels/final-countries/webgl2.vert?raw';
import type {
	WebGl2FinalCountriesContext,
	WebGl2FinalCountriesDispatchInput,
	WebGl2FinalCountriesPassResult,
	WebGl2FinalCountriesUniformLocations,
} from './buffers';

const TF_MINIMAL_FRAGMENT = `#version 300 es\nprecision highp float;\nvoid main() { discard; }`;

const COUNTRY_UNIFORM_FLOAT_COUNT = 24;

function buildVertexTexturePayload(
	countryGeometries: readonly CountryRenderPreGeometry[],
): Float32Array {
	const totalVertices = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length / 3, 0);
	const payload = new Float32Array(totalVertices * 4);
	let offset = 0;
	for (const geometry of countryGeometries) {
		const vertexCount = geometry.vertices.length / 3;
		const bottomVertexCount = geometry.bottomVertexCount;
		for (let index = 0; index < vertexCount; index += 1) {
			const base = index * 3;
			payload[offset++] = geometry.vertices[base] ?? 0;
			payload[offset++] = geometry.vertices[base + 1] ?? 0;
			payload[offset++] = geometry.vertices[base + 2] ?? 0;
			payload[offset++] = index >= bottomVertexCount ? 1 : 0;
		}
	}
	return payload;
}

function buildCountryUniformBlock(input: WebGl2FinalCountriesDispatchInput): Float32Array {
	const totalVertices = input.countryGeometries.reduce(
		(sum, geometry) => sum + geometry.vertices.length / 3,
		0,
	);
	const extrusionHeightMeters =
		APP_COUNTRY_EXTRUSION_LIMIT_METERS * (Math.max(0, Math.min(100, input.extrusionPercent)) / 100);
	const projectionStartSettings: ProjectionSettings = input.projectionStartSettings;
	const projectionEndSettings: ProjectionSettings = input.projectionEndSettings;
	return packProjectionDualSettingsUniformBlock(
		[totalVertices, EARTH_RADIUS_METERS, extrusionHeightMeters, projectionStartSettings.globeRadius],
		{
			projectionInit: projectionModeToIndex(input.projectionStart),
			projectionEnd: projectionModeToIndex(input.projectionEnd),
			projectionPercent: input.projectionPercent,
			globeRadius: projectionStartSettings.globeRadius,
		},
		{
			start: toProjectionSettingsUniformInput(projectionStartSettings),
			end: toProjectionSettingsUniformInput(projectionEndSettings),
		},
	);
}

/**
 * Allocates persistent WebGL2 TF resources for the final-country kernel.
 * Returns null when the dataset has no vertices.
 */
export function prepareWebGl2FinalCountriesContext(
	backend: WebGl2ComputeBackend,
	countryGeometries: readonly CountryRenderPreGeometry[],
): WebGl2FinalCountriesContext | null {
	const gl = backend.getGl();
	const totalVertices = countryGeometries.reduce((sum, geometry) => sum + geometry.vertices.length / 3, 0);
	if (totalVertices === 0) {
		return null;
	}

	const vertexPayload = buildVertexTexturePayload(countryGeometries);
	const vertexSource = composeWebGl2ShaderSourceWithVersion(
		projectionWebGl2ShaderSource,
		stripWebGl2VersionDirective(finalCountriesVertexWebGl2),
	);
	const program = backend.createTransformFeedbackProgram({
		name: 'final-countries-tf',
		vertexSource,
		fragmentSource: TF_MINIMAL_FRAGMENT,
		varyings: ['outProjected'],
	});

	const inputTexture = createWebGl2Texture2D(
		gl,
		gl.RGBA32F,
		totalVertices,
		1,
		gl.RGBA,
		gl.FLOAT,
		vertexPayload,
	);

	const outputBuffer = backend.createTransformFeedbackBuffer(
		totalVertices * 3 * Float32Array.BYTES_PER_ELEMENT,
		'final-countries-output',
	);

	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) {
		throw new Error('WebGL2: failed to create transform feedback object');
	}

	const vertexArray = gl.createVertexArray();
	if (!vertexArray) {
		throw new Error('WebGL2: failed to create vertex array object');
	}

	const uniformLocations = getUniformLocations(gl, program);

	return {
		backend,
		gl,
		program,
		transformFeedback,
		vertexArray,
		inputTexture,
		outputBuffer,
		vertexCount: totalVertices,
		countryGeometries,
		cachedCountryTriangleIndices: flattenCountryIndices(countryGeometries),
		cachedCountryUvCoordinates: flattenCountryUvs(countryGeometries),
		uniformLocations,
	};
}

function getUniformLocations(
	gl: WebGL2RenderingContext,
	program: WebGLProgram,
): WebGl2FinalCountriesUniformLocations {
	return {
		inputVertices: gl.getUniformLocation(program, 'u_inputVertices'),
		uniforms: gl.getUniformLocation(program, 'u_uniforms'),
		projection: gl.getUniformLocation(program, 'u_projection'),
		projectionSettingsStartA: gl.getUniformLocation(program, 'u_projection_settings_start_a'),
		projectionSettingsStartB: gl.getUniformLocation(program, 'u_projection_settings_start_b'),
		projectionSettingsEndA: gl.getUniformLocation(program, 'u_projection_settings_end_a'),
		projectionSettingsEndB: gl.getUniformLocation(program, 'u_projection_settings_end_b'),
	};
}

/** Releases all WebGL2 TF resources. */
export function disposeWebGl2FinalCountriesContext(context: WebGl2FinalCountriesContext | null): void {
	if (!context) {
		return;
	}
	const gl = context.gl;
	gl.deleteTransformFeedback(context.transformFeedback);
	gl.deleteVertexArray(context.vertexArray);
	gl.deleteBuffer(context.outputBuffer);
	gl.deleteTexture(context.inputTexture);
	gl.deleteProgram(context.program);
}

/**
 * Writes the projection uniforms and dispatches the TF pass.
 * Returns a BindableBuffer for direct mesh binding. No CPU readback.
 */
export async function runWebGl2FinalCountriesPass(
	context: WebGl2FinalCountriesContext,
	input: WebGl2FinalCountriesDispatchInput,
): Promise<WebGl2FinalCountriesPassResult> {
	const gl = context.gl;
	const program = context.program;
	const loc = context.uniformLocations;

	// Save GL state that we will modify
	const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
	const savedActiveTexture = gl.getParameter(gl.ACTIVE_TEXTURE);
	const savedTexture2D = gl.getParameter(gl.TEXTURE_BINDING_2D);
	const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
	const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

	// Bind our persistent VAO for the TF pass
	gl.bindVertexArray(context.vertexArray);

	gl.useProgram(program);

	// Write uniforms from packed block
	const uniforms = buildCountryUniformBlock(input);
	gl.uniform4fv(loc.uniforms, uniforms.subarray(0, 4));
	gl.uniform4fv(loc.projection, uniforms.subarray(4, 8));

	gl.uniform4fv(loc.projectionSettingsStartA, uniforms.subarray(8, 12));
	gl.uniform4fv(loc.projectionSettingsStartB, uniforms.subarray(12, 16));
	gl.uniform4fv(loc.projectionSettingsEndA, uniforms.subarray(16, 20));
	gl.uniform4fv(loc.projectionSettingsEndB, uniforms.subarray(20, 24));

	// Bind input texture
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, context.inputTexture);
	gl.uniform1i(loc.inputVertices, 0);

	// Bind output buffer as TF destination
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, context.transformFeedback);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, context.outputBuffer);

	// Disable rasterization — we only need TF output
	gl.enable(gl.RASTERIZER_DISCARD);

	gl.beginTransformFeedback(gl.POINTS);
	gl.drawArrays(gl.POINTS, 0, context.vertexCount);
	gl.endTransformFeedback();

	gl.disable(gl.RASTERIZER_DISCARD);

	// Restore GL state for Babylon (only what Babylon manages itself)
	// Do NOT restore ARRAY_BUFFER / ELEMENT_ARRAY_BUFFER — Babylon rebinds these
	// before each draw call, and saved references may be stale (deleted objects).
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
	gl.bindTexture(gl.TEXTURE_2D, savedTexture2D as WebGLTexture | null);
	gl.activeTexture(savedActiveTexture as number);
	gl.useProgram(savedProgram as WebGLProgram | null);
	gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

	// Read back TF output to Float32Array — used by the proven CPU-readback mesh path.
	// Avoids WebGLDataBuffer/Babylon reference-counting incompatibility.
	const positions = readBackWebGl2Float32Buffer(
		gl,
		gl.ARRAY_BUFFER,
		context.outputBuffer,
		context.vertexCount * 3,
	);

	return { positions };
}
