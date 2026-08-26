import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { WebGLDataBuffer } from '@babylonjs/core/Meshes/WebGL/webGLDataBuffer';
import type {
	ConeGpuEngine,
	ConeGpuOutput,
	ConeGpuFusedConesOutput,
	ConeGpuFusedConesNativeOutput,
	ConeGpuFusedConesReadbackOutput,
	ConeIntersectionDispatchOptions,
	ComputeOutputMode,
	NativeConeRimHandle,
	TpaysDispatchInput,
} from './cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';
import {
	buildAnnualConeLinks,
	buildConeLinksFromPrecomputed,
	type AnnualConeSamples,
} from '$lib/domain/topology';
import {
	packCityMatricesColumns,
	buildConeRawUniformBlock,
	buildConeIntersectionUniformBlock,
	buildCombinedRawFinalUniformBlock,
	computeRawRimTextureDimensions,
	computeFinalConeGeometryByteLength,
	computeFinalConeUvsByteLength,
} from '../shared/final-cone-geometry';
import {
	readBackWebGl2Float32Buffer,
	composeWebGl2FragmentShaderSource,
	composeWebGl2ShaderSourceWithVersion,
	stripWebGl2VersionDirective,
	createWebGl2Program,
	createWebGl2Texture2D,
	createWebGl2TextureBuffer,
	createWebGl2FramebufferForTexture,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2VertexArray,
	ensureWebGl2FloatRenderTargets,
	readBackWebGl2Float32Texture,
	readBackWebGl2Float32TextureR,
	createWebGl2UintTexture2D,
	bindWebGl2TextureSamplers,
	createWebGl2Buffer,
	WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
	type WebGl2TextureSamplerBinding,
} from '$lib/compute/webgl2/pass-utils';
import { WGL2_CONTRACTS } from '$lib/compute/gpu/manifests/webgl2.manifest';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/topology';
import type { PreparedDataset } from '$lib/domain/dataset';
import { computeStaticTownPrecomputeWithWebGl2 } from './static-town-runtime';
import rawConesVertexWebGl2 from '$lib/compute/kernels/raw-cones/webgl2.vert?raw';
import rawConesFragmentWebGl2 from '$lib/compute/kernels/raw-cones/webgl2.frag?raw';
import rawConesTfVertexWebGl2 from '$lib/compute/kernels/raw-cones/webgl2-tf.vert?raw';
import tpaysFragmentWebGl2 from '$lib/compute/kernels/country-ray-cast/webgl2-fragment.frag?raw';
import coneIntersectionsVertexWebGl2 from '$lib/compute/kernels/cone-intersections/webgl2.vert?raw';
import coneIntersectionsFragmentWebGl2 from '$lib/compute/kernels/cone-intersections/webgl2.frag?raw';
import coneIntersectionsTfVertexWebGl2 from '$lib/compute/kernels/cone-intersections/webgl2-tf.vert?raw';
import finalConesVertexWebGl2 from '$lib/compute/kernels/final-cones/webgl2.vert?raw';
import finalConesTfVertexWebGl2 from '$lib/compute/kernels/final-cones/webgl2-tf.vert?raw';
import projectionGlsl from '$lib/compute/kernels/shared/projection/webgl2.glsl?raw';

const TF_MINIMAL_FRAGMENT = `#version 300 es\nprecision highp float;\nvoid main() { discard; }`;

// ─────────────────────────────────────────────────────────────────────────────
// WebGL2 memory / context-loss instrumentation
// ─────────────────────────────────────────────────────────────────────────────
interface GpuResourceTrack {
	readonly kind: 'buffer' | 'texture' | 'transform-feedback' | 'program' | 'framebuffer' | 'vertex-array';
	readonly label: string;
	readonly byteLength?: number;
	readonly width?: number;
	readonly height?: number;
	deleted: boolean;
}

class WebGl2ResourceTracker {
	private readonly resources = new Map<number, GpuResourceTrack>();
	private bufferId = 0;
	private textureId = 0;
	private tfId = 0;
	private programId = 0;
	private fboId = 0;
	private vaoId = 0;

	trackBuffer(gl: WebGL2RenderingContext, buffer: WebGLBuffer, byteLength: number, label: string): void {
		const id = ++this.bufferId;
		this.resources.set(id, { kind: 'buffer', label: `${label}#${id}`, byteLength, deleted: false });
		(this as any).resourceId = id;
		console.log(`[GL2-TRACK] buffer ${label}#${id} allocated ${(byteLength / 1024).toFixed(1)} KB (total buffers: ${this.bufferCount()})`);
	}

	trackTexture(gl: WebGL2RenderingContext, texture: WebGLTexture, width: number, height: number, label: string): void {
		const id = ++this.textureId;
		const channels = 4;
		const bpp = 4;
		const bytes = width * height * channels * bpp;
		this.resources.set(id, { kind: 'texture', label: `${label}#${id}`, byteLength: bytes, width, height, deleted: false });
		(this as any).resourceId = id;
		console.log(`[GL2-TRACK] texture ${label}#${id} allocated ${width}x${height} = ${(bytes / 1024).toFixed(1)} KB (total textures: ${this.textureCount()})`);
	}

	trackTransformFeedback(gl: WebGL2RenderingContext, tf: WebGLTransformFeedback, label: string): void {
		const id = ++this.tfId;
		this.resources.set(id, { kind: 'transform-feedback', label: `${label}#${id}`, deleted: false });
		(this as any).resourceId = id;
		console.log(`[GL2-TRACK] transform-feedback ${label}#${id} (total TF: ${this.tfCount()})`);
	}

	trackProgram(gl: WebGL2RenderingContext, program: WebGLProgram, label: string): void {
		const id = ++this.programId;
		this.resources.set(id, { kind: 'program', label: `${label}#${id}`, deleted: false });
		(this as any).resourceId = id;
		console.log(`[GL2-TRACK] program ${label}#${id} (total programs: ${this.programCount()})`);
	}

	trackFramebuffer(gl: WebGL2RenderingContext, fbo: WebGLFramebuffer, label: string): void {
		const id = ++this.fboId;
		this.resources.set(id, { kind: 'framebuffer', label: `${label}#${id}`, deleted: false });
		(this as any).resourceId = id;
		console.log(`[GL2-TRACK] framebuffer ${label}#${id} (total FBOs: ${this.fboCount()})`);
	}

	trackVertexArray(gl: WebGL2RenderingContext, vao: WebGLVertexArrayObject, label: string): void {
		const id = ++this.vaoId;
		this.resources.set(id, { kind: 'vertex-array', label: `${label}#${id}`, deleted: false });
		(this as any).resourceId = id;
		console.log(`[GL2-TRACK] vertex-array ${label}#${id} (total VAOs: ${this.vaoCount()})`);
	}

	markDeleted(id: number): void {
		const track = this.resources.get(id);
		if (track) {
			track.deleted = true;
			console.log(`[GL2-TRACK] ${track.label} deleted`);
		}
	}

	checkContextLost(gl: WebGL2RenderingContext): boolean {
		const lost = gl.isContextLost();
		if (lost) {
			console.error('[GL2-TRACK] WebGL2 context is LOST');
		}
		return lost;
	}

	bufferCount(): number { return [...this.resources.values()].filter(r => r.kind === 'buffer' && !r.deleted).length; }
	textureCount(): number { return [...this.resources.values()].filter(r => r.kind === 'texture' && !r.deleted).length; }
	tfCount(): number { return [...this.resources.values()].filter(r => r.kind === 'transform-feedback' && !r.deleted).length; }
	programCount(): number { return [...this.resources.values()].filter(r => r.kind === 'program' && !r.deleted).length; }
	fboCount(): number { return [...this.resources.values()].filter(r => r.kind === 'framebuffer' && !r.deleted).length; }
	vaoCount(): number { return [...this.resources.values()].filter(r => r.kind === 'vertex-array' && !r.deleted).length; }

	totalTrackedBytes(): number {
		return [...this.resources.values()].filter(r => !r.deleted && r.byteLength).reduce((sum, r) => sum + (r.byteLength ?? 0), 0);
	}

	summary(): string {
		const counts = {
			buffer: this.bufferCount(),
			texture: this.textureCount(),
			'transform-feedback': this.tfCount(),
			program: this.programCount(),
			framebuffer: this.fboCount(),
			'vertex-array': this.vaoCount(),
		};
		const totalMB = (this.totalTrackedBytes() / 1024 / 1024).toFixed(1);
		return `GL2 resources: buffers=${counts.buffer}, textures=${counts.texture}, TF=${counts['transform-feedback']}, programs=${counts.program}, FBOs=${counts.framebuffer}, VAOs=${counts['vertex-array']} | tracked=${totalMB} MB`;
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Cone intersections resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGl2RawConesResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly outputBuffer: WebGLBuffer;
	readonly dummyBuffer: WebGLBuffer;
	readonly rawRimTexture: WebGLTexture;
	readonly cityMatricesTexture: WebGLTexture;
	readonly cityLinksTexture: WebGLTexture;
	readonly cityLinkRangesTexture: WebGLTexture;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	cityCount: number;
	azimuthSampleCount: number;
}

interface WebGl2ConeIntersectionsResources {
	readonly program: WebGLProgram;
	readonly transformFeedback: WebGLTransformFeedback;
	readonly vertexArray: WebGLVertexArrayObject;
	readonly outputBuffer: WebGLBuffer;
	readonly dummyBuffer: WebGLBuffer;
	readonly fusedTexture: WebGLTexture;
	readonly fusedTextureWidth: number;
	readonly fusedTextureHeight: number;
	readonly fusedTextureBuffer?: WebGLTexture;
	readonly rawRimTexture: WebGLTexture;
	readonly uniformLocations: Record<string, WebGLUniformLocation | null>;
	readonly cityMatricesTexture: WebGLTexture;
	readonly overlapCandidatesTexture: WebGLTexture;
	readonly overlapCandidateCountsTexture: WebGLTexture;
	readonly algorithmMode: number;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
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
	readonly fusedTextureBuffer?: WebGLTexture;
	readonly fusedTextureWidth: number;
	readonly fusedTextureHeight: number;
	readonly usesSharedFusedTexture: boolean;
	readonly usesTextureBuffer: boolean;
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
	private readonly tracker = new WebGl2ResourceTracker();
	private readonly readbackHandleMap = new WeakMap<WebGLTexture, { outputBuffer: WebGLBuffer; textureWidth: number; textureHeight: number }>();

	constructor(
		private readonly engine: AbstractEngine,
		private readonly gl: WebGL2RenderingContext,
	) {
		this.tracker.checkContextLost(gl);
		console.log(`[GL2-TRACK] WebGl2ConeGpuEngine constructed — ${this.tracker.summary()}`);
	}

	dumpTrackerSummary(): void {
		console.log(`[GL2-TRACK] ${this.tracker.summary()}`);
	}

	async setStaticTownPrecompute(staticTown: StaticTownPrecompute): Promise<void> {
		this.staticTownPrecompute = staticTown;
		const cityMatricesPacked = packCityMatricesColumns(staticTown, staticTown.cityCount);
		if (this.rawConesResources) {
			const gl = this.gl;
			gl.bindTexture(gl.TEXTURE_2D, this.rawConesResources.cityMatricesTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, staticTown.cityCount, 4, 0, gl.RGBA, gl.FLOAT, cityMatricesPacked);
			gl.bindTexture(gl.TEXTURE_2D, null);
		}
		if (this.intersectionsResources) {
			const gl = this.gl;
			gl.bindTexture(gl.TEXTURE_2D, this.intersectionsResources.cityMatricesTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, staticTown.cityCount, 4, 0, gl.RGBA, gl.FLOAT, cityMatricesPacked);
			gl.bindTexture(gl.TEXTURE_2D, this.intersectionsResources.overlapCandidatesTexture);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, staticTown.neighborLimit, staticTown.cityCount, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, staticTown.overlapCandidates);
			gl.bindTexture(gl.TEXTURE_2D, this.intersectionsResources.overlapCandidateCountsTexture);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32UI, staticTown.cityCount, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_INT, staticTown.overlapCandidateCounts);
			gl.bindTexture(gl.TEXTURE_2D, null);
		}
		if (this.combinedRawFinalResources) {
			const gl = this.gl;
			gl.bindTexture(gl.TEXTURE_2D, this.combinedRawFinalResources.cityMatricesTexture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, staticTown.cityCount, 4, 0, gl.RGBA, gl.FLOAT, cityMatricesPacked);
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

		const rayCount = cityCount * azimuthSampleCount;

		const program = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(rawConesTfVertexWebGl2)),
			composeWebGl2ShaderSourceWithVersion(TF_MINIMAL_FRAGMENT),
			['outRawRimEcef'],
		);
		this.tracker.trackProgram(gl, program, 'raw-program');

		const outputBuffer = gl.createBuffer();
		if (!outputBuffer) throw new Error('WebGL2: failed to create raw-cones TF output buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
		const outputByteLength = rayCount * 4 * Float32Array.BYTES_PER_ELEMENT;
		gl.bufferData(gl.ARRAY_BUFFER, outputByteLength, gl.DYNAMIC_DRAW);
		gl.bindBuffer(gl.ARRAY_BUFFER, null);
		this.tracker.trackBuffer(gl, outputBuffer, outputByteLength, 'raw-output');

		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create raw-cones transform feedback');
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
		this.tracker.trackTransformFeedback(gl, transformFeedback, 'raw-tf');

		const dummyBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW, new Float32Array([0, 0, 0, 0]));
		this.tracker.trackBuffer(gl, dummyBuffer, 16, 'raw-dummy');

		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create raw-cones VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, dummyBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
		gl.bindVertexArray(null);
		this.tracker.trackVertexArray(gl, vertexArray, 'raw-vao');

		// Raw rim texture: 2D texture (azimuthSampleCount x cityCount) instead of TEXTURE_BUFFER
		// TEXTURE_BUFFER not available on this platform; use regular 2D texture with PIXEL_UNPACK_BUFFER copy
		const rawRimTexture = createWebGl2Texture2D(
			gl,
			gl.RGBA32F,
			azimuthSampleCount,
			cityCount,
			gl.RGBA,
			gl.FLOAT,
			null,
		);
		this.tracker.trackTexture(gl, rawRimTexture, azimuthSampleCount, cityCount, 'raw-rim-tex');

		const rawCityMatricesPacked = packCityMatricesColumns(this.staticTownPrecompute ?? ({ cityNed2EcefMatrices: new Float32Array(0) } as StaticTownPrecompute), cityCount);
		const cityMatricesTexture = createWebGl2Texture2D(
			gl,
			gl.RGBA32F,
			cityCount,
			4,
			gl.RGBA,
			gl.FLOAT,
			rawCityMatricesPacked,
		);
		this.tracker.trackTexture(gl, cityMatricesTexture, cityCount, 4, 'raw-city-mat');

		const cityLinksTexture = gl.createTexture();
		if (!cityLinksTexture) throw new Error('failed to create raw-cones cityLinks texture');
		this.tracker.trackTexture(gl, cityLinksTexture, 1, 1, 'raw-city-links');

		const cityLinkRangesTexture = createWebGl2UintTexture2D(
			gl,
			gl.RG32UI,
			gl.RG_INTEGER,
			cityCount,
			1,
			new Uint32Array(cityCount * 2),
		);
		this.tracker.trackTexture(gl, cityLinkRangesTexture, cityCount, 1, 'raw-city-link-ranges');

		console.log(`[GL2-TRACK] prepareRawCones done — ${this.tracker.summary()}`);

		this.rawConesResources = {
			program,
			transformFeedback,
			vertexArray,
			outputBuffer,
			dummyBuffer,
			rawRimTexture,
			cityMatricesTexture,
			cityLinksTexture,
			cityLinkRangesTexture,
			uniformLocations: this.rawConeUniformLocations(program),
			cityCount,
			azimuthSampleCount,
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

		const fragSrc = composeWebGl2FragmentShaderSource(tpaysFragmentWebGl2);
		const vertSrc = composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE);
		const program = createWebGl2Program(gl, vertSrc, fragSrc);
		const quadBuffer = createWebGl2FullscreenQuadBuffer(gl);
		const vertexArray = createWebGl2VertexArray(gl);

		const outputTexture = createWebGl2Texture2D(gl, gl.R32F, azimuthSampleCount, cityCount, gl.RED, gl.FLOAT, null as unknown as Float32Array);
		const outputFramebuffer = createWebGl2FramebufferForTexture(gl, outputTexture);

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);

		try {
			gl.useProgram(program);
			const uCityData = gl.getUniformLocation(program, 'u_city_data');
			const uContourMeta = gl.getUniformLocation(program, 'u_contour_meta');
			const uContourNvectors = gl.getUniformLocation(program, 'u_contour_nvectors');
			const uAzimuthSampleCount = gl.getUniformLocation(program, 'u_azimuth_sample_count');

			const textureBindings: WebGl2TextureSamplerBinding[] = [
				{ unit: 0, texture: cityDataTexture, uniformLocation: uCityData! },
				{ unit: 1, texture: contourMetaTexture, uniformLocation: uContourMeta! },
				{ unit: 2, texture: contourNVectorTexture, uniformLocation: uContourNvectors! },
			];
			bindWebGl2TextureSamplers(gl, textureBindings);
			gl.uniform1i(uAzimuthSampleCount, azimuthSampleCount);

			gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
			gl.viewport(0, 0, azimuthSampleCount, cityCount);
			gl.bindVertexArray(vertexArray);
			gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
			gl.drawArrays(gl.TRIANGLES, 0, 6);
			gl.bindVertexArray(null);
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);

			const phaseValues = readBackWebGl2Float32TextureR(gl, outputFramebuffer, 0, azimuthSampleCount, cityCount);
			const result = new Float32Array(rayCount);
			for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
				for (let sampleIndex = 0; sampleIndex < azimuthSampleCount; sampleIndex += 1) {
					result[cityIndex * azimuthSampleCount + sampleIndex] = phaseValues[cityIndex * azimuthSampleCount + sampleIndex] ?? 0;
				}
			}
			return result;
		} finally {
			gl.useProgram(savedProgram as WebGLProgram | null);
			gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);
			gl.deleteTexture(cityDataTexture);
			gl.deleteTexture(contourMetaTexture);
			gl.deleteTexture(contourNVectorTexture);
			gl.deleteTexture(outputTexture);
			gl.deleteFramebuffer(outputFramebuffer);
			gl.deleteProgram(program);
			gl.deleteBuffer(quadBuffer);
			gl.deleteVertexArray(vertexArray);
		}
	}

	async prepareConeIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: { includeDebugMetadata?: boolean; algorithmMode?: number },
	): Promise<void> {
		const algorithmMode = options?.algorithmMode ?? 1;
		if (
			this.intersectionsResources
			&& this.intersectionsResources.cityCount === cityCount
			&& this.intersectionsResources.azimuthSampleCount === azimuthSampleCount
			&& this.intersectionsResources.neighborLimit === neighborLimit
			&& this.intersectionsResources.algorithmMode === algorithmMode
		) {
			return;
		}
		this.disposeConeIntersections();
		const gl = this.gl;
		ensureWebGl2FloatRenderTargets(gl);

		const rawRimTextureDimensions = computeRawRimTextureDimensions(cityCount, azimuthSampleCount, gl.getParameter(gl.MAX_TEXTURE_SIZE));
		const rayCount = cityCount * azimuthSampleCount;

		const program = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(coneIntersectionsTfVertexWebGl2)),
			composeWebGl2ShaderSourceWithVersion(TF_MINIMAL_FRAGMENT),
			['outFused'],
		);
		this.tracker.trackProgram(gl, program, 'inter-program');

		const fusedTextureWidth = rawRimTextureDimensions.width;
		const fusedTextureHeight = rawRimTextureDimensions.height;
		const fusedTexture = createWebGl2Texture2D(gl, gl.RGBA32F, fusedTextureWidth, fusedTextureHeight, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		this.tracker.trackTexture(gl, fusedTexture, fusedTextureWidth, fusedTextureHeight, 'inter-fused');

		const outputBuffer = gl.createBuffer();
		if (!outputBuffer) throw new Error('WebGL2: failed to create intersections TF output buffer');
		gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
		const outputByteLength = rayCount * 4 * Float32Array.BYTES_PER_ELEMENT;
		gl.bufferData(gl.ARRAY_BUFFER, outputByteLength, gl.DYNAMIC_DRAW);
		gl.bindBuffer(gl.ARRAY_BUFFER, null);
		this.tracker.trackBuffer(gl, outputBuffer, outputByteLength, 'inter-output');

		const maxTextureBufferSize = (gl as any).MAX_TEXTURE_BUFFER_SIZE !== undefined
			? (gl as any).getParameter((gl as any).MAX_TEXTURE_BUFFER_SIZE)
			: 0;
		const useTextureBuffer = maxTextureBufferSize >= outputByteLength;
		let fusedTextureBuffer: WebGLTexture | undefined;
		if (useTextureBuffer) {
			fusedTextureBuffer = createWebGl2TextureBuffer(gl, gl.RGBA32F, outputBuffer, outputByteLength);
			this.tracker.trackTexture(gl, fusedTextureBuffer, outputByteLength, 1, 'inter-fused-tb');
		}

		const transformFeedback = gl.createTransformFeedback();
		if (!transformFeedback) throw new Error('WebGL2: failed to create intersections transform feedback');
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
		this.tracker.trackTransformFeedback(gl, transformFeedback, 'inter-tf');

		const dummyBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW, new Float32Array([0, 0, 0, 0]));
		this.tracker.trackBuffer(gl, dummyBuffer, 16, 'inter-dummy');

		const vertexArray = gl.createVertexArray();
		if (!vertexArray) throw new Error('WebGL2: failed to create intersections VAO');
		gl.bindVertexArray(vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, dummyBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
		gl.bindVertexArray(null);
		this.tracker.trackVertexArray(gl, vertexArray, 'inter-vao');

		const uniformLocations = this.intersectionUniformLocations(program);

		const cityMatricesPacked = packCityMatricesColumns(this.staticTownPrecompute ?? ({ cityNed2EcefMatrices: new Float32Array(0) } as StaticTownPrecompute), cityCount);
		const cityMatricesTexture = createWebGl2Texture2D(
			gl, gl.RGBA32F, cityCount, 4, gl.RGBA, gl.FLOAT,
			cityMatricesPacked,
		);
		this.tracker.trackTexture(gl, cityMatricesTexture, cityCount, 4, 'inter-city-mat');

		const overlapCandidatesTexture = createWebGl2UintTexture2D(
			gl, gl.R32UI, gl.RED_INTEGER, neighborLimit, cityCount,
			this.staticTownPrecompute?.overlapCandidates.subarray(0, cityCount * neighborLimit) ?? new Uint32Array(cityCount * neighborLimit),
		);
		this.tracker.trackTexture(gl, overlapCandidatesTexture, neighborLimit, cityCount, 'inter-overlap-candidates');

		const overlapCandidateCountsTexture = createWebGl2UintTexture2D(
			gl, gl.R32UI, gl.RED_INTEGER, cityCount, 1,
			this.staticTownPrecompute?.overlapCandidateCounts.subarray(0, cityCount) ?? new Uint32Array(cityCount),
		);
		this.tracker.trackTexture(gl, overlapCandidateCountsTexture, cityCount, 1, 'inter-overlap-counts');

		console.log(`[GL2-TRACK] prepareConeIntersections done — ${this.tracker.summary()}`);

		this.intersectionsResources = {
			program, transformFeedback, vertexArray, outputBuffer, dummyBuffer,
			fusedTexture, fusedTextureWidth, fusedTextureHeight, fusedTextureBuffer,
			uniformLocations, cityMatricesTexture,
			overlapCandidatesTexture, overlapCandidateCountsTexture,
			algorithmMode,
			cityCount, azimuthSampleCount, neighborLimit,
		};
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
		annualConeSamples?: AnnualConeSamples,
		attenuationRadians?: number,
		options?: { readonly mode?: ComputeOutputMode },
	): Promise<ConeGpuFusedConesOutput> {
		const raw = this.rawConesResources;
		const inter = this.intersectionsResources;
		if (!raw || !inter) throw new Error('Fused-cones GPU engine not prepared');

		const gl = this.gl;
		this.tracker.checkContextLost(gl);
		const cityCount = Math.min(staticTown.cityNed2EcefMatrices.length / 16, Math.floor(dynamicTown.cityLinkRanges.length / 2));
		const rayCount = cityCount * raw.azimuthSampleCount;
		const sortedLinks = annualConeSamples
			? buildAnnualConeLinks(annualConeSamples, dynamicTown.roadAlpha)
			: buildConeLinksFromPrecomputed(dynamicTown.terrestrialLinks, dynamicTown.cityLinkRanges);

		// ── Pass A: alpha + raw rim → rawRimTextureBuffer ─────────────────────
		const cityMatricesData = packCityMatricesColumns(staticTown, cityCount);
		gl.bindTexture(gl.TEXTURE_2D, raw.cityMatricesTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, cityCount, 4, 0, gl.RGBA, gl.FLOAT, cityMatricesData);
		gl.bindTexture(gl.TEXTURE_2D, null);

		const linkTexels = sortedLinks.terrestrialLinks.length;
		const linkCount = linkTexels / 2;
		const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
		const linkTexWidth = Math.min(linkCount, maxTexSize);
		const linkTexHeight = Math.max(1, Math.ceil(linkCount / linkTexWidth));
		const linkTexCapacity = linkTexWidth * linkTexHeight;
		gl.bindTexture(gl.TEXTURE_2D, raw.cityLinksTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		if (linkTexCapacity > linkCount) {
			const padded = new Float32Array(linkTexCapacity * 2);
			padded.set(sortedLinks.terrestrialLinks);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, linkTexWidth, linkTexHeight, 0, gl.RG, gl.FLOAT, padded);
		} else {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, linkTexWidth, linkTexHeight, 0, gl.RG, gl.FLOAT, sortedLinks.terrestrialLinks);
		}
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
			0, 0,
		);
		const rloc = raw.uniformLocations;

		const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

		gl.useProgram(raw.program);
		gl.uniform4fv(rloc.u_uniforms, uniforms.subarray(0, 4));
		gl.uniform4fv(rloc.u_coneParams, uniforms.subarray(4, 8));
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, raw.cityMatricesTexture);
		gl.uniform1i(rloc.u_cityMatrices, WGL2_CONTRACTS.RAW_CONES.city_matrices_unit);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, raw.cityLinksTexture);
		gl.uniform1i(rloc.u_cityLinks, WGL2_CONTRACTS.RAW_CONES.city_links_unit);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, raw.cityLinkRangesTexture);
		gl.uniform1i(rloc.u_cityLinkRanges, WGL2_CONTRACTS.RAW_CONES.city_link_ranges_unit);

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, raw.transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, raw.outputBuffer);

		gl.bindVertexArray(raw.vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, raw.dummyBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, rayCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);
		this.tracker.checkContextLost(gl);
		console.log(`[GL2-TRACK] dispatchFusedCones Pass A TF done — ${this.tracker.summary()}`);

		// Copy TF output buffer to rawRimTexture via PIXEL_UNPACK_BUFFER (zero CPU readback)
		gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, raw.outputBuffer);
		gl.bindTexture(gl.TEXTURE_2D, raw.rawRimTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, raw.azimuthSampleCount, raw.cityCount, 0, gl.RGBA, gl.FLOAT, 0);
		gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
		gl.bindTexture(gl.TEXTURE_2D, null);

		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback as WebGLTransformFeedback | null);
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

		// ── Pass B: intersections → annual fused texture ────────────────────
		// Raw rim data stays on GPU: the 2D texture (rawRimTexture) was
		// copied from TF output buffer via PIXEL_UNPACK_BUFFER,
		// so Pass B reads directly from the texture via sampler2D — zero CPU readback.
		const iloc = inter.uniformLocations;

		const savedProgramB = gl.getParameter(gl.CURRENT_PROGRAM);
		const savedVertexArrayB = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
		const savedTransformFeedbackB = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

		gl.useProgram(inter.program);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, inter.cityMatricesTexture);
		gl.uniform1i(iloc.u_cityMatrices, WGL2_CONTRACTS.CONE_INTERSECTIONS.city_matrices_unit);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, raw.rawRimTexture);
		gl.uniform1i(iloc.u_rawRimEcef, WGL2_CONTRACTS.CONE_INTERSECTIONS.raw_rim_ecef_unit);
		gl.uniform2f(iloc.u_rawRimTextureSize, raw.azimuthSampleCount, raw.cityCount);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, inter.overlapCandidatesTexture);
		gl.uniform1i(iloc.u_overlapCandidates, WGL2_CONTRACTS.CONE_INTERSECTIONS.overlap_candidates_unit);
		gl.activeTexture(gl.TEXTURE3);
		gl.bindTexture(gl.TEXTURE_2D, inter.overlapCandidateCountsTexture);
		gl.uniform1i(iloc.u_overlapCandidateCounts, WGL2_CONTRACTS.CONE_INTERSECTIONS.overlap_candidate_counts_unit);
		gl.uniform4fv(iloc.u_uniforms,
			buildConeIntersectionUniformBlock(inter.cityCount, inter.azimuthSampleCount, inter.neighborLimit, inter.algorithmMode).subarray(0, 4));
		gl.uniform1f(iloc.u_algorithmMode, inter.algorithmMode);

		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, inter.transformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, inter.outputBuffer);

		gl.bindVertexArray(inter.vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, inter.dummyBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, rayCount);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);
		this.tracker.checkContextLost(gl);
		console.log(`[GL2-TRACK] dispatchFusedCones Pass B TF done — ${this.tracker.summary()}`);

		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedbackB as WebGLTransformFeedback | null);
		gl.useProgram(savedProgramB as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArrayB as WebGLVertexArrayObject | null);

		const isReadback = options?.mode === 'readback';
		let fusedData: Float32Array | null = null;
		if (isReadback) {
			fusedData = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, inter.outputBuffer, rayCount * 4);
		}

		gl.bindTexture(gl.TEXTURE_2D, inter.fusedTexture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

		if (isReadback) {
			const texelCount = inter.fusedTextureWidth * inter.fusedTextureHeight;
			const readbackData = fusedData!;
			const padded = readbackData.length === texelCount * 4 ? readbackData : (() => { const p = new Float32Array(texelCount * 4); p.set(readbackData); return p; })();
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, inter.fusedTextureWidth, inter.fusedTextureHeight, 0, gl.RGBA, gl.FLOAT, padded);
		} else {
			gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, inter.outputBuffer);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, inter.fusedTextureWidth, inter.fusedTextureHeight, 0, gl.RGBA, gl.FLOAT, 0);
			gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
		}
		gl.bindTexture(gl.TEXTURE_2D, null);

		if (!isReadback) {
			const nativeHandle = inter.fusedTextureBuffer ?? inter.fusedTexture;
			this.readbackHandleMap.set(nativeHandle, {
				outputBuffer: inter.outputBuffer,
				textureWidth: inter.fusedTextureWidth,
				textureHeight: inter.fusedTextureHeight,
			});
			this.readbackHandleMap.set(inter.fusedTexture, {
				outputBuffer: inter.outputBuffer,
				textureWidth: inter.fusedTextureWidth,
				textureHeight: inter.fusedTextureHeight,
			});
			return {
				kind: 'native',
				cityCount,
				azimuthSampleCount: raw.azimuthSampleCount,
				coneLengthMeters,
				attenuationRadians: attenuationRadians ?? 0.2617993878,
				fusedCones: nativeHandle,
			};
		}

		const sliced = fusedData!.slice(0, rayCount * 4);

		return {
			kind: 'readback',
			cityCount,
			azimuthSampleCount: raw.azimuthSampleCount,
			coneLengthMeters,
			attenuationRadians: attenuationRadians ?? 0.2617993878,
			fusedCones: sliced,
		};
	}

	async readbackFusedCones(handle: NativeConeRimHandle, cityCount: number, azimuthSampleCount: number): Promise<Float32Array> {
		if (!(handle instanceof WebGLTexture)) {
			throw new Error('readbackFusedCones: handle is not a WebGL2 native handle');
		}
		const meta = this.readbackHandleMap.get(handle);
		if (!meta) {
			throw new Error('readbackFusedCones: no output buffer found for handle');
		}
		const gl = this.gl;
		const rayCount = cityCount * azimuthSampleCount;
		const allData = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, meta.outputBuffer, rayCount * 4);
		return rayCount * 4 <= allData.length ? allData.slice(0, rayCount * 4) : allData;
	}

	async readbackRawRim(cityCount: number, azimuthSampleCount: number): Promise<Float32Array> {
		const raw = this.rawConesResources;
		if (!raw) {
			throw new Error('Raw cones not prepared - call prepareRawCones first');
		}
		const gl = this.gl;
		const rayCount = cityCount * azimuthSampleCount;
		const data = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, raw.outputBuffer, rayCount * 4);
		return rayCount * 4 <= data.length ? data.slice(0, rayCount * 4) : data;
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

		const inter = this.intersectionsResources;
		const usesTextureBuffer = !!inter?.fusedTextureBuffer;
		const vertexSource = composeWebGl2ShaderSourceWithVersion(
			stripWebGl2VersionDirective(projectionGlsl + '\n' + (usesTextureBuffer ? finalConesTfVertexWebGl2 : finalConesVertexWebGl2)),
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
		const finalCityMatricesPacked = packCityMatricesColumns(this.staticTownPrecompute ?? ({ cityNed2EcefMatrices: new Float32Array(0) } as StaticTownPrecompute), cityCount);
		const cityMatricesTexture = createWebGl2Texture2D(
			gl, gl.RGBA32F, cityCount, 4, gl.RGBA, gl.FLOAT,
			finalCityMatricesPacked,
		);

		this.combinedRawFinalResources = {
			program, transformFeedback, vertexArray,
			geometryOutputBuffer, rimUvOutputBuffer,
			fusedTexture, fusedTextureBuffer: inter?.fusedTextureBuffer,
			fusedTextureWidth: dims.width, fusedTextureHeight: dims.height,
			usesSharedFusedTexture, usesTextureBuffer,
			tPaysBuffer, uniformLocations,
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
			throw new Error('Final cones WebGL2 needs a WebGLTexture fused-cones handle');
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
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, r.cityCount, 4, 0, gl.RGBA, gl.FLOAT, cityMatrices.subarray(0, r.cityCount * 16));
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
	gl.uniform1i(loc.u_cityMatrices, WGL2_CONTRACTS.FINAL_CONES.city_matrices_unit);

	gl.activeTexture(gl.TEXTURE1);
	gl.bindTexture(gl.TEXTURE_2D, fusedTexture);
	gl.uniform1i(loc.u_fusedCones, WGL2_CONTRACTS.FINAL_CONES.fused_cones_unit);
	gl.uniform2f(loc.u_fusedConesTextureSize, r.fusedTextureWidth, r.fusedTextureHeight);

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
		console.log(`[GL2-TRACK] dispose() start — ${this.tracker.summary()}`);
		this.disposeRawCones();
		this.disposeConeIntersections();
		this.disposeFinalCones();
		console.log(`[GL2-TRACK] dispose() end — ${this.tracker.summary()}`);
	}

	private disposeRawCones(): void {
		if (!this.rawConesResources) return;
		const r = this.rawConesResources;
		const gl = this.gl;
		this.tracker.checkContextLost(gl);
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.outputBuffer);
		gl.deleteBuffer(r.dummyBuffer);
		gl.deleteTexture(r.rawRimTextureBuffer);
		gl.deleteTexture(r.cityMatricesTexture);
		gl.deleteTexture(r.cityLinksTexture);
		gl.deleteTexture(r.cityLinkRangesTexture);
		gl.deleteProgram(r.program);
		console.log(`[GL2-TRACK] disposeRawCones done — ${this.tracker.summary()}`);
		this.rawConesResources = null;
	}

	private disposeConeIntersections(): void {
		if (!this.intersectionsResources) return;
		const r = this.intersectionsResources;
		const gl = this.gl;
		this.tracker.checkContextLost(gl);
		gl.deleteTransformFeedback(r.transformFeedback);
		gl.deleteVertexArray(r.vertexArray);
		gl.deleteBuffer(r.outputBuffer);
		gl.deleteBuffer(r.dummyBuffer);
		gl.deleteTexture(r.fusedTexture);
		if (r.fusedTextureBuffer) gl.deleteTexture(r.fusedTextureBuffer);
		gl.deleteTexture(r.cityMatricesTexture);
		gl.deleteTexture(r.overlapCandidatesTexture);
		gl.deleteTexture(r.overlapCandidateCountsTexture);
		gl.deleteProgram(r.program);
		console.log(`[GL2-TRACK] disposeConeIntersections done — ${this.tracker.summary()}`);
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
		if (r.fusedTextureBuffer && !r.usesSharedFusedTexture) {
			gl.deleteTexture(r.fusedTextureBuffer);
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
			u_fusedConesTexture: gl.getUniformLocation(program, 'u_fusedConesTexture'),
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
