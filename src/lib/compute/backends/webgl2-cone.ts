import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { WebGLDataBuffer } from '@babylonjs/core/Meshes/WebGL/webGLDataBuffer';
import type {
	ConeGpuEngine,
	ConeGpuOutput,
	ConeGpuRawConesOutput,
	ConeGpuConeIntersectionsOutput,
	ConeGpuFusedConesOutput,
	ConeGpuFusedConesNativeOutput,
	ConeGpuFusedConesReadbackOutput,
	ConeIntersectionDispatchOptions,
	ComputeOutputMode,
	NativeConeRimHandle,
	NativeConeTConesHandle,
	TpaysDispatchInput,
} from './cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';
import {
	buildAnnualSortedConeLinks,
	sortCityLinksByAzimuth,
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
import coneIntersectionsFragmentWebGl2 from '$lib/compute/kernels/cone-intersections/webgl2.frag?raw';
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
	readonly cityLinkRangesTexture: WebGLTexture;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	cityCount: number;
	azimuthSampleCount: number;
	rawRimTextureWidth: number;
	rawRimTextureHeight: number;
}

interface WebGl2ConeIntersectionsResources {
	readonly program: WebGLProgram;
	readonly framebuffer: WebGLFramebuffer;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly fullscreenQuadBuffer: WebGLBuffer;
	readonly fusedTexture: WebGLTexture;
	readonly fusedTextureWidth: number;
	readonly fusedTextureHeight: number;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly cityMatricesTexture: WebGLTexture;
	readonly overlapCandidatesTexture: WebGLTexture;
	readonly overlapCandidateCountsTexture: WebGLTexture;
	readonly stabilityLimit: number;
	readonly algorithmMode: number;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
}

interface WebGl2FusedConesAnnualResources {
	readonly texture: WebGLTexture;
	readonly framebuffer: WebGLFramebuffer;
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
	readonly fusedTexture: WebGLTexture;
	readonly fusedTextureWidth: number;
	readonly fusedTextureHeight: number;
	readonly usesSharedFusedTexture: boolean;
	readonly tPaysBuffer: WebGLBuffer;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly cityMatricesTexture: WebGLTexture;
	cityCount: number;
	azimuthSampleCount: number;
}

export class WebGl2ConeGpuEngine implements ConeGpuEngine {
	readonly profile = 'webgl2' as const;

	private rawConesResources: WebGl2RawConesResources | null = null;
	private intersectionsResources: WebGl2ConeIntersectionsResources | null = null;
	private combinedRawFinalResources: WebGl2CombinedRawFinalResources | null = null;
	private staticTownPrecompute: StaticTownPrecompute | null = null;
	private readonly fusedAnnualResources = new Set<WebGl2FusedConesAnnualResources>();
	private fusedHandleToResources = new WeakMap<WebGLTexture, WebGl2FusedConesAnnualResources>();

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
		const cityLinkRangesTexture = createWebGl2UintTexture2D(
			gl,
			gl.RG32UI,
			gl.RG_INTEGER,
			cityCount,
			1,
			new Uint32Array(cityCount * 2),
		);

		this.rawConesResources = {
			program,
			framebuffer,
			vertexArray,
			fullscreenQuadBuffer,
			rawRimTexture,
			cityMatricesTexture,
			cityLinksTexture,
			cityLinkRangesTexture,
			uniformLocations: this.rawConeUniformLocations(program),
			cityCount,
			azimuthSampleCount,
			rawRimTextureWidth,
			rawRimTextureHeight,
		};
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
		const sortedLinks = annualConeSamples
			? buildAnnualSortedConeLinks(annualConeSamples, dynamicTown.roadAlpha)
			: sortCityLinksByAzimuth(dynamicTown.terrestrialLinks, dynamicTown.cityLinkRanges);
		const rawRimTextureDimensions = computeRawRimTextureDimensions(cityCount, r.azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));

		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, matrixTexels, 1, 0, gl.RGBA, gl.FLOAT, staticTown.cityNed2EcefMatrices.subarray(0, cityCount * 16));
		gl.bindTexture(gl.TEXTURE_2D, null);

		const linkTexels = sortedLinks.terrestrialLinks.length;
		gl.bindTexture(gl.TEXTURE_2D, r.cityLinksTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, linkTexels / 2, 1, 0, gl.RG, gl.FLOAT, sortedLinks.terrestrialLinks);
		gl.bindTexture(gl.TEXTURE_2D, null);

		gl.bindTexture(gl.TEXTURE_2D, r.cityLinkRangesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32UI, cityCount, 1, 0, gl.RG_INTEGER, gl.UNSIGNED_INT, sortedLinks.cityLinkRanges);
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
		gl.bindTexture(gl.TEXTURE_2D, r.cityLinkRangesTexture);
		gl.uniform1i(loc.u_cityLinkRanges, 2);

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
	//  Cone intersections (fragment-based fused pass)
	// ═════════════════════════════════════════════════════════════════════════

	async prepareConeIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: { includeDebugMetadata?: boolean; stabilityLimit?: number; algorithmMode?: number },
	): Promise<void> {
		const stabilityLimit = options?.stabilityLimit ?? 32;
		const algorithmMode = options?.algorithmMode ?? 0;
		if (
			this.intersectionsResources
			&& this.intersectionsResources.cityCount === cityCount
			&& this.intersectionsResources.azimuthSampleCount === azimuthSampleCount
			&& this.intersectionsResources.neighborLimit === neighborLimit
			&& this.intersectionsResources.stabilityLimit === stabilityLimit
			&& this.intersectionsResources.algorithmMode === algorithmMode
		) {
			return;
		}
		this.disposeConeIntersections();
		const gl = this.gl;
		ensureWebGl2FloatRenderTargets(gl);

		const rawRimTextureDimensions = computeRawRimTextureDimensions(cityCount, azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			stripWebGl2VersionDirective(coneIntersectionsVertexWebGl2),
		);
		const fragmentSource = composeWebGl2ShaderSourceWithVersion(
			stripWebGl2VersionDirective(coneIntersectionsFragmentWebGl2),
		);
		const program = createWebGl2Program(gl, vertexSource, fragmentSource, []);

		const fusedTextureWidth = rawRimTextureDimensions.width;
		const fusedTextureHeight = rawRimTextureDimensions.height;
		const fusedTexture = createWebGl2Texture2D(gl, gl.RGBA32F, fusedTextureWidth, fusedTextureHeight, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);

		const framebuffer = gl.createFramebuffer();
		if (!framebuffer) throw new Error('WebGL2: failed to create intersections framebuffer');
		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fusedTexture, 0);
		gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			throw new Error('WebGL2: intersections framebuffer incomplete');
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);

		const fullscreenQuadBuffer = createWebGl2FullscreenQuadBuffer(gl);
		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create intersections VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, fullscreenQuadBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		gl.bindVertexArray(null);

		const uniformLocations = this.intersectionUniformLocations(program);

		const cityMatricesTexture = createWebGl2Texture2D(
			gl, gl.RGBA32F, cityCount * 4, 1, gl.RGBA, gl.FLOAT,
			this.staticTownPrecompute?.cityNed2EcefMatrices.subarray(0, cityCount * 16) ?? (null as unknown as Float32Array),
		);
		const overlapCandidatesTexture = createWebGl2UintTexture2D(
			gl, gl.R32UI, gl.RED_INTEGER, cityCount * neighborLimit, 1,
			this.staticTownPrecompute?.overlapCandidates.subarray(0, cityCount * neighborLimit) ?? new Uint32Array(cityCount * neighborLimit),
		);
		const overlapCandidateCountsTexture = createWebGl2UintTexture2D(
			gl, gl.R32UI, gl.RED_INTEGER, cityCount, 1,
			this.staticTownPrecompute?.overlapCandidateCounts.subarray(0, cityCount) ?? new Uint32Array(cityCount),
		);

		this.intersectionsResources = {
			program, framebuffer, vertexArray, fullscreenQuadBuffer,
			fusedTexture, fusedTextureWidth, fusedTextureHeight,
			uniformLocations, cityMatricesTexture,
			overlapCandidatesTexture, overlapCandidateCountsTexture,
			stabilityLimit, algorithmMode,
			cityCount, azimuthSampleCount, neighborLimit,
		};
	}

	private runIntersectionsPassB(inputRawRimTexture: WebGLTexture, inputDims: { width: number; height: number }): void {
		const r = this.intersectionsResources;
		if (!r) throw new Error('Cone-intersections GPU engine not prepared');
		const gl = this.gl;

		gl.bindFramebuffer(gl.FRAMEBUFFER, r.framebuffer);
		gl.viewport(0, 0, r.fusedTextureWidth, r.fusedTextureHeight);

		const loc = r.uniformLocations;
		gl.useProgram(r.program);

		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.uniform1i(loc.u_cityMatrices, 0);

		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, inputRawRimTexture);
		gl.uniform1i(loc.u_rawRimEcef, 1);

		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidatesTexture);
		gl.uniform1i(loc.u_overlapCandidates, 2);

		gl.activeTexture(gl.TEXTURE3);
		gl.bindTexture(gl.TEXTURE_2D, r.overlapCandidateCountsTexture);
		gl.uniform1i(loc.u_overlapCandidateCounts, 3);

		gl.uniform4fv(loc.u_uniforms,
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit, r.stabilityLimit, r.algorithmMode));
		gl.uniform2f(loc.u_rawRimTextureSize, inputDims.width, inputDims.height);
		gl.uniform1f(loc.u_stabilityLimit, r.stabilityLimit);
		gl.uniform1f(loc.u_algorithmMode, r.algorithmMode);

		gl.bindVertexArray(r.vertexArray);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.bindVertexArray(null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	}

	private resolveInputRawRim(
		rawRimEcef: Float32Array | ConeGpuRawConesOutput | undefined,
	): { texture: WebGLTexture; dims: { width: number; height: number } } {
		const r = this.intersectionsResources;
		if (!r) throw new Error('Cone-intersections GPU engine not prepared');
		const gl = this.gl;

		const rawNative = !!rawRimEcef && typeof rawRimEcef === 'object' && 'kind' in rawRimEcef && rawRimEcef.kind === 'native';
		const sharedRawCones = (!rawNative && !rawRimEcef) && this.rawConesResources
			&& this.rawConesResources.cityCount === r.cityCount
			&& this.rawConesResources.azimuthSampleCount === r.azimuthSampleCount
			? this.rawConesResources
			: null;

		if (rawNative) {
			const handle = rawRimEcef as ConeGpuRawConesOutput;
			const texture = (typeof handle.rawConeRimEcef === 'object' && 'kind' in handle.rawConeRimEcef && handle.rawConeRimEcef.kind === 'native')
				? this.rawConesResources?.rawRimTexture ?? handle.rawConeRimEcef.dataBuffer as unknown as WebGLTexture
				: this.rawConesResources?.rawRimTexture as WebGLTexture | undefined;
			if (!texture) throw new Error('WebGL2 cone-intersections needs raw rim data');
			const dims = sharedRawCones
				? { width: sharedRawCones.rawRimTextureWidth, height: sharedRawCones.rawRimTextureHeight }
				: computeRawRimTextureDimensions(r.cityCount, r.azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));
			return { texture, dims };
		}

		if (sharedRawCones) {
			return {
				texture: sharedRawCones.rawRimTexture,
				dims: { width: sharedRawCones.rawRimTextureWidth, height: sharedRawCones.rawRimTextureHeight },
			};
		}

		if (rawRimEcef && typeof rawRimEcef === 'object' && 'kind' in rawRimEcef) {
			throw new Error('Cone-intersections needs a valid raw rim source');
		}

		const rawRimData = rawRimEcef as Float32Array | undefined;
		if (!rawRimData) throw new Error('Cone-intersections needs raw rim data or a prepared raw-cones stage');

		const dims = computeRawRimTextureDimensions(r.cityCount, r.azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));
		const fallbackTexture = createWebGl2Texture2D(gl, gl.RGBA32F, dims.width, dims.height, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		gl.bindTexture(gl.TEXTURE_2D, fallbackTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		const texelCount = dims.width * dims.height;
		const padded = rawRimData.length === texelCount * 4 ? rawRimData : (() => { const p = new Float32Array(texelCount * 4); p.set(rawRimData); return p; })();
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, dims.width, dims.height, 0, gl.RGBA, gl.FLOAT, padded);
		gl.bindTexture(gl.TEXTURE_2D, null);
		return { texture: fallbackTexture, dims };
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

		const { texture: inputTexture, dims } = this.resolveInputRawRim(rawRimEcef);
		this.runIntersectionsPassB(inputTexture, dims);

		if (options?.mode === 'native') {
			const tConesData = readBackWebGl2Float32Texture(gl, r.framebuffer, 0, r.fusedTextureWidth, r.fusedTextureHeight);
			const rayCount = r.cityCount * r.azimuthSampleCount;
			const tConesArray = new Float32Array(rayCount);
			for (let i = 0; i < rayCount; i++) {
				tConesArray[i] = tConesData[i * 4 + 3] ?? 0;
			}
			const tConesBuffer = this.createBuffer(tConesArray.byteLength);
			gl.bindBuffer(gl.ARRAY_BUFFER, tConesBuffer);
			gl.bufferData(gl.ARRAY_BUFFER, tConesArray, gl.DYNAMIC_DRAW);
			gl.bindBuffer(gl.ARRAY_BUFFER, null);
			const tCones: NativeConeTConesHandle = {
				kind: 'native',
				dataBuffer: new WebGLDataBuffer(tConesBuffer),
				vertexCount: rayCount,
			};
			return {
				kind: 'native',
				tCones,
				rawConeRimEcef: r.fusedTexture,
			};
		}

		const fusedData = readBackWebGl2Float32Texture(gl, r.framebuffer, 0, r.fusedTextureWidth, r.fusedTextureHeight);
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const tCones = new Float32Array(rayCount);
		const rawConeRimEcef = new Float32Array(rayCount * 4);
		for (let i = 0; i < rayCount; i++) {
			tCones[i] = fusedData[i * 4 + 3] ?? 0;
			for (let c = 0; c < 4; c++) {
				rawConeRimEcef[i * 4 + c] = fusedData[i * 4 + c] ?? 0;
			}
		}
		return { kind: 'readback', tCones, rawConeRimEcef };
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Fused cones (pass A + B combined per annual year)
	// ═════════════════════════════════════════════════════════════════════════

	async prepareFusedCones(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: ConeIntersectionDispatchOptions,
	): Promise<void> {
		await this.prepareRawCones(cityCount, azimuthSampleCount);
		await this.prepareConeIntersections(cityCount, azimuthSampleCount, neighborLimit, options);
	}

	async dispatchFusedCones(
		staticTown: StaticTownPrecompute,
		dynamicTown: DynamicTownPrecompute,
		coneLengthMeters: number,
		annualConeSamples?: AnnualEdgeConeSamples,
		attenuationRadians?: number,
		options?: { readonly mode?: ComputeOutputMode },
	): Promise<ConeGpuFusedConesOutput> {
		const raw = this.rawConesResources;
		const inter = this.intersectionsResources;
		if (!raw || !inter) throw new Error('Fused-cones GPU engine not prepared');

		const gl = this.gl;
		const cityCount = Math.min(staticTown.cityNed2EcefMatrices.length / 16, Math.floor(dynamicTown.cityLinkRanges.length / 2));
		const rayCount = cityCount * raw.azimuthSampleCount;
		const sortedLinks = annualConeSamples
			? buildAnnualSortedConeLinks(annualConeSamples, dynamicTown.roadAlpha)
			: sortCityLinksByAzimuth(dynamicTown.terrestrialLinks, dynamicTown.cityLinkRanges);
		const rawRimTextureDimensions = computeRawRimTextureDimensions(cityCount, raw.azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));

		// ── Pass A: alpha + raw rim → rawRimTexture ─────────────────────────
		gl.bindTexture(gl.TEXTURE_2D, raw.cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, cityCount * 4, 1, 0, gl.RGBA, gl.FLOAT, staticTown.cityNed2EcefMatrices.subarray(0, cityCount * 16));
		gl.bindTexture(gl.TEXTURE_2D, null);

		const linkTexels = sortedLinks.terrestrialLinks.length;
		gl.bindTexture(gl.TEXTURE_2D, raw.cityLinksTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, linkTexels / 2, 1, 0, gl.RG, gl.FLOAT, sortedLinks.terrestrialLinks);
		gl.bindTexture(gl.TEXTURE_2D, null);

		gl.bindTexture(gl.TEXTURE_2D, raw.cityLinkRangesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32UI, cityCount, 1, 0, gl.RG_INTEGER, gl.UNSIGNED_INT, sortedLinks.cityLinkRanges);
		gl.bindTexture(gl.TEXTURE_2D, null);

		const uniforms = buildConeRawUniformBlock(
			cityCount, raw.azimuthSampleCount, coneLengthMeters, dynamicTown.roadAlpha,
			attenuationRadians ?? 0.2617993878,
			rawRimTextureDimensions.width, rawRimTextureDimensions.height,
		);
		const rloc = raw.uniformLocations;
		gl.useProgram(raw.program);
		gl.uniform4fv(rloc.u_uniforms, uniforms.subarray(0, 4));
		gl.uniform4fv(rloc.u_coneParams, uniforms.subarray(4, 8));
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, raw.cityMatricesTexture);
		gl.uniform1i(rloc.u_cityMatrices, 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, raw.cityLinksTexture);
		gl.uniform1i(rloc.u_cityLinks, 1);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, raw.cityLinkRangesTexture);
		gl.uniform1i(rloc.u_cityLinkRanges, 2);
		gl.bindFramebuffer(gl.FRAMEBUFFER, raw.framebuffer);
		gl.viewport(0, 0, raw.rawRimTextureWidth, raw.rawRimTextureHeight);
		gl.bindVertexArray(raw.vertexArray);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.bindVertexArray(null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);

		// ── Pass B: intersections → annual fused texture ────────────────────
		const fusedTexture = createWebGl2Texture2D(gl, gl.RGBA32F, inter.fusedTextureWidth, inter.fusedTextureHeight, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		const fusedFramebuffer = gl.createFramebuffer();
		if (!fusedFramebuffer) throw new Error('WebGL2: failed to create annual fused framebuffer');
		gl.bindFramebuffer(gl.FRAMEBUFFER, fusedFramebuffer);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fusedTexture, 0);
		gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			throw new Error('WebGL2: annual fused framebuffer incomplete');
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);

		const savedFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
		gl.bindFramebuffer(gl.FRAMEBUFFER, fusedFramebuffer);
		gl.viewport(0, 0, inter.fusedTextureWidth, inter.fusedTextureHeight);

		const iloc = inter.uniformLocations;
		gl.useProgram(inter.program);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, inter.cityMatricesTexture);
		gl.uniform1i(iloc.u_cityMatrices, 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, raw.rawRimTexture);
		gl.uniform1i(iloc.u_rawRimEcef, 1);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, inter.overlapCandidatesTexture);
		gl.uniform1i(iloc.u_overlapCandidates, 2);
		gl.activeTexture(gl.TEXTURE3);
		gl.bindTexture(gl.TEXTURE_2D, inter.overlapCandidateCountsTexture);
		gl.uniform1i(iloc.u_overlapCandidateCounts, 3);
		gl.uniform4fv(iloc.u_uniforms,
			buildConeIntersectionUniformBlock(inter.cityCount, inter.azimuthSampleCount, inter.neighborLimit, inter.stabilityLimit, inter.algorithmMode));
		gl.uniform2f(iloc.u_rawRimTextureSize, inter.fusedTextureWidth, inter.fusedTextureHeight);
		gl.uniform1f(iloc.u_stabilityLimit, inter.stabilityLimit);
		gl.uniform1f(iloc.u_algorithmMode, inter.algorithmMode);
		gl.bindVertexArray(inter.vertexArray);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.bindVertexArray(null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);

		const annual: WebGl2FusedConesAnnualResources = { texture: fusedTexture, framebuffer: fusedFramebuffer };
		this.fusedAnnualResources.add(annual);
		this.fusedHandleToResources.set(fusedTexture, annual);

		if (options?.mode !== 'readback') {
			return {
				kind: 'native',
				cityCount,
				azimuthSampleCount: raw.azimuthSampleCount,
				coneLengthMeters,
				attenuationRadians: attenuationRadians ?? 0.2617993878,
				fusedCones: fusedTexture,
			};
		}

		const fusedData = readBackWebGl2Float32Texture(gl, fusedFramebuffer, 0, inter.fusedTextureWidth, inter.fusedTextureHeight);
		const sliced = rayCount * 4 <= fusedData.length ? fusedData.slice(0, rayCount * 4) : fusedData;
		return {
			kind: 'readback',
			cityCount,
			azimuthSampleCount: raw.azimuthSampleCount,
			coneLengthMeters,
			attenuationRadians: attenuationRadians ?? 0.2617993878,
			fusedCones: sliced,
		};
	}

	releaseFusedCones(fusedCones: NativeConeRimHandle): void {
		if (!('dataBuffer' in fusedCones) && fusedCones !== null) {
			const gl = this.gl;
			const annual = this.fusedHandleToResources.get(fusedCones as WebGLTexture);
			if (annual) {
				gl.deleteTexture(annual.texture);
				gl.deleteFramebuffer(annual.framebuffer);
				this.fusedHandleToResources.delete(fusedCones as WebGLTexture);
				this.fusedAnnualResources.delete(annual);
			}
		}
	}

	private disposeFusedAnnualResources(): void {
		const gl = this.gl;
		for (const annual of this.fusedAnnualResources) {
			gl.deleteTexture(annual.texture);
			gl.deleteFramebuffer(annual.framebuffer);
		}
		this.fusedAnnualResources.clear();
		this.fusedHandleToResources = new WeakMap();
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Final cones (fused texture reader)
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
		ensureWebGl2FloatRenderTargets(gl);
		const rayCount = cityCount * azimuthSampleCount;
		const dims = computeRawRimTextureDimensions(cityCount, azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));

		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			stripWebGl2VersionDirective(projectionGlsl + '\n' + finalConesVertexWebGl2),
		);
		const program = createWebGl2Program(gl, vertexSource, TF_MINIMAL_FRAGMENT, ['outGeometry', 'outRimUv']);

		const geometryByteLength = computeFinalConeGeometryByteLength(cityCount, azimuthSampleCount);
		const geometryOutputBuffer = this.createBuffer(geometryByteLength);
		const rimUvByteLength = computeFinalConeUvsByteLength(cityCount, azimuthSampleCount);
		const rimUvOutputBuffer = this.createBuffer(rimUvByteLength);

		const fusedTexture = createWebGl2Texture2D(gl, gl.RGBA32F, dims.width, dims.height, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		const usesSharedFusedTexture = false;

		const tPaysBuffer = gl.createBuffer();
		if (!tPaysBuffer) throw new Error('WebGL2: failed to create tPays buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, tPaysBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, rayCount * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_DRAW);

		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create TF object');

		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create final VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, tPaysBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 0, 0);
		gl.bindVertexArray(null);

		const uniformLocations = this.combinedRawFinalUniformLocations(program);
		const cityMatricesTexture = createWebGl2Texture2D(
			gl, gl.RGBA32F, cityCount * 4, 1, gl.RGBA, gl.FLOAT,
			this.staticTownPrecompute?.cityNed2EcefMatrices.subarray(0, cityCount * 16) ?? (null as unknown as Float32Array),
		);

		this.combinedRawFinalResources = {
			program, transformFeedback, vertexArray,
			geometryOutputBuffer, rimUvOutputBuffer,
			fusedTexture, fusedTextureWidth: dims.width, fusedTextureHeight: dims.height,
			usesSharedFusedTexture, tPaysBuffer, uniformLocations,
			cityMatricesTexture, cityCount, azimuthSampleCount,
		};
	}

	private resolveFusedInput(
		fusedCones: Float32Array | ConeGpuFusedConesOutput | undefined,
	): WebGLTexture {
		const r = this.combinedRawFinalResources;
		if (!r) throw new Error('Final cones GPU engine not prepared');
		const gl = this.gl;

		const fusedNative = !!fusedCones && typeof fusedCones === 'object' && 'kind' in fusedCones && fusedCones.kind === 'native';
		if (fusedNative) {
			const handle = (fusedCones as ConeGpuFusedConesNativeOutput).fusedCones;
			if (handle instanceof WebGLTexture) return handle;
			if ('dataBuffer' in handle) {
				const annual = this.fusedHandleToResources.get(handle.dataBuffer as unknown as WebGLTexture);
				if (annual) return annual.texture;
			}
			throw new Error('Final cones WebGL2 needs a native fused-cones texture handle');
		}

		const sharedRawCones = (!fusedCones) && this.rawConesResources
			&& this.rawConesResources.cityCount === r.cityCount
			&& this.rawConesResources.azimuthSampleCount === r.azimuthSampleCount
			? this.rawConesResources
			: null;
		if (sharedRawCones && !fusedCones) {
			gl.bindTexture(gl.TEXTURE_2D, r.fusedTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, r.fusedTextureWidth, r.fusedTextureHeight, 0, gl.RGBA, gl.FLOAT, null);
			gl.bindTexture(gl.TEXTURE_2D, null);
			return r.fusedTexture;
		}

		if (fusedCones && typeof fusedCones === 'object' && 'fusedCones' in fusedCones) {
			const data = (fusedCones as ConeGpuFusedConesReadbackOutput).fusedCones as Float32Array;
			gl.bindTexture(gl.TEXTURE_2D, r.fusedTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			const texelCount = r.fusedTextureWidth * r.fusedTextureHeight;
			const padded = data.length === texelCount * 4 ? data : (() => { const p = new Float32Array(texelCount * 4); p.set(data); return p; })();
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, r.fusedTextureWidth, r.fusedTextureHeight, 0, gl.RGBA, gl.FLOAT, padded);
			gl.bindTexture(gl.TEXTURE_2D, null);
			return r.fusedTexture;
		}

		if (fusedCones instanceof Float32Array) {
			gl.bindTexture(gl.TEXTURE_2D, r.fusedTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			const texelCount = r.fusedTextureWidth * r.fusedTextureHeight;
			const padded = fusedCones.length === texelCount * 4 ? fusedCones : (() => { const p = new Float32Array(texelCount * 4); p.set(fusedCones); return p; })();
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, r.fusedTextureWidth, r.fusedTextureHeight, 0, gl.RGBA, gl.FLOAT, padded);
			gl.bindTexture(gl.TEXTURE_2D, null);
			return r.fusedTexture;
		}

		throw new Error('Final cones WebGL2 needs fused data');
	}

	async dispatchFinalCones(
		fusedCones: Float32Array | ConeGpuFusedConesOutput | undefined,
		tPays: Float32Array,
		cityMatrices: Float32Array,
		uniforms: CombinedRawFinalInputUniforms,
		options?: { readonly mode?: ComputeOutputMode },
	): Promise<ConeGpuOutput> {
		const r = this.combinedRawFinalResources;
		if (!r) throw new Error('Final cones GPU engine not prepared');
		const gl = this.gl;
		const rayCount = r.cityCount * r.azimuthSampleCount;

		const fusedTexture = this.resolveFusedInput(fusedCones);

		const toArrayBuffer = (value: Float32Array, name: string): ArrayBuffer => {
			if (ArrayBuffer.isView(value)) {
				return new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice().buffer;
			}
			throw new Error(`dispatchFinalCones expected ${name} to be an ArrayBufferView`);
		};

		gl.bindBuffer(gl.ARRAY_BUFFER, r.tPaysBuffer);
		gl.bufferSubData(gl.ARRAY_BUFFER, 0, toArrayBuffer(tPays, 'tPays'));

		gl.bindTexture(gl.TEXTURE_2D, r.cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, r.cityCount * 4, 1, 0, gl.RGBA, gl.FLOAT, cityMatrices.subarray(0, r.cityCount * 16));
		gl.bindTexture(gl.TEXTURE_2D, null);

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
		gl.bindTexture(gl.TEXTURE_2D, fusedTexture);
		gl.uniform1i(loc.u_fusedCones, 1);

		const block = buildCombinedRawFinalUniformBlock(uniforms);
		gl.uniform4fv(loc.u_uniforms, block.subarray(0, 4));
		gl.uniform4fv(loc.u_coneParams, block.subarray(4, 8));
		gl.uniform4fv(loc.projection, block.subarray(8, 12));
		gl.uniform4fv(loc.projection_settings_start_a, block.subarray(12, 16));
		gl.uniform4fv(loc.projection_settings_start_b, block.subarray(16, 20));
		gl.uniform4fv(loc.projection_settings_end_a, block.subarray(20, 24));
		gl.uniform4fv(loc.projection_settings_end_b, block.subarray(24, 28));
		gl.uniform2f(loc.u_fusedConesTextureSize, r.fusedTextureWidth, r.fusedTextureHeight);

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

		const geometryData = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, r.geometryOutputBuffer, rayCount * 4);
		const uvCount = r.cityCount * (r.azimuthSampleCount + 1) * 2;
		const uvsData = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, r.rimUvOutputBuffer, uvCount);
		return { kind: 'float32', finalConeGeometry: geometryData, finalConeUvs: uvsData };
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Dispose
	// ═════════════════════════════════════════════════════════════════════════

	dispose(): void {
		this.disposeFusedAnnualResources();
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
		gl.deleteTexture(r.cityLinkRangesTexture);
		gl.deleteProgram(r.program);
		this.rawConesResources = null;
	}

	private disposeConeIntersections(): void {
		if (!this.intersectionsResources) return;
		const r = this.intersectionsResources;
		const gl = this.gl;
		gl.deleteFramebuffer(r.framebuffer);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.fullscreenQuadBuffer);
		gl.deleteTexture(r.fusedTexture);
		gl.deleteTexture(r.cityMatricesTexture);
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
		if (!r.usesSharedFusedTexture) {
			gl.deleteTexture(r.fusedTexture);
		}
		gl.deleteBuffer(r.tPaysBuffer);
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
			u_cityLinkRanges: gl.getUniformLocation(program, 'u_cityLinkRanges'),
			u_uniforms: gl.getUniformLocation(program, 'u_uniforms'),
			u_coneParams: gl.getUniformLocation(program, 'u_coneParams'),
		};
	}

	private combinedRawFinalUniformLocations(program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
		const gl = this.gl;
		return {
			u_cityMatrices: gl.getUniformLocation(program, 'u_cityMatrices'),
			u_fusedCones: gl.getUniformLocation(program, 'u_fusedCones'),
			u_fusedConesTextureSize: gl.getUniformLocation(program, 'u_fusedConesTextureSize'),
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
