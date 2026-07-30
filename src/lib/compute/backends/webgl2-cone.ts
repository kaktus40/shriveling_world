import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { WebGLDataBuffer } from '@babylonjs/core/Meshes/WebGL/webGLDataBuffer';
import type {
	ConeGpuEngine,
	ConeGpuOutput,
	ConeGpuRawConesOutput,
	ConeGpuConeIntersectionsOutput,
	ConeIntersectionDispatchOptions,
	ComputeOutputMode,
	NativeConeRimHandle,
	NativeConeTConesHandle,
	TpaysDispatchInput,
} from './cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';
import {
	computeDynamicTownLinkLookupTables,
	computeAnnualEdgeConeLookupTables,
	type AnnualEdgeConeSamples,
} from '$lib/domain/precompute';
import {
	buildConeRawUniformBlock,
	buildConeIntersectionUniformBlock,
	buildCombinedRawFinalUniformBlock,
	computeRawRimTextureDimensions,
	computeFinalConeGeometryByteLength,
	computeFinalConeUvsByteLength,
} from '../shared/final-cone-geometry';
import {
	readBackWebGl2Float32Buffer,
	composeWebGl2ShaderSourceWithVersion,
	stripWebGl2VersionDirective,
	createWebGl2Program,
	createWebGl2Texture2D,
	createWebGl2FramebufferForTexture,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2VertexArray,
	ensureWebGl2FloatRenderTargets,
	readBackWebGl2Float32Texture,
	createWebGl2UintTexture2D,
} from '$lib/compute/webgl2/pass-utils';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/precompute';
import type { PreparedDataset } from '$lib/domain/data';
import { computeStaticTownPrecomputeWithWebGl2 } from './static-town-runtime';
import rawConesVertexWebGl2 from '$lib/compute/kernels/raw-cones/webgl2.vert?raw';
import rawConesFragmentWebGl2 from '$lib/compute/kernels/raw-cones/webgl2.frag?raw';
import tpaysVertexWebGl2 from '$lib/compute/kernels/country-ray-cast/webgl2.vert?raw';
import coneIntersectionsVertexWebGl2 from '$lib/compute/kernels/cone-intersections/webgl2.vert?raw';
import finalConesVertexWebGl2 from '$lib/compute/kernels/final-cones/webgl2.vert?raw';
import projectionGlsl from '$lib/compute/kernels/shared/projection/webgl2.glsl?raw';

const TF_MINIMAL_FRAGMENT = `#version 300 es\nprecision highp float;\nvoid main() { discard; }`;

// ─────────────────────────────────────────────────────────────────────────────
// Cone intersections resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGl2RawConesResources {
	readonly program: WebGLProgram;
	readonly framebuffer: WebGLFramebuffer;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly fullscreenQuadBuffer: WebGLBuffer;
	readonly rawRimTexture: WebGLTexture;
	readonly cityMatricesTexture: WebGLTexture;
	readonly cityLinksTexture: WebGLTexture;
	readonly cityPrevLinkIndexBySampleTexture: WebGLTexture;
	readonly cityNextLinkIndexBySampleTexture: WebGLTexture;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	cityCount: number;
	azimuthSampleCount: number;
	rawRimTextureWidth: number;
	rawRimTextureHeight: number;
}

interface RawConesLookupCache {
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly cityLinkCount: number;
	readonly terrestrialLinks: Float32Array;
	readonly cityPrevLinkIndexBySample: Uint32Array;
	readonly cityNextLinkIndexBySample: Uint32Array;
}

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
	readonly stabilityLimit: number;
	readonly algorithmMode: number;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
	rawRimTextureWidth: number;
	rawRimTextureHeight: number;
}

// ─────────────────────────────────────────────────────────────────────────────
	// Final cones resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGl2CombinedRawFinalResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly geometryOutputBuffer: WebGLBuffer;
	readonly rimUvOutputBuffer: WebGLBuffer;
	readonly rawRimTexture: WebGLTexture;
	readonly rawRimTextureWidth: number;
	readonly rawRimTextureHeight: number;
	readonly usesSharedRawRimTexture: boolean;
	readonly tPaysBuffer: WebGLBuffer;
	readonly tConesBuffer: WebGLBuffer;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly cityMatricesTexture: WebGLTexture;
	cityCount: number;
	azimuthSampleCount: number;
}

export class WebGl2ConeGpuEngine implements ConeGpuEngine {
	readonly profile = 'webgl2' as const;

	private rawConesResources: WebGl2RawConesResources | null = null;
	private rawConesLookupCache: RawConesLookupCache | null = null;
	private intersectionsResources: WebGl2ConeIntersectionsResources | null = null;
	private combinedRawFinalResources: WebGl2CombinedRawFinalResources | null = null;
	private staticTownPrecompute: StaticTownPrecompute | null = null;

	constructor(
		private readonly engine: AbstractEngine,
		private readonly gl: WebGL2RenderingContext,
	) {}

	async setStaticTownPrecompute(staticTown: StaticTownPrecompute): Promise<void> {
		this.staticTownPrecompute = staticTown;
		if (this.rawConesResources) {
			const gl = this.gl;
			gl.bindTexture(gl.TEXTURE_2D, this.rawConesResources.cityMatricesTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, staticTown.cityNed2EcefMatrices.length / 4, 1, 0, gl.RGBA, gl.FLOAT, staticTown.cityNed2EcefMatrices);
			gl.bindTexture(gl.TEXTURE_2D, null);
		}
		if (this.intersectionsResources) {
			const gl = this.gl;
			gl.bindTexture(gl.TEXTURE_2D, this.intersectionsResources.cityMatricesTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, staticTown.cityNed2EcefMatrices.length / 4, 1, 0, gl.RGBA, gl.FLOAT, staticTown.cityNed2EcefMatrices);
			gl.bindTexture(gl.TEXTURE_2D, this.intersectionsResources.overlapCandidatesTexture);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, staticTown.cityCount * staticTown.neighborLimit, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, staticTown.overlapCandidates);
			gl.bindTexture(gl.TEXTURE_2D, this.intersectionsResources.overlapCandidateCountsTexture);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, staticTown.cityCount, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, staticTown.overlapCandidateCounts);
			gl.bindTexture(gl.TEXTURE_2D, null);
		}
		if (this.combinedRawFinalResources) {
			const gl = this.gl;
			gl.bindTexture(gl.TEXTURE_2D, this.combinedRawFinalResources.cityMatricesTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, staticTown.cityNed2EcefMatrices.length / 4, 1, 0, gl.RGBA, gl.FLOAT, staticTown.cityNed2EcefMatrices);
			gl.bindTexture(gl.TEXTURE_2D, null);
		}
	}

	async computeStaticTown(preparedDataset: PreparedDataset, sectorCount: number, neighborLimit: number): Promise<StaticTownPrecompute> {
		return computeStaticTownPrecomputeWithWebGl2(this.gl, preparedDataset, sectorCount, neighborLimit);
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Raw cones
	// ═════════════════════════════════════════════════════════════════════════

	async prepareRawCones(cityCount: number, azimuthSampleCount: number): Promise<void> {
		if (
			this.rawConesResources
			&& this.rawConesResources.cityCount === cityCount
			&& this.rawConesResources.azimuthSampleCount === azimuthSampleCount
		) {
			return;
		}
		this.disposeRawCones();
		const gl = this.gl;
		ensureWebGl2FloatRenderTargets(gl);

		const rawRimTextureDimensions = computeRawRimTextureDimensions(cityCount, azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));
		const rawRimTextureWidth = rawRimTextureDimensions.width;
		const rawRimTextureHeight = rawRimTextureDimensions.height;

		const program = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(rawConesVertexWebGl2)),
			composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(rawConesFragmentWebGl2)),
			[],
		);

		const framebuffer = gl.createFramebuffer();
		if (!framebuffer) throw new Error('WebGL2: failed to create raw-cones framebuffer');

		const rawRimTexture = createWebGl2Texture2D(gl, gl.RGBA32F, rawRimTextureWidth, rawRimTextureHeight, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		const fullscreenQuadBuffer = createWebGl2FullscreenQuadBuffer(gl);
		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create raw-cones VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, fullscreenQuadBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		gl.bindVertexArray(null);

		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rawRimTexture, 0);
		gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			throw new Error('WebGL2: raw-cones framebuffer incomplete');
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);

		const cityMatricesTexture = createWebGl2Texture2D(
			gl,
			gl.RGBA32F,
			cityCount * 4,
			1,
			gl.RGBA,
			gl.FLOAT,
			this.staticTownPrecompute?.cityNed2EcefMatrices.subarray(0, cityCount * 16) ?? (null as unknown as Float32Array),
		);
		const cityLinksTexture = gl.createTexture();
		if (!cityLinksTexture) throw new Error('failed to create raw-cones cityLinks texture');
		const cityPrevLinkIndexBySampleTexture = createWebGl2UintTexture2D(
			gl,
			gl.R32UI,
			gl.RED_INTEGER,
			azimuthSampleCount,
			cityCount,
			new Uint32Array(cityCount * azimuthSampleCount),
		);
		const cityNextLinkIndexBySampleTexture = createWebGl2UintTexture2D(
			gl,
			gl.R32UI,
			gl.RED_INTEGER,
			azimuthSampleCount,
			cityCount,
			new Uint32Array(cityCount * azimuthSampleCount),
		);

		this.rawConesResources = {
			program,
			framebuffer,
			vertexArray,
			fullscreenQuadBuffer,
			rawRimTexture,
			cityMatricesTexture,
			cityLinksTexture,
			cityPrevLinkIndexBySampleTexture,
			cityNextLinkIndexBySampleTexture,
			uniformLocations: this.rawConeUniformLocations(program),
			cityCount,
			azimuthSampleCount,
			rawRimTextureWidth,
			rawRimTextureHeight,
		};
		this.rawConesLookupCache = null;
	}

	async dispatchRawCones(
		staticTown: StaticTownPrecompute,
		dynamicTown: DynamicTownPrecompute,
		coneLengthMeters: number,
		annualConeSamples: AnnualEdgeConeSamples | undefined,
		attenuationRadians?: number,
		options?: { readonly mode?: ComputeOutputMode },
	): Promise<ConeGpuRawConesOutput> {
		const r = this.rawConesResources;
		if (!r) throw new Error('Raw-cones GPU engine not prepared');
		const gl = this.gl;

		const cityCount = Math.min(staticTown.cityNed2EcefMatrices.length / 16, Math.floor(dynamicTown.cityLinkRanges.length / 2));
		const matrixTexels = cityCount * 4;
		const terrestrialLinks = annualConeSamples
			? (() => {
				const links = new Float32Array(annualConeSamples.edgeAzimuthRadians.length * 2);
				for (let linkIndex = 0; linkIndex < annualConeSamples.edgeAzimuthRadians.length; linkIndex += 1) {
					links[linkIndex * 2] = annualConeSamples.edgeAzimuthRadians[linkIndex] ?? 0;
					links[linkIndex * 2 + 1] = annualConeSamples.edgeAlphaRadians[linkIndex] ?? dynamicTown.roadAlpha;
				}
				return links;
			})()
			: dynamicTown.terrestrialLinks;
		const lookupTables = this.rawConesLookupCache
			&& this.rawConesLookupCache.cityCount === cityCount
			&& this.rawConesLookupCache.azimuthSampleCount === r.azimuthSampleCount
			&& this.rawConesLookupCache.cityLinkCount === Math.floor(terrestrialLinks.length / 2)
			? this.rawConesLookupCache
			: (() => {
				const tables = annualConeSamples
					? computeAnnualEdgeConeLookupTables(annualConeSamples, r.azimuthSampleCount)
					: computeDynamicTownLinkLookupTables(dynamicTown, r.azimuthSampleCount);
				this.rawConesLookupCache = {
					cityCount,
					azimuthSampleCount: r.azimuthSampleCount,
					cityLinkCount: Math.floor(terrestrialLinks.length / 2),
					terrestrialLinks,
					cityPrevLinkIndexBySample: tables.cityPrevLinkIndexBySample,
					cityNextLinkIndexBySample: tables.cityNextLinkIndexBySample,
				};
				return this.rawConesLookupCache;
			})()!;
		const rawRimTextureDimensions = computeRawRimTextureDimensions(cityCount, r.azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));

		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, matrixTexels, 1, 0, gl.RGBA, gl.FLOAT, staticTown.cityNed2EcefMatrices.subarray(0, cityCount * 16));
		gl.bindTexture(gl.TEXTURE_2D, null);

		const linkTexels = terrestrialLinks.length;
		gl.bindTexture(gl.TEXTURE_2D, r.cityLinksTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, linkTexels / 2, 1, 0, gl.RG, gl.FLOAT, terrestrialLinks);
		gl.bindTexture(gl.TEXTURE_2D, null);

		gl.bindTexture(gl.TEXTURE_2D, r.cityPrevLinkIndexBySampleTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.R32UI,
			r.azimuthSampleCount,
			cityCount,
			0,
			gl.RED_INTEGER,
			gl.UNSIGNED_INT,
			lookupTables.cityPrevLinkIndexBySample.subarray(0, cityCount * r.azimuthSampleCount),
		);
		gl.bindTexture(gl.TEXTURE_2D, null);

		gl.bindTexture(gl.TEXTURE_2D, r.cityNextLinkIndexBySampleTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.R32UI,
			r.azimuthSampleCount,
			cityCount,
			0,
			gl.RED_INTEGER,
			gl.UNSIGNED_INT,
			lookupTables.cityNextLinkIndexBySample.subarray(0, cityCount * r.azimuthSampleCount),
		);
		gl.bindTexture(gl.TEXTURE_2D, null);

		const uniforms = buildConeRawUniformBlock(
			cityCount,
			r.azimuthSampleCount,
			coneLengthMeters,
			dynamicTown.roadAlpha,
			attenuationRadians ?? 0.2617993878,
			rawRimTextureDimensions.width,
			rawRimTextureDimensions.height,
		);
		const loc = r.uniformLocations;
		gl.useProgram(r.program);
		gl.uniform4fv(loc.u_uniforms, uniforms.subarray(0, 4));
		gl.uniform4fv(loc.u_coneParams, uniforms.subarray(4, 8));

		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.uniform1i(loc.u_cityMatrices, 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, r.cityLinksTexture);
		gl.uniform1i(loc.u_cityLinks, 1);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, r.cityPrevLinkIndexBySampleTexture);
		gl.uniform1i(loc.u_cityPrevLinkIndexBySample, 2);
		gl.activeTexture(gl.TEXTURE3);
		gl.bindTexture(gl.TEXTURE_2D, r.cityNextLinkIndexBySampleTexture);
		gl.uniform1i(loc.u_cityNextLinkIndexBySample, 3);

		gl.bindFramebuffer(gl.FRAMEBUFFER, r.framebuffer);
		gl.viewport(0, 0, r.rawRimTextureWidth, r.rawRimTextureHeight);
		gl.useProgram(r.program);
		gl.bindVertexArray(r.vertexArray);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.bindVertexArray(null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		if (options?.mode === 'native') {
			const rawConeRimEcef: NativeConeRimHandle = r.rawRimTexture;
			return {
				kind: 'native',
				cityCount,
				azimuthSampleCount: r.azimuthSampleCount,
				coneLengthMeters,
				attenuationRadians,
				rawConeRimEcef,
				coneAlphaRadians: new Float32Array(cityCount * r.azimuthSampleCount).fill(dynamicTown.roadAlpha),
			};
		}

		return {
			kind: 'readback',
			cityCount,
			azimuthSampleCount: r.azimuthSampleCount,
			coneLengthMeters,
			attenuationRadians,
			rawConeRimEcef: readBackWebGl2Float32Texture(gl, r.framebuffer, 0, r.rawRimTextureWidth, r.rawRimTextureHeight).subarray(0, cityCount * r.azimuthSampleCount * 4),
			coneAlphaRadians: new Float32Array(cityCount * r.azimuthSampleCount).fill(dynamicTown.roadAlpha),
		};
	}

	async dispatchTpays(input: TpaysDispatchInput): Promise<Float32Array> {
		const gl = this.gl;
		const cityCount = input.preparedDataset.cities.length;
		const azimuthSampleCount = input.azimuthSampleCount;
		const rayCount = cityCount * azimuthSampleCount;
		if (cityCount === 0 || azimuthSampleCount <= 0) {
			return new Float32Array(0);
		}
		if (
			!input.cityContourIndexes ||
			!input.countryContourNVectorBuffer ||
			!input.countryContourOffsets ||
			!input.countryContourSizes
		) {
			throw new Error('WebGL2 Tpays requires country contour buffers');
		}

		const cityData = new Float32Array(cityCount * 4);
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			const city = input.preparedDataset.cities[cityIndex];
			if (!city) continue;
			const offset = cityIndex * 4;
			cityData[offset] = city.longitudeRadians;
			cityData[offset + 1] = city.latitudeRadians;
			cityData[offset + 2] = input.cityContourIndexes[cityIndex] ?? -1;
			cityData[offset + 3] = 0;
		}

		const contourCount = input.countryContourOffsets.length;
		const contourMeta = new Float32Array(contourCount * 4);
		for (let contourIndex = 0; contourIndex < contourCount; contourIndex += 1) {
			const offset = contourIndex * 4;
			contourMeta[offset] = input.countryContourOffsets[contourIndex] ?? -1;
			contourMeta[offset + 1] = input.countryContourSizes[contourIndex] ?? 0;
			contourMeta[offset + 2] = 0;
			contourMeta[offset + 3] = 0;
		}

		const cityDataTexture = createWebGl2Texture2D(gl, gl.RGBA32F, cityCount, 1, gl.RGBA, gl.FLOAT, cityData);
		const contourMetaTexture = createWebGl2Texture2D(gl, gl.RGBA32F, contourCount, 1, gl.RGBA, gl.FLOAT, contourMeta);
		const contourNVectorCount = input.countryContourNVectorBuffer.length / 4;
		const contourNVectorTexture = createWebGl2Texture2D(gl, gl.RGBA32F, contourNVectorCount, 1, gl.RGBA, gl.FLOAT, input.countryContourNVectorBuffer);
		const outputBuffer = gl.createBuffer();
		if (!outputBuffer) throw new Error('WebGL2: failed to create Tpays output buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, rayCount * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_READ);

		const program = createWebGl2Program(gl, tpaysVertexWebGl2, TF_MINIMAL_FRAGMENT, ['out_tpays']);
		const vertexArray = createWebGl2VertexArray(gl);
		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create Tpays transform feedback');

		const locCityData = gl.getUniformLocation(program, 'u_city_data');
		const locContourMeta = gl.getUniformLocation(program, 'u_contour_meta');
		const locContourNvectors = gl.getUniformLocation(program, 'u_contour_nvectors');
		const locAzimuthSampleCount = gl.getUniformLocation(program, 'u_azimuth_sample_count');

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

		try {
			gl.useProgram(program);
			gl.uniform1i(locCityData, 0);
			gl.uniform1i(locContourMeta, 1);
			gl.uniform1i(locContourNvectors, 2);
			gl.uniform1i(locAzimuthSampleCount, azimuthSampleCount);

			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, cityDataTexture);
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, contourMetaTexture);
			gl.activeTexture(gl.TEXTURE2);
			gl.bindTexture(gl.TEXTURE_2D, contourNVectorTexture);

			gl.bindVertexArray(vertexArray);
			gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);
			gl.enable(gl.RASTERIZER_DISCARD);
			gl.beginTransformFeedback(gl.POINTS);
			gl.drawArrays(gl.POINTS, 0, rayCount);
			gl.endTransformFeedback();
			gl.disable(gl.RASTERIZER_DISCARD);

			return readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, outputBuffer, rayCount);
		} finally {
			gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
			gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback as WebGLTransformFeedback | null);
			gl.useProgram(savedProgram as WebGLProgram | null);
			gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);
			gl.deleteTransformFeedback(transformFeedback);
			gl.deleteVertexArray(vertexArray);
			gl.deleteBuffer(outputBuffer);
			gl.deleteTexture(cityDataTexture);
			gl.deleteTexture(contourMetaTexture);
			gl.deleteTexture(contourNVectorTexture);
		}
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Cone intersections
	// ═════════════════════════════════════════════════════════════════════════

	async prepareConeIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: { includeDebugMetadata?: boolean; stabilityLimit?: number; algorithmMode?: number },
	): Promise<void> {
		const includeDebugMetadata = options?.includeDebugMetadata === true;
		const stabilityLimit = options?.stabilityLimit ?? 32;
		const algorithmMode = options?.algorithmMode ?? 0;
		if (
			this.intersectionsResources
			&& this.intersectionsResources.cityCount === cityCount
			&& this.intersectionsResources.azimuthSampleCount === azimuthSampleCount
			&& this.intersectionsResources.neighborLimit === neighborLimit
			&& this.intersectionsResources.stabilityLimit === stabilityLimit
			&& this.intersectionsResources.algorithmMode === algorithmMode
			&& Boolean(this.intersectionsResources.outputWinningNeighborCityIndexesBuffer) === includeDebugMetadata
		) {
			return;
		}
		this.disposeConeIntersections();
		const gl = this.gl;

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

		const cityMatricesTexture = createWebGl2Texture2D(
			gl,
			gl.RGBA32F,
			cityCount * 4,
			1,
			gl.RGBA,
			gl.FLOAT,
			this.staticTownPrecompute?.cityNed2EcefMatrices.subarray(0, cityCount * 16) ?? (null as unknown as Float32Array),
		);
		const rawRimTexture = gl.createTexture();
		if (!rawRimTexture) throw new Error('failed to create raw rim texture');
		const overlapCandidatesTexture = createWebGl2UintTexture2D(
			gl,
			gl.R32UI,
			gl.RED_INTEGER,
			cityCount * neighborLimit,
			1,
			this.staticTownPrecompute?.overlapCandidates.subarray(0, cityCount * neighborLimit) ?? new Uint32Array(cityCount * neighborLimit),
		);
		const overlapCandidateCountsTexture = createWebGl2UintTexture2D(
			gl,
			gl.R32UI,
			gl.RED_INTEGER,
			cityCount,
			1,
			this.staticTownPrecompute?.overlapCandidateCounts.subarray(0, cityCount) ?? new Uint32Array(cityCount),
		);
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
		rawRimEcef: Float32Array | ConeGpuRawConesOutput | undefined,
		overlapCandidates: Uint32Array,
		overlapCandidateCounts: Uint32Array,
		options?: ConeIntersectionDispatchOptions,
	): Promise<ConeGpuConeIntersectionsOutput> {
		const r = this.intersectionsResources;
		if (!r) throw new Error('Cone-intersections GPU engine not prepared');
		const gl = this.gl;
		const rayCount = r.cityCount * r.azimuthSampleCount;

		const rawNative = !!rawRimEcef && typeof rawRimEcef === 'object' && 'kind' in rawRimEcef && rawRimEcef.kind === 'native';
		const sharedRawCones = (!rawNative && !rawRimEcef) && this.rawConesResources
			&& this.rawConesResources.cityCount === r.cityCount
			&& this.rawConesResources.azimuthSampleCount === r.azimuthSampleCount
			? this.rawConesResources
			: null;
		const sharedRawTexture = rawNative ? (sharedRawCones?.rawRimTexture ?? r.rawRimTexture) : rawRimEcef ? null : sharedRawCones?.rawRimTexture ?? null;
		const rawRimTextureDimensions = sharedRawCones
			? { width: sharedRawCones.rawRimTextureWidth, height: sharedRawCones.rawRimTextureHeight }
			: computeRawRimTextureDimensions(r.cityCount, r.azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));

		// Upload raw rim (may need 2D packing)
		if (!sharedRawTexture) {
			if (!rawRimEcef || typeof rawRimEcef === 'object') {
				throw new Error('Cone-intersections GPU engine needs raw rim data or a prepared raw-cones stage');
			}
			const rawRimData = rawRimEcef as Float32Array;
			gl.bindTexture(gl.TEXTURE_2D, r.rawRimTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			const rawRimTexelCount = rawRimTextureDimensions.width * rawRimTextureDimensions.height;
			const rawRimTextureData = rawRimData.length === rawRimTexelCount * 4
				? rawRimData
				: (() => {
						const padded = new Float32Array(rawRimTexelCount * 4);
						padded.set(rawRimData);
						return padded;
					})();
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, rawRimTextureDimensions.width, rawRimTextureDimensions.height, 0, gl.RGBA, gl.FLOAT, rawRimTextureData);
			gl.bindTexture(gl.TEXTURE_2D, null);
		}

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
		gl.bindTexture(gl.TEXTURE_2D, sharedRawTexture ?? r.rawRimTexture);
		gl.uniform1i(loc.u_rawRimEcef, 1);

		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidatesTexture);
		gl.uniform1i(loc.u_overlapCandidates, 2);

		gl.activeTexture(gl.TEXTURE3);
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidateCountsTexture);
		gl.uniform1i(loc.u_overlapCandidateCounts, 3);

		gl.uniform4fv(loc.u_uniforms,
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit, r.stabilityLimit, r.algorithmMode));
			gl.uniform2f(loc.u_rawRimTextureSize, rawRimTextureDimensions.width, rawRimTextureDimensions.height);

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

		if (options?.mode === 'native') {
			const tCones: NativeConeTConesHandle = {
				kind: 'native',
				dataBuffer: new WebGLDataBuffer(r.outputTConesBuffer),
				vertexCount: rayCount,
			};
			return {
				kind: 'native',
				tCones,
				rawConeRimEcef: sharedRawTexture ?? r.rawRimTexture,
			};
		}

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
			kind: 'readback',
			tCones: readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, r.outputTConesBuffer, rayCount),
			rawConeRimEcef: (typeof rawRimEcef === 'object' ? new Float32Array(0) : rawRimEcef) ?? new Float32Array(0),
			...winningDebug,
		};
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Final cones
	// ═════════════════════════════════════════════════════════════════════════
	async prepareFinalCones(
		cityCount: number,
		azimuthSampleCount: number,
	): Promise<void> {
		if (
			this.combinedRawFinalResources
			&& this.combinedRawFinalResources.cityCount === cityCount
			&& this.combinedRawFinalResources.azimuthSampleCount === azimuthSampleCount
		) {
			return;
		}
		this.disposeFinalCones();
		const gl = this.gl;
		const rayCount = cityCount * azimuthSampleCount;
		const usesSharedRawRimTexture = !!this.rawConesResources
			&& this.rawConesResources.cityCount === cityCount
			&& this.rawConesResources.azimuthSampleCount === azimuthSampleCount;
		const rawRimTextureDimensions = usesSharedRawRimTexture
			? { width: this.rawConesResources!.rawRimTextureWidth, height: this.rawConesResources!.rawRimTextureHeight }
			: computeRawRimTextureDimensions(cityCount, azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			stripWebGl2VersionDirective(projectionGlsl + '\n' + finalConesVertexWebGl2),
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

		const rawRimTexture = usesSharedRawRimTexture
			? this.rawConesResources!.rawRimTexture
			: createWebGl2Texture2D(gl, gl.RGBA32F, rawRimTextureDimensions.width, rawRimTextureDimensions.height, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		if (!usesSharedRawRimTexture) {
			gl.bindTexture(gl.TEXTURE_2D, rawRimTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, rawRimTextureDimensions.width, rawRimTextureDimensions.height, 0, gl.RGBA, gl.FLOAT, null);
			gl.bindTexture(gl.TEXTURE_2D, null);
		}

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
		gl.bindVertexArray(null);

		const uniformLocations = this.combinedRawFinalUniformLocations(program);

		const cityMatricesTexture = createWebGl2Texture2D(
			gl,
			gl.RGBA32F,
			cityCount * 4,
			1,
			gl.RGBA,
			gl.FLOAT,
			this.staticTownPrecompute?.cityNed2EcefMatrices.subarray(0, cityCount * 16) ?? (null as unknown as Float32Array),
		);

		this.combinedRawFinalResources = {
			program,
			transformFeedback,
			vertexArray,
			geometryOutputBuffer,
			rimUvOutputBuffer,
			rawRimTexture,
			rawRimTextureWidth: rawRimTextureDimensions.width,
			rawRimTextureHeight: rawRimTextureDimensions.height,
			usesSharedRawRimTexture,
			tPaysBuffer,
			tConesBuffer,
			uniformLocations,
			cityMatricesTexture,
			cityCount,
			azimuthSampleCount,
		};
	}

	async dispatchFinalCones(
		rawRimEcef: Float32Array | ConeGpuRawConesOutput | undefined,
		tPays: Float32Array,
		tCones: Float32Array | ConeGpuConeIntersectionsOutput,
		cityMatrices: Float32Array,
		uniforms: CombinedRawFinalInputUniforms,
		options?: { readonly mode?: 'native' | 'readback' },
	): Promise<ConeGpuOutput> {
		const r = this.combinedRawFinalResources;
		if (!r) throw new Error('Final cones GPU engine not prepared');
		const gl = this.gl;
		const rayCount = r.cityCount * r.azimuthSampleCount;

		const toArrayBuffer = (value: Float32Array | ArrayBuffer, name: string): ArrayBuffer => {
			if (value instanceof ArrayBuffer) return value.slice(0);
			if (ArrayBuffer.isView(value)) {
				return new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice().buffer;
			}
			throw new Error(`dispatchFinalCones expected ${name} to be an ArrayBufferView`);
		};

		const rawNative = !!rawRimEcef && typeof rawRimEcef === 'object' && 'kind' in rawRimEcef && rawRimEcef.kind === 'native';
		const tConesNative = !!tCones && typeof tCones === 'object' && 'kind' in tCones && tCones.kind === 'native';
		const sharedRawCones = (!rawNative && !rawRimEcef) && this.rawConesResources
			&& this.rawConesResources.cityCount === r.cityCount
			&& this.rawConesResources.azimuthSampleCount === r.azimuthSampleCount
			? this.rawConesResources
			: null;
		const rawTexture = rawNative ? (sharedRawCones?.rawRimTexture ?? r.rawRimTexture) : rawRimEcef ? r.rawRimTexture : sharedRawCones?.rawRimTexture ?? r.rawRimTexture;
		const rawTextureDimensions = rawRimEcef && !rawNative
			? { width: r.rawRimTextureWidth, height: r.rawRimTextureHeight }
			: sharedRawCones
				? { width: sharedRawCones.rawRimTextureWidth, height: sharedRawCones.rawRimTextureHeight }
				: computeRawRimTextureDimensions(r.cityCount, r.azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));
		if (rawRimEcef && !rawNative) {
			const rawRimData = rawRimEcef as Float32Array;
			gl.bindTexture(gl.TEXTURE_2D, rawTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			const rawTexelCount = rawTextureDimensions.width * rawTextureDimensions.height;
			const padded = rawRimData.length === rawTexelCount * 4
				? rawRimData
				: (() => {
					const data = new Float32Array(rawTexelCount * 4);
					data.set(rawRimData);
					return data;
				})();
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, rawTextureDimensions.width, rawTextureDimensions.height, 0, gl.RGBA, gl.FLOAT, padded);
			gl.bindTexture(gl.TEXTURE_2D, null);
		} else if (!sharedRawCones && !rawNative) {
			throw new Error('Final cones GPU engine needs raw rim data or a prepared raw-cones stage');
		}
		gl.bindBuffer(gl.ARRAY_BUFFER, r.tPaysBuffer);
		gl.bufferSubData(gl.ARRAY_BUFFER, 0, toArrayBuffer(tPays, 'tPays'));
		if (!tConesNative) {
			gl.bindBuffer(gl.ARRAY_BUFFER, r.tConesBuffer);
			gl.bufferSubData(gl.ARRAY_BUFFER, 0, toArrayBuffer(tCones as Float32Array, 'tCones'));
		}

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

		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, rawTexture);
		gl.uniform1i(loc.u_rawRimEcef, 1);

		const block = buildCombinedRawFinalUniformBlock(uniforms);
		gl.uniform4fv(loc.u_uniforms, block.subarray(0, 4));
		gl.uniform4fv(loc.u_coneParams, block.subarray(4, 8));
		gl.uniform4fv(loc.projection, block.subarray(8, 12));
		gl.uniform4fv(loc.projection_settings_start_a, block.subarray(12, 16));
		gl.uniform4fv(loc.projection_settings_start_b, block.subarray(16, 20));
		gl.uniform4fv(loc.projection_settings_end_a, block.subarray(20, 24));
		gl.uniform4fv(loc.projection_settings_end_b, block.subarray(24, 28));
		gl.uniform2f(loc.u_rawRimTextureSize, rawTextureDimensions.width, rawTextureDimensions.height);

		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, rayCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);

		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, null);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback as WebGLTransformFeedback | null);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

		if (options?.mode !== 'readback') {
			return {
				kind: 'native',
				finalConeGeometry: {
					kind: 'native',
					dataBuffer: new WebGLDataBuffer(r.geometryOutputBuffer),
					vertexCount: rayCount * 3,
				},
				finalConeUvs: {
					kind: 'native',
					dataBuffer: new WebGLDataBuffer(r.rimUvOutputBuffer),
					vertexCount: r.cityCount * (r.azimuthSampleCount + 1) * 2,
				},
			};
		}

		const geometryData = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.geometryOutputBuffer, rayCount * 4,
		);

		const uvCount = r.cityCount * (r.azimuthSampleCount + 1) * 2;
		const uvsData = readBackWebGl2Float32Buffer(
			gl, gl.ARRAY_BUFFER, r.rimUvOutputBuffer, uvCount,
		);

		return { kind: 'float32', finalConeGeometry: geometryData, finalConeUvs: uvsData };
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Dispose
	// ═════════════════════════════════════════════════════════════════════════

	dispose(): void {
		this.disposeRawCones();
		this.disposeConeIntersections();
		this.disposeFinalCones();
	}

	private disposeRawCones(): void {
		if (!this.rawConesResources) return;
		const r = this.rawConesResources;
		const gl = this.gl;
		gl.deleteFramebuffer(r.framebuffer);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.fullscreenQuadBuffer);
		gl.deleteTexture(r.rawRimTexture);
		gl.deleteTexture(r.cityMatricesTexture);
		gl.deleteTexture(r.cityLinksTexture);
		gl.deleteTexture(r.cityPrevLinkIndexBySampleTexture);
		gl.deleteTexture(r.cityNextLinkIndexBySampleTexture);
		gl.deleteProgram(r.program);
		this.rawConesResources = null;
		this.rawConesLookupCache = null;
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

	private disposeFinalCones(): void {
		if (!this.combinedRawFinalResources) return;
		const r = this.combinedRawFinalResources;
		const gl = this.gl;
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.geometryOutputBuffer);
		gl.deleteBuffer(r.rimUvOutputBuffer);
		if (!r.usesSharedRawRimTexture) {
			gl.deleteTexture(r.rawRimTexture);
		}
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
			u_uniforms: gl.getUniformLocation(program, 'u_uniforms'),
			u_rawRimTextureSize: gl.getUniformLocation(program, 'u_rawRimTextureSize'),
			u_stabilityLimit: gl.getUniformLocation(program, 'u_stabilityLimit'),
			u_algorithmMode: gl.getUniformLocation(program, 'u_algorithmMode'),
		};
	}

	private rawConeUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
		const gl = this.gl;
		return {
			u_cityMatrices: gl.getUniformLocation(program, 'u_cityMatrices'),
			u_cityLinks: gl.getUniformLocation(program, 'u_cityLinks'),
			u_cityPrevLinkIndexBySample: gl.getUniformLocation(program, 'u_cityPrevLinkIndexBySample'),
			u_cityNextLinkIndexBySample: gl.getUniformLocation(program, 'u_cityNextLinkIndexBySample'),
			u_uniforms: gl.getUniformLocation(program, 'u_uniforms'),
			u_coneParams: gl.getUniformLocation(program, 'u_coneParams'),
		};
	}

	private combinedRawFinalUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
		const gl = this.gl;
		return {
			u_cityMatrices: gl.getUniformLocation(program, 'u_cityMatrices'),
			u_rawRimEcef: gl.getUniformLocation(program, 'u_rawRimEcef'),
			u_rawRimTextureSize: gl.getUniformLocation(program, 'u_rawRimTextureSize'),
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
