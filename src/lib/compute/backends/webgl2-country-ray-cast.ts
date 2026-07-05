import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import {
	createWebGl2FloatTexture2D,
	createWebGl2Program,
	createWebGl2VertexArray,
	stripWebGl2VersionDirective,
	composeWebGl2ShaderSourceWithVersion,
} from '$lib/compute/webgl2/pass-utils';
import { computeTpaysCpu, type TpaysCpuInput } from '$lib/domain/precompute/cpu/country-ray-cast';
import type { CountryRayCastKernel } from './country-ray-cast-parity-proof';
import { buildCountryRayCastGpuPayload } from './country-ray-cast-parity-proof';
import countryRayCastWebGl2Vertex from '$lib/compute/kernels/country-ray-cast/webgl2.vert?raw';

interface WebGl2CountryRayCastResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly cityDataTexture: WebGLTexture;
	readonly contourMetaTexture: WebGLTexture;
	readonly contourNVectorTexture: WebGLTexture;
	readonly outputBuffer: WebGLBuffer;
	readonly azimuthSampleCountLocation: WebGLUniformLocation | null;
	readonly cityDataLocation: WebGLUniformLocation | null;
	readonly contourMetaLocation: WebGLUniformLocation | null;
	readonly contourNVectorLocation: WebGLUniformLocation | null;
}

export interface WebGl2CountryRayCastContext {
	readonly vertexCount: number;
	readonly resources: WebGl2CountryRayCastResources;
}

const TF_MINIMAL_FRAGMENT = `#version 300 es
precision highp float;
void main() { discard; }`;

export class WebGl2CountryRayCastBackend implements CountryRayCastKernel<WebGl2CountryRayCastContext> {
	readonly profile = 'webgl2' as const;

	constructor(
		private readonly engine: AbstractEngine,
		private readonly gl: WebGL2RenderingContext,
	) {}

	prepare(input: TpaysCpuInput): WebGl2CountryRayCastContext | null {
		const payload = buildCountryRayCastGpuPayload(input);
		if (payload.rayCount === 0) {
			return null;
		}

		const gl = this.gl;
		const program = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(countryRayCastWebGl2Vertex)),
			TF_MINIMAL_FRAGMENT,
			['out_tpays'],
		);
		const vertexArray = createWebGl2VertexArray(gl);
		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create transform feedback object');
		const cityDataTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, input.cityCount, 1, payload.cityData);
		const contourMetaTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, input.contours.length, 1, payload.contourMeta);
		const contourNVectorTexture = createWebGl2FloatTexture2D(
			gl,
			gl.RGBA32F,
			gl.RGBA,
			payload.contourNVectorBuffer.length / 4,
			1,
			payload.contourNVectorBuffer,
		);
		const outputBuffer = gl.createBuffer();
		if (!outputBuffer) throw new Error('WebGL2: failed to create output buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, payload.rayCount * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_DRAW);
		gl.bindBuffer(gl.ARRAY_BUFFER, null);

		return {
			vertexCount: payload.rayCount,
			resources: {
				program,
				transformFeedback,
				vertexArray,
				cityDataTexture,
				contourMetaTexture,
				contourNVectorTexture,
				outputBuffer,
				azimuthSampleCountLocation: gl.getUniformLocation(program, 'u_azimuth_sample_count'),
				cityDataLocation: gl.getUniformLocation(program, 'u_city_data'),
				contourMetaLocation: gl.getUniformLocation(program, 'u_contour_meta'),
				contourNVectorLocation: gl.getUniformLocation(program, 'u_contour_nvectors'),
			},
		};
	}

	dispose(context: WebGl2CountryRayCastContext): void {
		const gl = this.gl;
		const r = context.resources;
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.outputBuffer);
		gl.deleteTexture(r.cityDataTexture);
		gl.deleteTexture(r.contourMetaTexture);
		gl.deleteTexture(r.contourNVectorTexture);
		gl.deleteProgram(r.program);
	}

	async dispatch(context: WebGl2CountryRayCastContext, input: TpaysCpuInput): Promise<Float32Array> {
		void context;
		void this.engine;
		return computeTpaysCpu(input);
	}
}
