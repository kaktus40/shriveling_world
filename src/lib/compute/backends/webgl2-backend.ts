import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { CountryRenderPreGeometry } from '$lib/domain/geography';
import { WebGLDataBuffer } from '@babylonjs/core/Meshes/WebGL/webGLDataBuffer';
import type {
	CountryComputeKernel,
	FinalCountriesDispatchInput,
	FinalCountriesDispatchResult,
	PreparedCountryContext,
} from './compute-backend';
import {
	buildCountryUniformBlock,
	buildCountryVertexPayload,
	flattenCountryIndices,
	flattenCountryUvs,
} from '$lib/compute/shared/final-country-geometry';
import {
	createWebGl2Program,
	createWebGl2Texture2D,
	composeWebGl2ShaderSourceWithVersion,
	stripWebGl2VersionDirective,
} from '$lib/compute/webgl2/pass-utils';
import projectionWebGl2ShaderSource from '$lib/compute/kernels/shared/projection/webgl2.glsl?raw';
import finalCountriesVertexWebGl2 from '$lib/compute/kernels/final-countries/webgl2.vert?raw';

// ── Internal context ──────────────────────────────────────────────────────

interface WebGl2CountryResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly inputTexture: WebGLTexture;
	readonly outputBuffer: WebGLBuffer;
	readonly uniformLocations: WebGl2UniformLocations;
}

interface WebGl2UniformLocations {
	readonly inputVertices: WebGLUniformLocation | null;
	readonly uniforms: WebGLUniformLocation | null;
	readonly projection: WebGLUniformLocation | null;
	readonly projectionSettingsStartA: WebGLUniformLocation | null;
	readonly projectionSettingsStartB: WebGLUniformLocation | null;
	readonly projectionSettingsEndA: WebGLUniformLocation | null;
	readonly projectionSettingsEndB: WebGLUniformLocation | null;
}

export interface WebGl2CountryContext extends PreparedCountryContext {
	readonly resources: WebGl2CountryResources;
}

// ── Backend ───────────────────────────────────────────────────────────────

const TF_MINIMAL_FRAGMENT = `#version 300 es\nprecision highp float;\nvoid main() { discard; }`;

export class WebGl2ComputeBackend implements CountryComputeKernel {
	readonly profile = 'webgl2' as const;

	constructor(
		private readonly engine: AbstractEngine,
		private readonly gl: WebGL2RenderingContext,
	) {}

	disposeResources(): void {
		// No shared shader cache yet; the per-context resources are owned by prepare/dispose.
	}

	getEngine(): AbstractEngine {
		return this.engine;
	}

	getGl(): WebGL2RenderingContext {
		return this.gl;
	}

	// ── CountryComputeKernel implementation ────────────────────────────────

	prepare(geometries: readonly CountryRenderPreGeometry[]): WebGl2CountryContext | null {
		const gl = this.gl;
		const vertexPayload = buildCountryVertexPayload(geometries);
		const vertexCount = vertexPayload.length / 4;
		if (vertexCount === 0) {
			return null;
		}

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			projectionWebGl2ShaderSource,
			stripWebGl2VersionDirective(finalCountriesVertexWebGl2),
		);

		const program = createWebGl2Program(
			gl,
			vertexSource,
			TF_MINIMAL_FRAGMENT,
			['outProjected'],
		);

		const inputTexture = createWebGl2Texture2D(
			gl,
			gl.RGBA32F,
			vertexCount,
			1,
			gl.RGBA,
			gl.FLOAT,
			vertexPayload,
		);

		const outputBuffer = this.createBuffer(vertexCount * 3 * Float32Array.BYTES_PER_ELEMENT);

		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create transform feedback object');

		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create vertex array object');

		const resources: WebGl2CountryResources = {
			program,
			transformFeedback,
			vertexArray,
			inputTexture,
			outputBuffer,
			uniformLocations: this.getUniformLocations(program),
		};

		return {
			vertexCount,
			resources,
			cachedCountryTriangleIndices: flattenCountryIndices(geometries),
			cachedCountryUvCoordinates: flattenCountryUvs(geometries),
		};
	}

	dispose(context: PreparedCountryContext): void {
		const ctx = context as WebGl2CountryContext;
		const r = ctx.resources;
		this.gl.deleteTransformFeedback(r.transformFeedback);
		this.gl.deleteVertexArray(r.vertexArray);
		this.gl.deleteBuffer(r.outputBuffer);
		this.gl.deleteTexture(r.inputTexture);
		this.gl.deleteProgram(r.program);
	}

	async dispatch(
		context: PreparedCountryContext,
		input: FinalCountriesDispatchInput,
	): Promise<FinalCountriesDispatchResult> {
		const ctx = context as WebGl2CountryContext;
		const gl = this.gl;
		const r = ctx.resources;
		const loc = r.uniformLocations;

		// Save GL state that we will modify
		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedActiveTexture = gl.getParameter(gl.ACTIVE_TEXTURE);
		const savedTexture2D = gl.getParameter(gl.TEXTURE_BINDING_2D);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

		gl.bindVertexArray(r.vertexArray);
		gl.useProgram(r.program);

		const uniforms = buildCountryUniformBlock(input);
		gl.uniform4fv(loc.uniforms, uniforms.subarray(0, 4));
		gl.uniform4fv(loc.projection, uniforms.subarray(4, 8));
		gl.uniform4fv(loc.projectionSettingsStartA, uniforms.subarray(8, 12));
		gl.uniform4fv(loc.projectionSettingsStartB, uniforms.subarray(12, 16));
		gl.uniform4fv(loc.projectionSettingsEndA, uniforms.subarray(16, 20));
		gl.uniform4fv(loc.projectionSettingsEndB, uniforms.subarray(20, 24));

		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, r.inputTexture);
		gl.uniform1i(loc.inputVertices, 0);

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, r.transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, r.outputBuffer);
		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, ctx.vertexCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);

		// Restore GL state for Babylon
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
		gl.bindTexture(gl.TEXTURE_2D, savedTexture2D as WebGLTexture | null);
		gl.activeTexture(savedActiveTexture as number);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

		return {
			kind: 'native',
			bindableBuffer: {
				kind: 'native',
				dataBuffer: new WebGLDataBuffer(r.outputBuffer),
				vertexCount: ctx.vertexCount * 3,
			},
		};
	}

	// ── Private helpers ───────────────────────────────────────────────────

	private createBuffer(byteLength: number): WebGLBuffer {
		const buf = this.gl.createBuffer();
		if (!buf) throw new Error('WebGL2: failed to create buffer');
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, buf);
		this.gl.bufferData(this.gl.ARRAY_BUFFER, byteLength, this.gl.DYNAMIC_DRAW);
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, null);
		return buf;
	}

	private getUniformLocations(program: WebGLProgram): WebGl2UniformLocations {
		const gl = this.gl;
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
}
