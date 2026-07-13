import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type {
	ConeGpuEngine,
	ConeGpuOutput,
	ConeGpuConeIntersectionsOutput,
	ConeIntersectionDispatchOptions,
} from './cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';
import {
	buildConeIntersectionUniformBlock,
	buildCombinedRawFinalUniformBlock,
	computeFinalConeGeometryByteLength,
	computeFinalConeUvsByteLength,
} from '../shared/final-cone-geometry';
import {
	readBackWebGl2Float32Buffer,
	composeWebGl2ShaderSourceWithVersion,
	stripWebGl2VersionDirective,
	createWebGl2Program,
} from '$lib/compute/webgl2/pass-utils';
import coneIntersectionsVertexWebGl2 from '$lib/compute/kernels/cone-intersections/webgl2.vert?raw';
import combinedRawFinalVertexWebGl2 from '$lib/compute/kernels/combined-raw-final/webgl2.vert?raw';
import projectionGlsl from '$lib/compute/kernels/shared/projection/webgl2.glsl?raw';

const TF_MINIMAL_FRAGMENT = `#version 300 es\nprecision highp float;\nvoid main() { discard; }`;

// ─────────────────────────────────────────────────────────────────────────────
// Cone intersections resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGl2ConeIntersectionsResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly outputTConesBuffer: WebGLBuffer;
	readonly outputWinningNeighborCityIndexesBuffer: WebGLBuffer | null;
	readonly outputWinningFaceIndexesBuffer: WebGLBuffer | null;
	readonly outputTestedFaceCountsBuffer: WebGLBuffer | null;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly cityMatricesTexture: WebGLTexture;
	readonly rawRimTexture: WebGLTexture;
	readonly overlapCandidatesTexture: WebGLTexture;
	readonly overlapCandidateCountsTexture: WebGLTexture;
	readonly pairInvariantsTexture: WebGLTexture;
	readonly stabilityLimit: number;
	readonly algorithmMode: number;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
	rawRimTextureWidth: number;
	rawRimTextureHeight: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Combined raw-cones + final-cones resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGl2CombinedRawFinalResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly geometryOutputBuffer: WebGLBuffer;
	readonly rimUvOutputBuffer: WebGLBuffer;
	readonly rawRimBuffer: WebGLBuffer;
	readonly tPaysBuffer: WebGLBuffer;
	readonly tConesBuffer: WebGLBuffer;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly cityMatricesTexture: WebGLTexture;
	cityCount: number;
	azimuthSampleCount: number;
}

export class WebGl2ConeGpuEngine implements ConeGpuEngine {
	readonly profile = 'webgl2' as const;

	private intersectionsResources: WebGl2ConeIntersectionsResources | null = null;
	private combinedRawFinalResources: WebGl2CombinedRawFinalResources | null = null;

	constructor(
		private readonly engine: AbstractEngine,
		private readonly gl: WebGL2RenderingContext,
	) {}

	// ═════════════════════════════════════════════════════════════════════════
	//  Cone intersections
	// ═════════════════════════════════════════════════════════════════════════

	async prepareConeIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: { includeDebugMetadata?: boolean; stabilityLimit?: number; algorithmMode?: number },
	): Promise<void> {
		this.disposeConeIntersections();
		const gl = this.gl;

		const includeDebugMetadata = options?.includeDebugMetadata === true;
		const stabilityLimit = options?.stabilityLimit ?? 32;
		const algorithmMode = options?.algorithmMode ?? 0;
		const debugDefine = includeDebugMetadata ? '#define DEBUG_INTERSECTION_METADATA\n' : '';
		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			debugDefine,
			stripWebGl2VersionDirective(coneIntersectionsVertexWebGl2),
		);
		const varyings = includeDebugMetadata
			? ['outTCones', 'outWinningNeighborCityIndex', 'outWinningFaceIndex', 'outTestedFaceCount']
			: ['outTCones'];

		const program = createWebGl2Program(
			gl,
			vertexSource,
			TF_MINIMAL_FRAGMENT,
			varyings,
		);

		const rayCount = cityCount * azimuthSampleCount;

		const outputTConesBuffer = this.createBuffer(rayCount * Float32Array.BYTES_PER_ELEMENT);
		const outputWinningNeighborCityIndexesBuffer = includeDebugMetadata ? this.createBuffer(rayCount * Float32Array.BYTES_PER_ELEMENT) : null;
		const outputWinningFaceIndexesBuffer = includeDebugMetadata ? this.createBuffer(rayCount * Float32Array.BYTES_PER_ELEMENT) : null;
		const outputTestedFaceCountsBuffer = includeDebugMetadata ? this.createBuffer(rayCount * Float32Array.BYTES_PER_ELEMENT) : null;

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
			outputTConesBuffer,
			outputWinningNeighborCityIndexesBuffer,
			outputWinningFaceIndexesBuffer,
			outputTestedFaceCountsBuffer,
			uniformLocations,
			cityMatricesTexture,
			rawRimTexture,
			overlapCandidatesTexture,
			overlapCandidateCountsTexture,
			pairInvariantsTexture,
			stabilityLimit,
			algorithmMode,
			cityCount,
			azimuthSampleCount,
			neighborLimit,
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
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, r.outputTConesBuffer);
		if (r.outputWinningNeighborCityIndexesBuffer && r.outputWinningFaceIndexesBuffer && r.outputTestedFaceCountsBuffer) {
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, r.outputWinningNeighborCityIndexesBuffer);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 2, r.outputWinningFaceIndexesBuffer);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 3, r.outputTestedFaceCountsBuffer);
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
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit, r.stabilityLimit, r.algorithmMode));
		gl.uniform2f(loc.u_rawRimTextureSize, rawRimTexWidth, rawRimTexHeight);

		gl.uniform1f(loc.u_stabilityLimit, r.stabilityLimit);
		gl.uniform1f(loc.u_algorithmMode, r.algorithmMode);

		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, rayCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);

		// Restore state
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		if (r.outputWinningNeighborCityIndexesBuffer && r.outputWinningFaceIndexesBuffer && r.outputTestedFaceCountsBuffer) {
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, null);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 2, null);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 3, null);
		}
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

		const winningDebug = r.outputWinningNeighborCityIndexesBuffer && r.outputWinningFaceIndexesBuffer && r.outputTestedFaceCountsBuffer
			? {
				winningNeighborCityIndexes: Uint32Array.from(
					readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, r.outputWinningNeighborCityIndexesBuffer, rayCount),
				),
				winningFaceIndexes: Uint32Array.from(
					readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, r.outputWinningFaceIndexesBuffer, rayCount),
				),
				testedFaceCounts: Uint32Array.from(
					readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, r.outputTestedFaceCountsBuffer, rayCount),
				),
			}
			: {};
		return {
			tCones: readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, r.outputTConesBuffer, rayCount),
			...winningDebug,
		};
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Combined raw-cones + final-cones
	// ═════════════════════════════════════════════════════════════════════════
	async prepareCombinedRawFinal(
		cityCount: number,
		azimuthSampleCount: number,
	): Promise<void> {
		this.disposeCombinedRawFinal();
		const gl = this.gl;
		const rayCount = cityCount * azimuthSampleCount;

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			stripWebGl2VersionDirective(projectionGlsl + '\n' + combinedRawFinalVertexWebGl2),
		);

		const program = createWebGl2Program(
			gl,
			vertexSource,
			TF_MINIMAL_FRAGMENT,
			['outGeometry', 'outRimUv'],
		);

		const geometryByteLength = computeFinalConeGeometryByteLength(cityCount, azimuthSampleCount);
		const geometryOutputBuffer = this.createBuffer(geometryByteLength);

		const rimUvByteLength = computeFinalConeUvsByteLength(cityCount, azimuthSampleCount);
		const rimUvOutputBuffer = this.createBuffer(rimUvByteLength);

		const rawRimBuffer = gl.createBuffer();
		if (!rawRimBuffer) throw new Error('WebGL2: failed to create rawRim buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, rawRimBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, rayCount * 4 * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_DRAW);

		const tPaysBuffer = gl.createBuffer();
		if (!tPaysBuffer) throw new Error('WebGL2: failed to create tPays buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, tPaysBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, rayCount * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_DRAW);

		const tConesBuffer = gl.createBuffer();
		if (!tConesBuffer) throw new Error('WebGL2: failed to create tCones buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, tConesBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, rayCount * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_DRAW);

		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create TF object');

		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, tPaysBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 0, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, tConesBuffer);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, rawRimBuffer);
		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);
		gl.bindVertexArray(null);

		const uniformLocations = this.combinedRawFinalUniformLocations(program);

		const cityMatricesTexture = gl.createTexture();
		if (!cityMatricesTexture) throw new Error('failed to create city matrices texture');
		gl.bindTexture(gl.TEXTURE_2D, cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, cityCount * 4, 1, 0, gl.RGBA, gl.FLOAT, null);
		gl.bindTexture(gl.TEXTURE_2D, null);

		this.combinedRawFinalResources = {
			program,
			transformFeedback,
			vertexArray,
			geometryOutputBuffer,
			rimUvOutputBuffer,
			rawRimBuffer,
			tPaysBuffer,
			tConesBuffer,
			uniformLocations,
			cityMatricesTexture,
			cityCount,
			azimuthSampleCount,
		};
	}

	async dispatchCombinedRawFinal(
		rawRimEcef: Float32Array,
		tPays: Float32Array,
		tCones: Float32Array,
		cityMatrices: Float32Array,
		uniforms: CombinedRawFinalInputUniforms,
	): Promise<ConeGpuOutput> {
		const r = this.combinedRawFinalResources;
		if (!r) throw new Error('Combined raw-final GPU engine not prepared');
		const gl = this.gl;

		const rayCount = r.cityCount * r.azimuthSampleCount;
		const toArrayBuffer = (value: Float32Array | ArrayBuffer, name: string): ArrayBuffer => {
			if (value instanceof ArrayBuffer) return value.slice(0);
			if (ArrayBuffer.isView(value)) {
				return new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice().buffer;
			}
			throw new Error(`dispatchCombinedRawFinal expected ${name} to be an ArrayBufferView`);
		};

		gl.bindBuffer(gl.ARRAY_BUFFER, r.rawRimBuffer);
		gl.bufferSubData(gl.ARRAY_BUFFER, 0, toArrayBuffer(rawRimEcef, 'rawRimEcef'));
		gl.bindBuffer(gl.ARRAY_BUFFER, r.tPaysBuffer);
		gl.bufferSubData(gl.ARRAY_BUFFER, 0, toArrayBuffer(tPays, 'tPays'));
		gl.bindBuffer(gl.ARRAY_BUFFER, r.tConesBuffer);
		gl.bufferSubData(gl.ARRAY_BUFFER, 0, toArrayBuffer(tCones, 'tCones'));

		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, r.cityCount * 4, 1, 0, gl.RGBA, gl.FLOAT, cityMatrices);

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, r.transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, r.geometryOutputBuffer);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, r.rimUvOutputBuffer);

		gl.bindVertexArray(r.vertexArray);
		gl.useProgram(r.program);

		const loc = r.uniformLocations;

		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.uniform1i(loc.u_cityMatrices, 0);

		const block = buildCombinedRawFinalUniformBlock(uniforms);
		gl.uniform4fv(loc.u_uniforms, block.subarray(0, 4));
		gl.uniform4fv(loc.u_coneParams, block.subarray(4, 8));
		gl.uniform4fv(loc.projection, block.subarray(8, 12));
		gl.uniform4fv(loc.projection_settings_start_a, block.subarray(12, 16));
		gl.uniform4fv(loc.projection_settings_start_b, block.subarray(16, 20));
		gl.uniform4fv(loc.projection_settings_end_a, block.subarray(20, 24));
		gl.uniform4fv(loc.projection_settings_end_b, block.subarray(24, 28));

		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, rayCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);

		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, null);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback as WebGLTransformFeedback | null);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

		const geometryData = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.geometryOutputBuffer, rayCount * 4,
		);

		const uvCount = r.cityCount * (r.azimuthSampleCount + 1) * 2;
		const uvsData = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.rimUvOutputBuffer, uvCount,
		);

		return { finalConeGeometry: geometryData, finalConeUvs: uvsData };
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Dispose
	// ═════════════════════════════════════════════════════════════════════════

	dispose(): void {
		this.disposeConeIntersections();
		this.disposeCombinedRawFinal();
	}

	private disposeConeIntersections(): void {
		if (!this.intersectionsResources) return;
		const r = this.intersectionsResources;
		const gl = this.gl;
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.outputTConesBuffer);
		gl.deleteTexture(r.cityMatricesTexture);
		gl.deleteTexture(r.rawRimTexture);
		gl.deleteTexture(r.overlapCandidatesTexture);
		gl.deleteTexture(r.overlapCandidateCountsTexture);
		gl.deleteProgram(r.program);
		this.intersectionsResources = null;
	}

	private disposeCombinedRawFinal(): void {
		if (!this.combinedRawFinalResources) return;
		const r = this.combinedRawFinalResources;
		const gl = this.gl;
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.geometryOutputBuffer);
		gl.deleteBuffer(r.rimUvOutputBuffer);
		gl.deleteBuffer(r.rawRimBuffer);
		gl.deleteBuffer(r.tPaysBuffer);
		gl.deleteBuffer(r.tConesBuffer);
		gl.deleteTexture(r.cityMatricesTexture);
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

	private intersectionUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
		const gl = this.gl;
		return {
			u_cityMatrices: gl.getUniformLocation(program, 'u_cityMatrices'),
			u_rawRimEcef: gl.getUniformLocation(program, 'u_rawRimEcef'),
			u_overlapCandidates: gl.getUniformLocation(program, 'u_overlapCandidates'),
			u_overlapCandidateCounts: gl.getUniformLocation(program, 'u_overlapCandidateCounts'),
			u_pairInvariants: gl.getUniformLocation(program, 'u_pairInvariants'),
			u_uniforms: gl.getUniformLocation(program, 'u_uniforms'),
			u_rawRimTextureSize: gl.getUniformLocation(program, 'u_rawRimTextureSize'),
			u_stabilityLimit: gl.getUniformLocation(program, 'u_stabilityLimit'),
			u_algorithmMode: gl.getUniformLocation(program, 'u_algorithmMode'),
		};
	}

	private combinedRawFinalUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
		const gl = this.gl;
		return {
			u_cityMatrices: gl.getUniformLocation(program, 'u_cityMatrices'),
			u_uniforms: gl.getUniformLocation(program, 'u_uniforms'),
			u_coneParams: gl.getUniformLocation(program, 'u_coneParams'),
			projection: gl.getUniformLocation(program, 'u_projection'),
			projection_settings_start_a: gl.getUniformLocation(program, 'u_projection_settings_start_a'),
			projection_settings_start_b: gl.getUniformLocation(program, 'u_projection_settings_start_b'),
			projection_settings_end_a: gl.getUniformLocation(program, 'u_projection_settings_end_a'),
			projection_settings_end_b: gl.getUniformLocation(program, 'u_projection_settings_end_b'),
		};
	}
}
