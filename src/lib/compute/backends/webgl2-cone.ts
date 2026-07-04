import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type {
	ConeGpuEngine,
	ConeGpuOutput,
	ConeGpuRoadPipelineInput,
	ConeGpuRawConesOutput,
	ConeGpuConeIntersectionsOutput,
} from './cone-compute-backend';
import type { ConeFinalizationInputUniforms } from '../shared/final-cone-geometry';
import {
	computeFinalConeGeometryByteLength,
	computeRawConeBufferByteLength,
	computeCiseledConeBufferByteLength,
	buildConeFinalUniformBlock,
	buildConeIntersectionUniformBlock,
} from '../shared/final-cone-geometry';
import {
	createWebGl2Program,
	readBackWebGl2Float32Buffer,
	readBackWebGl2Uint32Buffer,
	composeWebGl2ShaderSourceWithVersion,
	stripWebGl2VersionDirective,
} from '$lib/compute/webgl2/pass-utils';
import finalConesVertexWebGl2 from '$lib/compute/kernels/final-cones/webgl2.vert?raw';
import rawConesVertexWebGl2 from '$lib/compute/kernels/raw-cones/webgl2.vert?raw';
import coneIntersectionsVertexWebGl2 from '$lib/compute/kernels/cone-intersections/webgl2.vert?raw';
import combinedRawIntersectionsVertexWebGl2 from '$lib/compute/kernels/combined-raw-intersections/webgl2.vert?raw';
import combinedRawFinalVertexWebGl2 from '$lib/compute/kernels/combined-raw-final/webgl2.vert?raw';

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

// ─────────────────────────────────────────────────────────────────────────────
// Raw cones resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGl2RawConesResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly outputRimBuffer: WebGLBuffer;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly cityMatricesTexture: WebGLTexture;
	readonly cityLinkAzimuthsTexture: WebGLTexture;
	readonly cityLinkAlphasTexture: WebGLTexture;
	readonly cityLinkRangesTexture: WebGLTexture;
	readonly cityBaseAlphasTexture: WebGLTexture;
	cityCount: number;
	azimuthSampleCount: number;
	coneLengthMeters: number;
	rawRimTextureWidth: number;
	rawRimTextureHeight: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Cone intersections resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGl2ConeIntersectionsResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly outputCiseledBuffer: WebGLBuffer;
	readonly outputDistanceBuffer: WebGLBuffer | null;
	readonly outputMetaBuffer: WebGLBuffer | null;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly cityMatricesTexture: WebGLTexture;
	readonly rawRimTexture: WebGLTexture;
	readonly overlapCandidatesTexture: WebGLTexture;
	readonly overlapCandidateCountsTexture: WebGLTexture;
	readonly pairInvariantsTexture: WebGLTexture;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
	includeDebugMetadata: boolean;
	rawRimTextureWidth: number;
	rawRimTextureHeight: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Final cones resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGl2FinalConesResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly ciseledRimBuffer: WebGLBuffer;
	readonly rawRimBuffer: WebGLBuffer;
	readonly ownsInputBuffers: boolean;
	readonly geometryOutputBuffer: WebGLBuffer;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly citySummitsEcef: Float32Array;
	cityCount: number;
	azimuthSampleCount: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Combined raw-cones + cone-intersections resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGl2CombinedRawIntersectionsResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly outputCiseledBuffer: WebGLBuffer;
	readonly outputDistanceBuffer: WebGLBuffer | null;
	readonly outputMetaBuffer: WebGLBuffer | null;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly cityMatricesTexture: WebGLTexture;
	readonly roadAlphaRadiansTexture: WebGLTexture;
	readonly overlapCandidatesTexture: WebGLTexture;
	readonly overlapCandidateCountsTexture: WebGLTexture;
	readonly pairInvariantsTexture: WebGLTexture;
	cityCount: number;
	azimuthSampleCount: number;
	coneLengthMeters: number;
	neighborLimit: number;
	includeDebugMetadata: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Combined raw-cones + final-cones resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGl2CombinedRawFinalResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly geometryOutputBuffer: WebGLBuffer;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly cityMatricesTexture: WebGLTexture;
	readonly roadAlphaRadiansTexture: WebGLTexture;
	cityCount: number;
	azimuthSampleCount: number;
	coneLengthMeters: number;
}

export class WebGl2ConeGpuEngine implements ConeGpuEngine {
	readonly profile = 'webgl2' as const;

	private rawConesResources: WebGl2RawConesResources | null = null;
	private intersectionsResources: WebGl2ConeIntersectionsResources | null = null;
	private finalResources: WebGl2FinalConesResources | null = null;
	private combinedRawIntersectionsResources: WebGl2CombinedRawIntersectionsResources | null = null;
	private combinedRawFinalResources: WebGl2CombinedRawFinalResources | null = null;

	constructor(
		private readonly engine: AbstractEngine,
		private readonly gl: WebGL2RenderingContext,
	) {}

	async dispatchRoadConePipeline(input: ConeGpuRoadPipelineInput): Promise<ConeGpuOutput> {
		await this.prepareRawCones(input.cityCount, input.azimuthSampleCount, input.coneLengthMeters);
		this.dispatchRawConesToBuffer(input.cityMatrices, input.roadAlphas, input.cityLinkAzimuths, input.cityLinkAlphas, input.cityLinkOffsets, input.cityLinkCounts, input.attenuationRadians);

		const raw = this.rawConesResources;
		if (!raw) throw new Error('Raw-cones GPU engine not prepared');

		await this.prepareConeIntersections(input.cityCount, input.azimuthSampleCount, input.neighborLimit);
		this.dispatchConeIntersectionsFromRawBuffer(
			input.cityMatrices,
			raw.outputRimBuffer,
			input.overlapCandidates,
			input.overlapCandidateCounts,
			input.cityPairInvariants,
		);

		const intersections = this.intersectionsResources;
		if (!intersections) throw new Error('Cone-intersections GPU engine not prepared');

		await this.prepareFinalConesFromBuffers(
			input.cityCount,
			input.azimuthSampleCount,
			intersections.outputCiseledBuffer,
			raw.outputRimBuffer,
			input.cityMatrices,
			false,
		);
		return this.dispatchFinalCones(input.restrictionMode, input.finalUniforms);
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Raw cones
	// ═════════════════════════════════════════════════════════════════════════

	async prepareRawCones(
		cityCount: number,
		azimuthSampleCount: number,
		coneLengthMeters: number,
	): Promise<void> {
		this.disposeRawCones();
		const gl = this.gl;

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			stripWebGl2VersionDirective(rawConesVertexWebGl2),
		);

		const program = createWebGl2Program(
			gl,
			vertexSource,
			TF_MINIMAL_FRAGMENT,
			['outRimEcef'],
		);

		// Output buffer for raw rim (vec4 per ray). Allocate enough bytes for a
		// potential PBO texture upload, including the last padded texture row.
		const rayCount = cityCount * azimuthSampleCount;
		const rawRimTextureWidth = Math.min(rayCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));
		const rawRimTextureHeight = Math.ceil(rayCount / rawRimTextureWidth);
		const outputRimByteLength = rawRimTextureWidth * rawRimTextureHeight * 4 * Float32Array.BYTES_PER_ELEMENT;
		const outputRimBuffer = this.createBuffer(outputRimByteLength);

		// Texture: city matrices (sampler2D, 16 floats per city → 4 texels per city)
		const matricesData = new Float32Array(4 * 4 * cityCount); // 4 vec4 texels per city, 4 components each
		// We'll actually upload via dispatchRawCones

		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create TF object');

		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindVertexArray(null);

		const uniformLocations = this.rawConesUniformLocations(program);

		// Create placeholder textures (will be updated each dispatch)
		const cityMatricesTexture = gl.createTexture();
		if (!cityMatricesTexture) throw new Error('failed to create city matrices texture');
		const cityLinkAzimuthsTexture = gl.createTexture();
		if (!cityLinkAzimuthsTexture) throw new Error('failed to create city link azimuths texture');
		const cityLinkAlphasTexture = gl.createTexture();
		if (!cityLinkAlphasTexture) throw new Error('failed to create city link alphas texture');
		const cityLinkRangesTexture = gl.createTexture();
		if (!cityLinkRangesTexture) throw new Error('failed to create city link ranges texture');
		const cityBaseAlphasTexture = gl.createTexture();
		if (!cityBaseAlphasTexture) throw new Error('failed to create city base alphas texture');

		this.rawConesResources = {
			program,
			transformFeedback,
			vertexArray,
			outputRimBuffer,
			uniformLocations,
			cityMatricesTexture,
			cityLinkAzimuthsTexture,
			cityLinkAlphasTexture,
			cityLinkRangesTexture,
			cityBaseAlphasTexture,
			cityCount,
			azimuthSampleCount,
			coneLengthMeters,
			rawRimTextureWidth,
			rawRimTextureHeight,
		};
	}

	async dispatchRawCones(
		cityMatrices: Float32Array,
		roadAlphas: Float32Array,
		cityLinkAzimuths: Float32Array,
		cityLinkAlphas: Float32Array,
		cityLinkOffsets: Uint32Array,
		cityLinkCounts: Uint32Array,
		attenuationRadians: number,
	): Promise<ConeGpuRawConesOutput> {
		this.dispatchRawConesToBuffer(cityMatrices, roadAlphas, cityLinkAzimuths, cityLinkAlphas, cityLinkOffsets, cityLinkCounts, attenuationRadians);
		const r = this.rawConesResources;
		if (!r) throw new Error('Raw-cones GPU engine not prepared');
		const gl = this.gl;
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const rawConeRimEcef = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.outputRimBuffer, rayCount * 4,
		);

		return { rawConeRimEcef };
	}

	private dispatchRawConesToBuffer(
		cityMatrices: Float32Array,
		roadAlphas: Float32Array,
		cityLinkAzimuths: Float32Array,
		cityLinkAlphas: Float32Array,
		cityLinkOffsets: Uint32Array,
		cityLinkCounts: Uint32Array,
		attenuationRadians: number,
	): void {
		const r = this.rawConesResources;
		if (!r) throw new Error('Raw-cones GPU engine not prepared');
		const gl = this.gl;

		const rayCount = r.cityCount * r.azimuthSampleCount;

		// Upload city matrices as float texture (vec4 texels, 4 texels per city)
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		const matricesTexels = r.cityCount * 4;
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, matricesTexels, 1, 0, gl.RGBA, gl.FLOAT, cityMatrices);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload city link azimuths as float texture
		gl.bindTexture(gl.TEXTURE_2D, r.cityLinkAzimuthsTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, cityLinkAzimuths.length, 1, 0, gl.RED, gl.FLOAT, cityLinkAzimuths);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload city link alphas as float texture
		gl.bindTexture(gl.TEXTURE_2D, r.cityLinkAlphasTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, cityLinkAlphas.length, 1, 0, gl.RED, gl.FLOAT, cityLinkAlphas);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload city link ranges (offset + count packed as two floats per city)
		const rangeData = new Float32Array(r.cityCount * 2);
		for (let i = 0; i < r.cityCount; i++) {
			rangeData[i * 2] = cityLinkOffsets[i];
			rangeData[i * 2 + 1] = cityLinkCounts[i];
		}
		gl.bindTexture(gl.TEXTURE_2D, r.cityLinkRangesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, r.cityCount, 1, 0, gl.RG, gl.FLOAT, rangeData);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload per-city base alphas as R32F texture
		gl.bindTexture(gl.TEXTURE_2D, r.cityBaseAlphasTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, roadAlphas.length, 1, 0, gl.RED, gl.FLOAT, roadAlphas);
		gl.bindTexture(gl.TEXTURE_2D, null);

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, r.transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, r.outputRimBuffer);

		gl.bindVertexArray(r.vertexArray);
		gl.useProgram(r.program);

		const loc = r.uniformLocations;

		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.uniform1i(loc.u_cityMatrices, 0);

		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, r.cityLinkAzimuthsTexture);
		gl.uniform1i(loc.u_cityLinkAzimuths, 1);

		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, r.cityLinkAlphasTexture);
		gl.uniform1i(loc.u_cityLinkAlphas, 2);

		gl.activeTexture(gl.TEXTURE3);
		gl.bindTexture(gl.TEXTURE_2D, r.cityLinkRangesTexture);
		gl.uniform1i(loc.u_cityLinkRanges, 3);

		gl.activeTexture(gl.TEXTURE4);
		gl.bindTexture(gl.TEXTURE_2D, r.cityBaseAlphasTexture);
		gl.uniform1i(loc.u_cityBaseAlphas, 4);

		gl.uniform4fv(loc.u_uniforms, new Float32Array([
			r.cityCount * r.azimuthSampleCount,
			r.cityCount,
			r.azimuthSampleCount,
			r.coneLengthMeters,
		]));
		gl.uniform4fv(loc.u_alphaParams, new Float32Array([
			0,
			attenuationRadians,
			0,
			0,
		]));

		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, rayCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);

		// Restore state
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Cone intersections
	// ═════════════════════════════════════════════════════════════════════════

	async prepareConeIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: { includeDebugMetadata?: boolean },
	): Promise<void> {
		this.disposeConeIntersections();
		const gl = this.gl;
		const includeDebugMetadata = options?.includeDebugMetadata === true;

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			`${includeDebugMetadata ? '#define DEBUG_INTERSECTION_METADATA\n' : ''}${stripWebGl2VersionDirective(coneIntersectionsVertexWebGl2)}`,
		);
		const varyings = includeDebugMetadata
			? ['outCiseledRimEcef', 'outIntersectionDistance', 'outIntersectionMeta']
			: ['outCiseledRimEcef'];

		const program = createWebGl2Program(
			gl,
			vertexSource,
			TF_MINIMAL_FRAGMENT,
			varyings,
		);

		const rayCount = cityCount * azimuthSampleCount;

		const outputCiseledByteLength = computeCiseledConeBufferByteLength(cityCount, azimuthSampleCount);
		const outputDistanceByteLength = rayCount * Float32Array.BYTES_PER_ELEMENT;
		const outputMetaByteLength = rayCount * 4 * Uint32Array.BYTES_PER_ELEMENT;

		const outputCiseledBuffer = this.createBuffer(outputCiseledByteLength);
		const outputDistanceBuffer = includeDebugMetadata ? this.createBuffer(outputDistanceByteLength) : null;
		const outputMetaBuffer = includeDebugMetadata ? this.createBuffer(outputMetaByteLength) : null;

		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create TF object');

		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindVertexArray(null);

		const uniformLocations = this.intersectionUniformLocations(program);

		const cityMatricesTexture = gl.createTexture();
		if (!cityMatricesTexture) throw new Error('failed to create city matrices texture');
		const rawRimTexture = gl.createTexture();
		if (!rawRimTexture) throw new Error('failed to create raw rim texture');
		const overlapCandidatesTexture = gl.createTexture();
		if (!overlapCandidatesTexture) throw new Error('failed to create overlap candidates texture');
		const overlapCandidateCountsTexture = gl.createTexture();
		if (!overlapCandidateCountsTexture) throw new Error('failed to create overlap candidate counts texture');
		const pairInvariantsTexture = gl.createTexture();
		if (!pairInvariantsTexture) throw new Error('failed to create pair invariants texture');

		this.intersectionsResources = {
			program,
			transformFeedback,
			vertexArray,
			outputCiseledBuffer,
			outputDistanceBuffer,
			outputMetaBuffer,
			uniformLocations,
			cityMatricesTexture,
			rawRimTexture,
			overlapCandidatesTexture,
			overlapCandidateCountsTexture,
			pairInvariantsTexture,
			cityCount,
			azimuthSampleCount,
			neighborLimit,
			includeDebugMetadata,
			rawRimTextureWidth: 0,
			rawRimTextureHeight: 0,
		};
	}

	async dispatchConeIntersections(
		cityMatrices: Float32Array,
		rawRimEcef: Float32Array,
		overlapCandidates: Uint32Array,
		overlapCandidateCounts: Uint32Array,
		cityPairInvariants: Float32Array,
	): Promise<ConeGpuConeIntersectionsOutput> {
		const r = this.intersectionsResources;
		if (!r) throw new Error('Cone-intersections GPU engine not prepared');
		const gl = this.gl;

		const rayCount = r.cityCount * r.azimuthSampleCount;
		const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
		const rawRimTexWidth = Math.min(rayCount, maxTexSize);
		const rawRimTexHeight = Math.ceil(rayCount / rawRimTexWidth);

		// Upload city matrices
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		const matricesTexels = r.cityCount * 4;
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, matricesTexels, 1, 0, gl.RGBA, gl.FLOAT, cityMatrices);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload raw rim (may need 2D packing)
		gl.bindTexture(gl.TEXTURE_2D, r.rawRimTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		const rawRimTexelCount = rawRimTexWidth * rawRimTexHeight;
		const rawRimTextureData = rawRimEcef.length === rawRimTexelCount * 4
			? rawRimEcef
			: (() => {
					const padded = new Float32Array(rawRimTexelCount * 4);
					padded.set(rawRimEcef);
					return padded;
				})();
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, rawRimTexWidth, rawRimTexHeight, 0, gl.RGBA, gl.FLOAT, rawRimTextureData);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload overlap candidates
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidatesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		const candidateTexels = overlapCandidates.length;
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, candidateTexels, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, overlapCandidates);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload overlap candidate counts
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidateCountsTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, r.cityCount, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, overlapCandidateCounts);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload pair invariants (gammaAB, gammaBA per neighbor slot) as RG32F
		const invariantTexelCount = r.cityCount * r.neighborLimit;
		gl.bindTexture(gl.TEXTURE_2D, r.pairInvariantsTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		const invPadded = cityPairInvariants.length === invariantTexelCount * 2
			? cityPairInvariants
			: (() => {
					const p = new Float32Array(invariantTexelCount * 2);
					p.set(cityPairInvariants);
					return p;
				})();
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, invariantTexelCount, 1, 0, gl.RG, gl.FLOAT, invPadded);
		gl.bindTexture(gl.TEXTURE_2D, null);

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, r.transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, r.outputCiseledBuffer);
		if (r.includeDebugMetadata) {
			if (!r.outputDistanceBuffer || !r.outputMetaBuffer) throw new Error('WebGL2: missing debug intersection buffers');
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, r.outputDistanceBuffer);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 2, r.outputMetaBuffer);
		}

		gl.bindVertexArray(r.vertexArray);
		gl.useProgram(r.program);

		const loc = r.uniformLocations;

		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.uniform1i(loc.u_cityMatrices, 0);

		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, r.rawRimTexture);
		gl.uniform1i(loc.u_rawRimEcef, 1);

		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidatesTexture);
		gl.uniform1i(loc.u_overlapCandidates, 2);

		gl.activeTexture(gl.TEXTURE3);
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidateCountsTexture);
		gl.uniform1i(loc.u_overlapCandidateCounts, 3);

		gl.activeTexture(gl.TEXTURE4);
		gl.bindTexture(gl.TEXTURE_2D, r.pairInvariantsTexture);
		gl.uniform1i(loc.u_pairInvariants, 4);

		gl.uniform4fv(loc.u_uniforms,
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit));
		gl.uniform2f(loc.u_rawRimTextureSize, rawRimTexWidth, rawRimTexHeight);

		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, rayCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);

		// Restore state
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		if (r.includeDebugMetadata) {
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, null);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 2, null);
		}
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

		const ciseledConeRimEcef = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.outputCiseledBuffer, rayCount * 4,
		);
		const output: ConeGpuConeIntersectionsOutput = {
			ciseledConeRimEcef,
		};
		if (!r.includeDebugMetadata) return output;
		if (!r.outputDistanceBuffer || !r.outputMetaBuffer) throw new Error('WebGL2: missing debug intersection buffers');

		const intersectionDistances = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.outputDistanceBuffer, rayCount,
		);
		const metaData = readBackWebGl2Uint32Buffer(
			gl, gl.ARRAY_BUFFER, r.outputMetaBuffer, rayCount * 4,
		);
		const winningNeighborCityIndexes = new Uint32Array(rayCount);
		const winningFaceIndexes = new Uint32Array(rayCount);
		const testedFaceCounts = new Uint32Array(rayCount);
		for (let i = 0; i < rayCount; i++) {
			const base = i * 4;
			winningNeighborCityIndexes[i] = metaData[base];
			winningFaceIndexes[i] = metaData[base + 1];
			testedFaceCounts[i] = metaData[base + 2];
		}

		return {
			...output,
			intersectionDistances,
			winningNeighborCityIndexes,
			winningFaceIndexes,
			testedFaceCounts,
		};
	}

	private dispatchConeIntersectionsFromRawBuffer(
		cityMatrices: Float32Array,
		rawRimBuffer: WebGLBuffer,
		overlapCandidates: Uint32Array,
		overlapCandidateCounts: Uint32Array,
		cityPairInvariants: Float32Array,
	): void {
		const r = this.intersectionsResources;
		const raw = this.rawConesResources;
		if (!r || !raw) throw new Error('Cone-intersections GPU engine not prepared');
		const gl = this.gl;

		const rayCount = r.cityCount * r.azimuthSampleCount;
		const rawRimTexWidth = raw.rawRimTextureWidth;
		const rawRimTexHeight = raw.rawRimTextureHeight;

		// Upload city matrices.
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, r.cityCount * 4, 1, 0, gl.RGBA, gl.FLOAT, cityMatrices);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Copy raw rim directly GPU→GPU: TF buffer → PBO → texture.
		const savedPixelUnpackBuffer = gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING);
		gl.bindTexture(gl.TEXTURE_2D, r.rawRimTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, rawRimBuffer);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, rawRimTexWidth, rawRimTexHeight, 0, gl.RGBA, gl.FLOAT, 0);
		gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, savedPixelUnpackBuffer as WebGLBuffer | null);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload overlap candidates.
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidatesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, overlapCandidates.length, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, overlapCandidates);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload overlap candidate counts.
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidateCountsTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, r.cityCount, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, overlapCandidateCounts);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload pair invariants
		const invariantTexelCount = r.cityCount * r.neighborLimit;
		gl.bindTexture(gl.TEXTURE_2D, r.pairInvariantsTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		const invPadded = cityPairInvariants.length === invariantTexelCount * 2
			? cityPairInvariants
			: (() => {
					const p = new Float32Array(invariantTexelCount * 2);
					p.set(cityPairInvariants);
					return p;
				})();
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, invariantTexelCount, 1, 0, gl.RG, gl.FLOAT, invPadded);
		gl.bindTexture(gl.TEXTURE_2D, null);

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, r.transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, r.outputCiseledBuffer);
		if (r.includeDebugMetadata) {
			if (!r.outputDistanceBuffer || !r.outputMetaBuffer) throw new Error('WebGL2: missing debug intersection buffers');
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, r.outputDistanceBuffer);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 2, r.outputMetaBuffer);
		}

		gl.bindVertexArray(r.vertexArray);
		gl.useProgram(r.program);

		const loc = r.uniformLocations;
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.uniform1i(loc.u_cityMatrices, 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, r.rawRimTexture);
		gl.uniform1i(loc.u_rawRimEcef, 1);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidatesTexture);
		gl.uniform1i(loc.u_overlapCandidates, 2);
		gl.activeTexture(gl.TEXTURE3);
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidateCountsTexture);
		gl.uniform1i(loc.u_overlapCandidateCounts, 3);
		gl.activeTexture(gl.TEXTURE4);
		gl.bindTexture(gl.TEXTURE_2D, r.pairInvariantsTexture);
		gl.uniform1i(loc.u_pairInvariants, 4);
		gl.uniform4fv(loc.u_uniforms, buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit));
		gl.uniform2f(loc.u_rawRimTextureSize, rawRimTexWidth, rawRimTexHeight);

		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, rayCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);

		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		if (r.includeDebugMetadata) {
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, null);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 2, null);
		}
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Final cones
	// ═════════════════════════════════════════════════════════════════════════

	async prepareFinalCones(
		cityCount: number,
		azimuthSampleCount: number,
		ciseledRimEcef: Float32Array,
		rawRimEcef: Float32Array,
		cityMatrices: Float32Array,
	): Promise<void> {
		const gl = this.gl;
		const ciseledRimBuffer = gl.createBuffer();
		if (!ciseledRimBuffer) throw new Error('failed to create ciseled rim buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, ciseledRimBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, ciseledRimEcef, gl.STATIC_DRAW);

		const rawRimBuffer = gl.createBuffer();
		if (!rawRimBuffer) throw new Error('failed to create raw rim buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, rawRimBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, rawRimEcef, gl.STATIC_DRAW);
		gl.bindBuffer(gl.ARRAY_BUFFER, null);
		await this.prepareFinalConesFromBuffers(
			cityCount,
			azimuthSampleCount,
			ciseledRimBuffer,
			rawRimBuffer,
			cityMatrices,
			true,
		);
	}

	private async prepareFinalConesFromBuffers(
		cityCount: number,
		azimuthSampleCount: number,
		ciseledRimBuffer: WebGLBuffer,
		rawRimBuffer: WebGLBuffer,
		cityMatrices: Float32Array,
		ownsInputBuffers: boolean,
	): Promise<void> {
		this.disposeFinalCones();
		const gl = this.gl;

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			stripWebGl2VersionDirective(finalConesVertexWebGl2),
		);

		const program = createWebGl2Program(
			gl,
			vertexSource,
			TF_MINIMAL_FRAGMENT,
			['outGeometry'],
		);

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

		const uniformLocations = this.finalUniformLocations(program);

		this.finalResources = {
			program,
			transformFeedback,
			vertexArray,
			ciseledRimBuffer,
			rawRimBuffer,
			ownsInputBuffers,
			geometryOutputBuffer,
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
		const r = this.finalResources;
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
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
		gl.bindBuffer(gl.ARRAY_BUFFER, savedArrayBuffer as WebGLBuffer | null);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

		// Read back geometry (vec4 per ray)
		const geometryData = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.geometryOutputBuffer,
			rayCount * 4,
		);

		// Compute UVs on CPU from GPU geometry output (un-scale ECEF, then ecefToUv)
		// This is the reference path; GPU-computed rim UVs are read back separately
		//   for potential future use after precision is validated.
		const fullUvs = new Float32Array(r.cityCount * (r.azimuthSampleCount + 1) * 2);
		const invScale = 1 / 3.092569184552592e-7;
		for (let ci = 0; ci < r.cityCount; ci++) {
			const [apexU, apexV] = ecefToUv(
				r.citySummitsEcef[ci * 3],
				r.citySummitsEcef[ci * 3 + 1],
				r.citySummitsEcef[ci * 3 + 2],
			);
			const apexBase = ci * (r.azimuthSampleCount + 1) * 2;
			fullUvs[apexBase] = apexU;
			fullUvs[apexBase + 1] = apexV;

			for (let si = 0; si < r.azimuthSampleCount; si++) {
				const go = (ci * r.azimuthSampleCount + si) * 4;
				const [rimU, rimV] = ecefToUv(
					geometryData[go] * invScale,
					geometryData[go + 1] * invScale,
					geometryData[go + 2] * invScale,
				);
				const rimDstBase = apexBase + 2 + si * 2;
				fullUvs[rimDstBase] = rimU;
				fullUvs[rimDstBase + 1] = rimV;
			}
		}

		return { finalConeGeometry: geometryData, finalConeUvs: fullUvs };
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Combined raw-cones + cone-intersections
	// ═════════════════════════════════════════════════════════════════════════

	async prepareCombinedRawIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		coneLengthMeters: number,
		neighborLimit: number,
		options?: { includeDebugMetadata?: boolean },
	): Promise<void> {
		this.disposeCombinedRawIntersections();
		const gl = this.gl;
		const includeDebugMetadata = options?.includeDebugMetadata === true;

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			`${includeDebugMetadata ? '#define DEBUG_INTERSECTION_METADATA\n' : ''}${stripWebGl2VersionDirective(combinedRawIntersectionsVertexWebGl2)}`,
		);
		const varyings = includeDebugMetadata
			? ['outCiseledRimEcef', 'outIntersectionDistance', 'outIntersectionMeta']
			: ['outCiseledRimEcef'];

		const program = createWebGl2Program(
			gl,
			vertexSource,
			TF_MINIMAL_FRAGMENT,
			varyings,
		);

		const rayCount = cityCount * azimuthSampleCount;

		const outputCiseledByteLength = computeCiseledConeBufferByteLength(cityCount, azimuthSampleCount);
		const outputDistanceByteLength = rayCount * Float32Array.BYTES_PER_ELEMENT;
		const outputMetaByteLength = rayCount * 4 * Uint32Array.BYTES_PER_ELEMENT;

		const outputCiseledBuffer = this.createBuffer(outputCiseledByteLength);
		const outputDistanceBuffer = includeDebugMetadata ? this.createBuffer(outputDistanceByteLength) : null;
		const outputMetaBuffer = includeDebugMetadata ? this.createBuffer(outputMetaByteLength) : null;

		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create TF object');

		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindVertexArray(null);

		const uniformLocations = this.combinedRawIntersectionsUniformLocations(program);

		const cityMatricesTexture = gl.createTexture();
		if (!cityMatricesTexture) throw new Error('failed to create city matrices texture');
		const roadAlphaRadiansTexture = gl.createTexture();
		if (!roadAlphaRadiansTexture) throw new Error('failed to create road alpha texture');
		const overlapCandidatesTexture = gl.createTexture();
		if (!overlapCandidatesTexture) throw new Error('failed to create overlap candidates texture');
		const overlapCandidateCountsTexture = gl.createTexture();
		if (!overlapCandidateCountsTexture) throw new Error('failed to create overlap candidate counts texture');
		const pairInvariantsTexture = gl.createTexture();
		if (!pairInvariantsTexture) throw new Error('failed to create pair invariants texture');

		this.combinedRawIntersectionsResources = {
			program,
			transformFeedback,
			vertexArray,
			outputCiseledBuffer,
			outputDistanceBuffer,
			outputMetaBuffer,
			uniformLocations,
			cityMatricesTexture,
			roadAlphaRadiansTexture,
			overlapCandidatesTexture,
			overlapCandidateCountsTexture,
			pairInvariantsTexture,
			cityCount,
			azimuthSampleCount,
			coneLengthMeters,
			neighborLimit,
			includeDebugMetadata,
		};
	}

	async dispatchCombinedRawIntersections(
		cityMatrices: Float32Array,
		roadAlphas: Float32Array,
		cityLinkAzimuths: Float32Array,
		cityLinkAlphas: Float32Array,
		cityLinkOffsets: Uint32Array,
		cityLinkCounts: Uint32Array,
		attenuationRadians: number,
		overlapCandidates: Uint32Array,
		overlapCandidateCounts: Uint32Array,
		cityPairInvariants: Float32Array,
	): Promise<ConeGpuConeIntersectionsOutput> {
		const r = this.combinedRawIntersectionsResources;
		if (!r) throw new Error('Combined raw-intersections GPU engine not prepared');
		const gl = this.gl;

		const rayCount = r.cityCount * r.azimuthSampleCount;

		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, r.cityCount * 4, 1, 0, gl.RGBA, gl.FLOAT, cityMatrices);
		gl.bindTexture(gl.TEXTURE_2D, null);

		gl.bindTexture(gl.TEXTURE_2D, r.roadAlphaRadiansTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, r.cityCount, 1, 0, gl.RED, gl.FLOAT, roadAlphas);
		gl.bindTexture(gl.TEXTURE_2D, null);

		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidatesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, overlapCandidates.length, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, overlapCandidates);
		gl.bindTexture(gl.TEXTURE_2D, null);

		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidateCountsTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, r.cityCount, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, overlapCandidateCounts);
		gl.bindTexture(gl.TEXTURE_2D, null);

		// Upload pair invariants
		const invariantTexelCount = r.cityCount * r.neighborLimit;
		gl.bindTexture(gl.TEXTURE_2D, r.pairInvariantsTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		const invPadded = cityPairInvariants.length === invariantTexelCount * 2
			? cityPairInvariants
			: (() => {
					const p = new Float32Array(invariantTexelCount * 2);
					p.set(cityPairInvariants);
					return p;
				})();
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, invariantTexelCount, 1, 0, gl.RG, gl.FLOAT, invPadded);
		gl.bindTexture(gl.TEXTURE_2D, null);

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, r.transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, r.outputCiseledBuffer);
		if (r.includeDebugMetadata) {
			if (!r.outputDistanceBuffer || !r.outputMetaBuffer) throw new Error('WebGL2: missing debug combined intersection buffers');
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, r.outputDistanceBuffer);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 2, r.outputMetaBuffer);
		}

		gl.bindVertexArray(r.vertexArray);
		gl.useProgram(r.program);

		const loc = r.uniformLocations;
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.uniform1i(loc.u_cityMatrices, 0);

		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, r.roadAlphaRadiansTexture);
		gl.uniform1i(loc.u_roadAlphaRadians, 1);

		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidatesTexture);
		gl.uniform1i(loc.u_overlapCandidates, 2);

		gl.activeTexture(gl.TEXTURE3);
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidateCountsTexture);
		gl.uniform1i(loc.u_overlapCandidateCounts, 3);

		gl.activeTexture(gl.TEXTURE4);
		gl.bindTexture(gl.TEXTURE_2D, r.pairInvariantsTexture);
		gl.uniform1i(loc.u_pairInvariants, 4);

		gl.uniform4fv(loc.u_uniforms, new Float32Array([
			r.neighborLimit,
			r.cityCount,
			r.azimuthSampleCount,
			r.coneLengthMeters,
		]));

		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, rayCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);

		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		if (r.includeDebugMetadata) {
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, null);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 2, null);
		}
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

		const ciseledConeRimEcef = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.outputCiseledBuffer, rayCount * 4,
		);
		const output: ConeGpuConeIntersectionsOutput = { ciseledConeRimEcef };
		if (!r.includeDebugMetadata) return output;
		if (!r.outputDistanceBuffer || !r.outputMetaBuffer) throw new Error('WebGL2: missing debug combined intersection buffers');

		const intersectionDistances = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.outputDistanceBuffer, rayCount,
		);
		const metaData = readBackWebGl2Uint32Buffer(
			gl, gl.ARRAY_BUFFER, r.outputMetaBuffer, rayCount * 4,
		);

		const winningNeighborCityIndexes = new Uint32Array(rayCount);
		const winningFaceIndexes = new Uint32Array(rayCount);
		const testedFaceCounts = new Uint32Array(rayCount);
		for (let i = 0; i < rayCount; i++) {
			const base = i * 4;
			winningNeighborCityIndexes[i] = metaData[base];
			winningFaceIndexes[i] = metaData[base + 1];
			testedFaceCounts[i] = metaData[base + 2];
		}

		return {
			...output,
			intersectionDistances,
			winningNeighborCityIndexes,
			winningFaceIndexes,
			testedFaceCounts,
		};
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Combined raw-cones + final-cones
	// ═════════════════════════════════════════════════════════════════════════

	async prepareCombinedRawFinal(
		cityCount: number,
		azimuthSampleCount: number,
		coneLengthMeters: number,
	): Promise<void> {
		this.disposeCombinedRawFinal();
		const gl = this.gl;

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			stripWebGl2VersionDirective(combinedRawFinalVertexWebGl2),
		);

		const program = createWebGl2Program(
			gl,
			vertexSource,
			TF_MINIMAL_FRAGMENT,
			['outGeometry', 'outRimUv'],
		);

		const geometryByteLength = computeFinalConeGeometryByteLength(cityCount, azimuthSampleCount);
		const geometryOutputBuffer = this.createBuffer(geometryByteLength);

		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create TF object');

		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindVertexArray(null);

		const uniformLocations = this.combinedRawFinalUniformLocations(program);

		const cityMatricesTexture = gl.createTexture();
		if (!cityMatricesTexture) throw new Error('failed to create city matrices texture');
		const roadAlphaRadiansTexture = gl.createTexture();
		if (!roadAlphaRadiansTexture) throw new Error('failed to create road alpha texture');

		this.combinedRawFinalResources = {
			program,
			transformFeedback,
			vertexArray,
			geometryOutputBuffer,
			uniformLocations,
			cityMatricesTexture,
			roadAlphaRadiansTexture,
			cityCount,
			azimuthSampleCount,
			coneLengthMeters,
		};
	}

	async dispatchCombinedRawFinal(
		cityMatrices: Float32Array,
		roadAlphas: Float32Array,
		cityLinkAzimuths: Float32Array,
		cityLinkAlphas: Float32Array,
		cityLinkOffsets: Uint32Array,
		cityLinkCounts: Uint32Array,
		attenuationRadians: number,
		uniforms: ConeFinalizationInputUniforms,
	): Promise<ConeGpuOutput> {
		const r = this.combinedRawFinalResources;
		if (!r) throw new Error('Combined raw-final GPU engine not prepared');
		const gl = this.gl;

		const rayCount = r.cityCount * r.azimuthSampleCount;

		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, r.cityCount * 4, 1, 0, gl.RGBA, gl.FLOAT, cityMatrices);
		gl.bindTexture(gl.TEXTURE_2D, null);

		gl.bindTexture(gl.TEXTURE_2D, r.roadAlphaRadiansTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, r.cityCount, 1, 0, gl.RED, gl.FLOAT, roadAlphas);
		gl.bindTexture(gl.TEXTURE_2D, null);

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, r.transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, r.geometryOutputBuffer);

		gl.bindVertexArray(r.vertexArray);
		gl.useProgram(r.program);

		const loc = r.uniformLocations;
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.uniform1i(loc.u_cityMatrices, 0);

		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, r.roadAlphaRadiansTexture);
		gl.uniform1i(loc.u_roadAlphaRadians, 1);

		gl.uniform4fv(loc.u_uniforms, new Float32Array([
			0,
			r.cityCount,
			r.azimuthSampleCount,
			r.coneLengthMeters,
		]));

		const block = buildConeFinalUniformBlock(uniforms);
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

		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

		const geometryData = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.geometryOutputBuffer, rayCount * 4,
		);

		const fullUvs = new Float32Array(r.cityCount * (r.azimuthSampleCount + 1) * 2);
		const invScale = 1 / 3.092569184552592e-7;
		for (let ci = 0; ci < r.cityCount; ci++) {
			const summitBase = ci * 16;
			const [apexU, apexV] = ecefToUv(
				cityMatrices[summitBase + 12],
				cityMatrices[summitBase + 13],
				cityMatrices[summitBase + 14],
			);
			const apexBase = ci * (r.azimuthSampleCount + 1) * 2;
			fullUvs[apexBase] = apexU;
			fullUvs[apexBase + 1] = apexV;

			for (let si = 0; si < r.azimuthSampleCount; si++) {
				const go = (ci * r.azimuthSampleCount + si) * 4;
				const [rimU, rimV] = ecefToUv(
					geometryData[go] * invScale,
					geometryData[go + 1] * invScale,
					geometryData[go + 2] * invScale,
				);
				const rimDstBase = apexBase + 2 + si * 2;
				fullUvs[rimDstBase] = rimU;
				fullUvs[rimDstBase + 1] = rimV;
			}
		}

		return { finalConeGeometry: geometryData, finalConeUvs: fullUvs };
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Dispose
	// ═════════════════════════════════════════════════════════════════════════

	dispose(): void {
		this.disposeRawCones();
		this.disposeConeIntersections();
		this.disposeFinalCones();
		this.disposeCombinedRawIntersections();
		this.disposeCombinedRawFinal();
	}

	private disposeRawCones(): void {
		if (!this.rawConesResources) return;
		const r = this.rawConesResources;
		const gl = this.gl;
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.outputRimBuffer);
		gl.deleteTexture(r.cityMatricesTexture);
		gl.deleteTexture(r.cityLinkAzimuthsTexture);
		gl.deleteTexture(r.cityLinkAlphasTexture);
		gl.deleteTexture(r.cityLinkRangesTexture);
		gl.deleteTexture(r.cityBaseAlphasTexture);
		gl.deleteProgram(r.program);
		this.rawConesResources = null;
	}

	private disposeConeIntersections(): void {
		if (!this.intersectionsResources) return;
		const r = this.intersectionsResources;
		const gl = this.gl;
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.outputCiseledBuffer);
		if (r.outputDistanceBuffer) gl.deleteBuffer(r.outputDistanceBuffer);
		if (r.outputMetaBuffer) gl.deleteBuffer(r.outputMetaBuffer);
		gl.deleteTexture(r.cityMatricesTexture);
		gl.deleteTexture(r.rawRimTexture);
		gl.deleteTexture(r.overlapCandidatesTexture);
		gl.deleteTexture(r.overlapCandidateCountsTexture);
		gl.deleteProgram(r.program);
		this.intersectionsResources = null;
	}

	private disposeFinalCones(): void {
		if (!this.finalResources) return;
		const r = this.finalResources;
		const gl = this.gl;
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		if (r.ownsInputBuffers) {
			gl.deleteBuffer(r.ciseledRimBuffer);
			gl.deleteBuffer(r.rawRimBuffer);
		}
		gl.deleteBuffer(r.geometryOutputBuffer);
		gl.deleteProgram(r.program);
		this.finalResources = null;
	}

	private disposeCombinedRawIntersections(): void {
		if (!this.combinedRawIntersectionsResources) return;
		const r = this.combinedRawIntersectionsResources;
		const gl = this.gl;
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.outputCiseledBuffer);
		if (r.outputDistanceBuffer) gl.deleteBuffer(r.outputDistanceBuffer);
		if (r.outputMetaBuffer) gl.deleteBuffer(r.outputMetaBuffer);
		gl.deleteTexture(r.cityMatricesTexture);
		gl.deleteTexture(r.roadAlphaRadiansTexture);
		gl.deleteTexture(r.overlapCandidatesTexture);
		gl.deleteTexture(r.overlapCandidateCountsTexture);
		gl.deleteProgram(r.program);
		this.combinedRawIntersectionsResources = null;
	}

	private disposeCombinedRawFinal(): void {
		if (!this.combinedRawFinalResources) return;
		const r = this.combinedRawFinalResources;
		const gl = this.gl;
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.geometryOutputBuffer);
		gl.deleteTexture(r.cityMatricesTexture);
		gl.deleteTexture(r.roadAlphaRadiansTexture);
		gl.deleteProgram(r.program);
		this.combinedRawFinalResources = null;
	}

	private createBuffer(byteLength: number): WebGLBuffer {
		const buf = this.gl.createBuffer();
		if (!buf) throw new Error('WebGL2: failed to create buffer');
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, buf);
		this.gl.bufferData(this.gl.ARRAY_BUFFER, byteLength, this.gl.DYNAMIC_DRAW);
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, null);
		return buf;
	}

	private rawConesUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
		const gl = this.gl;
		return {
			u_cityMatrices: gl.getUniformLocation(program, 'u_cityMatrices'),
			u_cityLinkAzimuths: gl.getUniformLocation(program, 'u_cityLinkAzimuths'),
			u_cityLinkAlphas: gl.getUniformLocation(program, 'u_cityLinkAlphas'),
			u_cityLinkRanges: gl.getUniformLocation(program, 'u_cityLinkRanges'),
			u_cityBaseAlphas: gl.getUniformLocation(program, 'u_cityBaseAlphas'),
			u_uniforms: gl.getUniformLocation(program, 'u_uniforms'),
			u_alphaParams: gl.getUniformLocation(program, 'u_alphaParams'),
		};
	}

	private intersectionUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
		const gl = this.gl;
		return {
			u_cityMatrices: gl.getUniformLocation(program, 'u_cityMatrices'),
			u_rawRimEcef: gl.getUniformLocation(program, 'u_rawRimEcef'),
			u_overlapCandidates: gl.getUniformLocation(program, 'u_overlapCandidates'),
			u_overlapCandidateCounts: gl.getUniformLocation(program, 'u_overlapCandidateCounts'),
			u_uniforms: gl.getUniformLocation(program, 'u_uniforms'),
			u_rawRimTextureSize: gl.getUniformLocation(program, 'u_rawRimTextureSize'),
		};
	}

	private finalUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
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

	private combinedRawIntersectionsUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
		const gl = this.gl;
		return {
			u_cityMatrices: gl.getUniformLocation(program, 'u_cityMatrices'),
			u_roadAlphaRadians: gl.getUniformLocation(program, 'u_roadAlphaRadians'),
			u_overlapCandidates: gl.getUniformLocation(program, 'u_overlapCandidates'),
			u_overlapCandidateCounts: gl.getUniformLocation(program, 'u_overlapCandidateCounts'),
			u_uniforms: gl.getUniformLocation(program, 'u_uniforms'),
		};
	}

	private combinedRawFinalUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
		const gl = this.gl;
		return {
			u_cityMatrices: gl.getUniformLocation(program, 'u_cityMatrices'),
			u_roadAlphaRadians: gl.getUniformLocation(program, 'u_roadAlphaRadians'),
			u_uniforms: gl.getUniformLocation(program, 'u_uniforms'),
			projection: gl.getUniformLocation(program, 'u_projection'),
			projection_settings_start_a: gl.getUniformLocation(program, 'u_projection_settings_start_a'),
			projection_settings_start_b: gl.getUniformLocation(program, 'u_projection_settings_start_b'),
			projection_settings_end_a: gl.getUniformLocation(program, 'u_projection_settings_end_a'),
			projection_settings_end_b: gl.getUniformLocation(program, 'u_projection_settings_end_b'),
		};
	}
}
