import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { ConeGpuEngine, ConeGpuOutput } from './cone-compute-backend';
import type { ConeFinalizationInputUniforms } from '../shared/final-cone-geometry';
import {
	computeFinalConeGeometryByteLength,
	buildConeFinalUniformBlock,
} from '../shared/final-cone-geometry';
import {
	createWebGl2Program,
	readBackWebGl2Float32Buffer,
	composeWebGl2ShaderSourceWithVersion,
	stripWebGl2VersionDirective,
} from '$lib/compute/webgl2/pass-utils';
import finalConesVertexWebGl2 from '$lib/compute/kernels/final-cones/webgl2.vert?raw';

const TF_MINIMAL_FRAGMENT = `#version 300 es\nprecision highp float;\nvoid main() { discard; }`;

const TWO_PI = 6.283185307179586;
const PI = 3.141592653589793;

function ecefToUv(x: number, y: number, z: number): [number, number] {
	const radius = Math.sqrt(x * x + y * y + z * z);
	if (radius <= 0) return [0.5, 0.5];
	const longitude = Math.atan2(-y, x);
	const latitude = Math.asin(Math.max(-1, Math.min(1, z / radius)));
	return [longitude / TWO_PI + 0.5, latitude / PI + 0.5];
}

interface WebGl2FinalConesResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly geometryOutputBuffer: WebGLBuffer;
	readonly rimUvsBuffer: WebGLBuffer;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly citySummitsEcef: Float32Array;
	cityCount: number;
	azimuthSampleCount: number;
}

export class WebGl2ConeGpuEngine implements ConeGpuEngine {
	readonly profile = 'webgl2' as const;

	private resources: WebGl2FinalConesResources | null = null;

	constructor(
		private readonly engine: AbstractEngine,
		private readonly gl: WebGL2RenderingContext,
	) {}

	async prepareFinalCones(
		cityCount: number,
		azimuthSampleCount: number,
		ciseledRimEcef: Float32Array,
		rawRimEcef: Float32Array,
		cityMatrices: Float32Array,
	): Promise<void> {
		this.dispose();
		const gl = this.gl;
		const rayCount = cityCount * azimuthSampleCount;

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			stripWebGl2VersionDirective(finalConesVertexWebGl2),
		);

		const program = createWebGl2Program(
			gl,
			vertexSource,
			TF_MINIMAL_FRAGMENT,
			['outGeometry', 'outRimUv'],
		);

		// Upload rim data as vertex attributes (avoids MAX_TEXTURE_SIZE limits)
		const ciseledRimBuffer = gl.createBuffer();
		if (!ciseledRimBuffer) throw new Error('failed to create ciseled rim buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, ciseledRimBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, ciseledRimEcef, gl.STATIC_DRAW);

		const rawRimBuffer = gl.createBuffer();
		if (!rawRimBuffer) throw new Error('failed to create raw rim buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, rawRimBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, rawRimEcef, gl.STATIC_DRAW);
		gl.bindBuffer(gl.ARRAY_BUFFER, null);

		const geometryByteLength = computeFinalConeGeometryByteLength(cityCount, azimuthSampleCount);

		// Extract summit ECEF from city matrices (translation column = indices 12,13,14)
		const citySummitsEcef = new Float32Array(cityCount * 3);
		for (let i = 0; i < cityCount; i++) {
			const base = i * 16;
			citySummitsEcef[i * 3] = cityMatrices[base + 12];
			citySummitsEcef[i * 3 + 1] = cityMatrices[base + 13];
			citySummitsEcef[i * 3 + 2] = cityMatrices[base + 14];
		}

		// TF output 0: geometry (vec4 per ray)
		const geometryOutputBuffer = this.createBuffer(geometryByteLength);
		// TF output 1: rim UVs (vec2 per ray)
		const rimUvsByteLength = cityCount * azimuthSampleCount * 2 * Float32Array.BYTES_PER_ELEMENT;
		const rimUvsBuffer = this.createBuffer(rimUvsByteLength);

		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create TF object');

		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, ciseledRimBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, rawRimBuffer);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, null);
		gl.bindVertexArray(null);

		const uniformLocations = this.getUniformLocations(program);

		this.resources = {
			program,
			transformFeedback,
			vertexArray,
			geometryOutputBuffer,
			rimUvsBuffer,
			citySummitsEcef,
			uniformLocations,
			cityCount,
			azimuthSampleCount,
		};
	}

	async dispatchFinalCones(
		restrictionMode: number,
		uniforms: ConeFinalizationInputUniforms,
	): Promise<ConeGpuOutput> {
		const r = this.resources;
		if (!r) throw new Error('Cone GPU engine not prepared');
		const gl = this.gl;

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);
		const savedArrayBuffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING);

		const rayCount = r.cityCount * r.azimuthSampleCount;

		// Bind TF object first so buffer bindings are stored in it
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, r.transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, r.geometryOutputBuffer);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, r.rimUvsBuffer);

		gl.bindVertexArray(r.vertexArray);
		gl.useProgram(r.program);

		const loc = r.uniformLocations;
		const block = buildConeFinalUniformBlock(uniforms);

		gl.uniform4fv(loc.uniforms, block.subarray(0, 4));
		gl.uniform4fv(loc.projection, block.subarray(4, 8));
		gl.uniform4fv(loc.projection_settings_start_a, block.subarray(8, 12));
		gl.uniform4fv(loc.projection_settings_start_b, block.subarray(12, 16));
		gl.uniform4fv(loc.projection_settings_end_a, block.subarray(16, 20));
		gl.uniform4fv(loc.projection_settings_end_b, block.subarray(20, 24));

		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, rayCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);

		// Restore state (unbind buffers before unbinding TF object)
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, null);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
		gl.bindBuffer(gl.ARRAY_BUFFER, savedArrayBuffer as WebGLBuffer | null);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

		// Read back geometry (vec4 per ray)
		const geometryData = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.geometryOutputBuffer,
			r.cityCount * r.azimuthSampleCount * 4,
		);

		// Compute UVs on CPU from GPU geometry output
		const fullUvs = new Float32Array(r.cityCount * (r.azimuthSampleCount + 1) * 2);
		const invScale = 1 / 3.092569184552592e-7;
		for (let ci = 0; ci < r.cityCount; ci++) {
			const [apexU, apexV] = ecefToUv(
				r.citySummitsEcef[ci * 3],
				r.citySummitsEcef[ci * 3 + 1],
				r.citySummitsEcef[ci * 3 + 2],
			);
			const apexUvOffset = ci * (r.azimuthSampleCount + 1) * 2;
			fullUvs[apexUvOffset] = apexU;
			fullUvs[apexUvOffset + 1] = apexV;

			for (let si = 0; si < r.azimuthSampleCount; si++) {
				const go = (ci * r.azimuthSampleCount + si) * 4;
				const [rimU, rimV] = ecefToUv(
					geometryData[go] * invScale,
					geometryData[go + 1] * invScale,
					geometryData[go + 2] * invScale,
				);
				const destOffset = apexUvOffset + (si + 1) * 2;
				fullUvs[destOffset] = rimU;
				fullUvs[destOffset + 1] = rimV;
			}
		}

		return { finalConeGeometry: geometryData, finalConeUvs: fullUvs };
	}

	dispose(): void {
		if (!this.resources) return;
		const r = this.resources;
		const gl = this.gl;
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.geometryOutputBuffer);
		gl.deleteBuffer(r.rimUvsBuffer);
		gl.deleteProgram(r.program);
		this.resources = null;
	}

	private createBuffer(byteLength: number): WebGLBuffer {
		const buf = this.gl.createBuffer();
		if (!buf) throw new Error('WebGL2: failed to create buffer');
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, buf);
		this.gl.bufferData(this.gl.ARRAY_BUFFER, byteLength, this.gl.DYNAMIC_DRAW);
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, null);
		return buf;
	}

	private getUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
		const gl = this.gl;
		return {
			uniforms: gl.getUniformLocation(program, 'u_uniforms'),
			projection: gl.getUniformLocation(program, 'u_projection'),
			projection_settings_start_a: gl.getUniformLocation(program, 'u_projection_settings_start_a'),
			projection_settings_start_b: gl.getUniformLocation(program, 'u_projection_settings_start_b'),
			projection_settings_end_a: gl.getUniformLocation(program, 'u_projection_settings_end_a'),
			projection_settings_end_b: gl.getUniformLocation(program, 'u_projection_settings_end_b'),
		};
	}
}
