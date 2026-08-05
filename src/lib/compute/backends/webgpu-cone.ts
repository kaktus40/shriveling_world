import { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { ComputeBindingMapping } from '@babylonjs/core/Engines/Extensions/engine.computeShader.pure';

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
import { WGPU_CONTRACTS } from '../gpu/manifests';
import {
	buildConeRawUniformBlock,
	computeCiseledConeBufferByteLength,
	computeFinalConeGeometryByteLength,
	computeFinalConeUvsByteLength,
	computeRawConeBufferByteLength,
	computeRawRimTextureDimensions,
	CONE_INTERSECTION_UNIFORM_FLOAT_COUNT,
	CONE_RAW_UNIFORM_FLOAT_COUNT,
	COMBINED_RAW_FINAL_UNIFORM_FLOAT_COUNT,
	buildConeIntersectionUniformBlock,
	buildCombinedRawFinalUniformBlock,
} from '../shared/final-cone-geometry';
import {
	computeDynamicTownLinkLookupTables,
	computeAnnualEdgeConeLookupTables,
	type AnnualEdgeConeSamples,
	type DynamicTownPrecompute,
	type StaticTownPrecompute,
} from '$lib/domain/precompute';
import type { PreparedDataset } from '$lib/domain/data';
import { computeStaticTownPrecomputeWithWebGpu } from './static-town-runtime';
import rawConesShaderSource from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import tpaysShaderSource from '$lib/compute/kernels/country-ray-cast/webgpu.wgsl?raw';
import coneIntersectionsShaderSource from '$lib/compute/kernels/cone-intersections/webgpu.wgsl?raw';
import finalConesShaderSource from '$lib/compute/kernels/final-cones/webgpu.wgsl?raw';
import projectionShaderSource from '$lib/compute/kernels/shared/projection/webgpu.wgsl?raw';


import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

interface WebGpuConeIntersectionsResources {
	readonly computeShader: ComputeShader;
	readonly matricesStorage: StorageBuffer;
	readonly candidatesStorage: StorageBuffer;
	readonly candidateCountsStorage: StorageBuffer;
	readonly outputTConesStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	readonly includeDebugMetadata: boolean;
	readonly stabilityLimit: number;
	readonly algorithmMode: number;
	readonly debugWinningNeighborStorage: StorageBuffer;
	readonly debugWinningFaceStorage: StorageBuffer;
	readonly debugTestedCountStorage: StorageBuffer;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
}

interface WebGpuRawConesResources {
	readonly computeShader: ComputeShader;
	readonly cityMatricesStorage: StorageBuffer;
	readonly cityLinksStorage: StorageBuffer;
	readonly cityPrevLinkIndexBySampleStorage: StorageBuffer;
	readonly cityNextLinkIndexBySampleStorage: StorageBuffer;
	readonly outputRawRimStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	cityCount: number;
	azimuthSampleCount: number;
}

interface RawConesLookupCache {
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly cityLinkCount: number;
	readonly terrestrialLinks: Float32Array;
	readonly cityPrevLinkIndexBySample: Uint32Array;
	readonly cityNextLinkIndexBySample: Uint32Array;
}

interface WebGpuCombinedRawFinalResources {
	readonly computeShader: ComputeShader;
	readonly rawRimStorage: StorageBuffer;
	readonly usesSharedRawRimStorage: boolean;
	readonly tPaysStorage: StorageBuffer;
	readonly tConesStorage: StorageBuffer;
	readonly cityMatricesStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly outputGeometryStorage: StorageBuffer;
	readonly outputUvsStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	cityCount: number;
	azimuthSampleCount: number;
}

export class WebGpuConeGpuEngine implements ConeGpuEngine {
	readonly profile = 'webgpu' as const;

	private readonly pipelineCache = new Map<string, ComputeShader>();
	private rawConesResources: WebGpuRawConesResources | null = null;
	private rawConesLookupCache: RawConesLookupCache | null = null;
	private intersectionsResources: WebGpuConeIntersectionsResources | null = null;
	private combinedResources: WebGpuCombinedRawFinalResources | null = null;
	private staticTownPrecompute: StaticTownPrecompute | null = null;

	constructor(private readonly engine: WebGPUEngine) {}

	async setStaticTownPrecompute(staticTown: StaticTownPrecompute): Promise<void> {
		this.staticTownPrecompute = staticTown;
		if (this.rawConesResources) {
			this.rawConesResources.cityMatricesStorage.update(staticTown.cityNed2EcefMatrices);
		}
		if (this.intersectionsResources) {
			this.intersectionsResources.matricesStorage.update(staticTown.cityNed2EcefMatrices);
			this.intersectionsResources.candidatesStorage.update(staticTown.overlapCandidates);
			this.intersectionsResources.candidateCountsStorage.update(staticTown.overlapCandidateCounts);
		}
		if (this.combinedResources) {
			this.combinedResources.cityMatricesStorage.update(staticTown.cityNed2EcefMatrices);
		}
	}

	async computeStaticTown(preparedDataset: PreparedDataset, sectorCount: number, neighborLimit: number): Promise<StaticTownPrecompute> {
		return computeStaticTownPrecomputeWithWebGpu(this.engine, preparedDataset, sectorCount, neighborLimit);
	}

	disposeResources(): void {
		this.disposeRawCones();
		this.disposeConeIntersections();
		this.disposeFinalCones();
		for (const shader of this.pipelineCache.values()) {
			(shader as { dispose?: () => void }).dispose?.();
		}
		this.pipelineCache.clear();
	}

	private logIntersectionPhase(phase: string): void {
		const debug = (globalThis as { __coneDebugIntersectionPhases?: boolean }).__coneDebugIntersectionPhases === true;
		if (debug) console.log(`cone-intersections:${phase}`);
	}

	private createComputeShader(descriptor: {
		name: string;
		wgsl: string;
		bindingsMapping: ComputeBindingMapping;
		entryPoint?: string;
		defines?: string[];
	}): ComputeShader {
		const cacheKey = `${descriptor.wgsl}\n${descriptor.defines?.join('\n') ?? ''}`;
		const cached = this.pipelineCache.get(cacheKey);
		if (cached) return cached;
		const cs = new ComputeShader(
			descriptor.name,
			this.engine,
			{ computeSource: descriptor.wgsl },
			{
				bindingsMapping: descriptor.bindingsMapping,
				entryPoint: descriptor.entryPoint ?? 'main',
				defines: descriptor.defines,
				useExplicitComputePipelineLayout: true,
			},
		);
		this.pipelineCache.set(cacheKey, cs);
		return cs;
	}

	async dispatchTpays(input: TpaysDispatchInput): Promise<Float32Array> {
		const cityCount = input.preparedDataset.cities.length;
		const azimuthSampleCount = input.azimuthSampleCount;
		const rayCount = cityCount * azimuthSampleCount;
		const withTimeout = async <T>(label: string, promise: Promise<T>, timeoutMs = 30_000): Promise<T> => {
			let timeout: ReturnType<typeof setTimeout> | undefined;
			try {
				return await Promise.race([
					promise,
					new Promise<T>((_, reject) => {
						timeout = setTimeout(() => reject(new Error(label)), timeoutMs);
					}),
				]);
			} finally {
				if (timeout) clearTimeout(timeout);
			}
		};
		if (cityCount === 0 || azimuthSampleCount <= 0) {
			return new Float32Array(0);
		}

		const hasContourData =
			input.cityContourIndexes.length >= cityCount &&
			input.countryContourNVectorBuffer.length > 0 &&
			input.countryContourOffsets.length > 0 &&
			input.countryContourSizes.length > 0;
		if (!hasContourData) {
			return new Float32Array(rayCount).fill(Math.PI * 6_371_000);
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

		const cityDataStorage = this.createAndUploadStorage('tpays-city-data', cityData);
		const contourMetaStorage = this.createAndUploadStorage('tpays-contour-meta', contourMeta);
		const contourNVectorStorage = this.createAndUploadStorage('tpays-contour-nvectors', input.countryContourNVectorBuffer);
		const uniformStorage = this.createAndUploadStorage('tpays-uniforms', new Float32Array([azimuthSampleCount, cityCount, contourCount, 0]));
		const outputStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(rayCount * Float32Array.BYTES_PER_ELEMENT / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'tpays-output',
		);

		const computeShader = this.createComputeShader({
			name: 'tpays',
			wgsl: tpaysShaderSource,
			bindingsMapping: {
				city_data: { group: 0, binding: 0 },
				contour_meta: { group: 0, binding: 1 },
				contour_nvectors: { group: 0, binding: 2 },
				uniforms: { group: 0, binding: 3 },
				output_t_pays: { group: 0, binding: 4 },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);
		try {
			computeShader.setStorageBuffer('city_data', cityDataStorage);
			computeShader.setStorageBuffer('contour_meta', contourMetaStorage);
			computeShader.setStorageBuffer('contour_nvectors', contourNVectorStorage);
			computeShader.setStorageBuffer('uniforms', uniformStorage);
			computeShader.setStorageBuffer('output_t_pays', outputStorage);

		await withTimeout('tpays:webgpu:shader-ready', shaderReadyPromise);
		if (!await withTimeout('tpays:webgpu:dispatch', Promise.resolve(computeShader.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)))) {
				throw new Error('WebGPU Tpays dispatch failed');
			}
			await withTimeout('tpays:webgpu:gpu-queue', this.waitForGpuQueue());
			const data = await withTimeout('tpays:webgpu:readback', this.readStorageBuffer(outputStorage, rayCount * Float32Array.BYTES_PER_ELEMENT));
			return new Float32Array(data, 0, rayCount);
		} finally {
			cityDataStorage.dispose();
			contourMetaStorage.dispose();
			contourNVectorStorage.dispose();
			uniformStorage.dispose();
			outputStorage.dispose();
		}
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

		const rawRimByteLength = computeRawConeBufferByteLength(cityCount, azimuthSampleCount);
		const outputRawRimStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(rawRimByteLength / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'raw-cones-output',
		);

		const cityMatricesStorage = this.createAndUploadStorage(
			'raw-cones-city-matrices',
			this.staticTownPrecompute?.cityNed2EcefMatrices.subarray(0, cityCount * 16) ?? new Float32Array(cityCount * 16),
		);
		const cityLinksStorage = this.createAndUploadStorage('raw-cones-city-links', new Float32Array(0));
		const lookupBufferByteLength = cityCount * azimuthSampleCount * Uint32Array.BYTES_PER_ELEMENT;
		const cityPrevLinkIndexBySampleStorage = this.createStorageBuffer(
			'raw-cones-city-prev-link-index',
			lookupBufferByteLength,
			true,
		);
		const cityNextLinkIndexBySampleStorage = this.createStorageBuffer(
			'raw-cones-city-next-link-index',
			lookupBufferByteLength,
			true,
		);
		const uniformStorage = new StorageBuffer(
			this.engine,
			CONE_RAW_UNIFORM_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'raw-cones-uniforms',
		);
		uniformStorage.update(new Float32Array(CONE_RAW_UNIFORM_FLOAT_COUNT));

		const computeShader = this.createComputeShader({
			name: 'raw-cones',
			wgsl: rawConesShaderSource,
			bindingsMapping: {
				uniforms: { group: 0, binding: WGPU_CONTRACTS.RAW_CONES.uniforms },
				city_matrices: { group: 0, binding: WGPU_CONTRACTS.RAW_CONES.city_matrices },
				city_links: { group: 0, binding: WGPU_CONTRACTS.RAW_CONES.city_links },
				city_prev_link_index_by_sample: { group: 0, binding: WGPU_CONTRACTS.RAW_CONES.city_prev_link_index },
				city_next_link_index_by_sample: { group: 0, binding: WGPU_CONTRACTS.RAW_CONES.city_next_link_index },
				raw_rim_ecef: { group: 0, binding: WGPU_CONTRACTS.RAW_CONES.raw_rim_ecef },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);
		this.rawConesResources = {
			computeShader,
			cityMatricesStorage,
			cityLinksStorage,
			cityPrevLinkIndexBySampleStorage,
			cityNextLinkIndexBySampleStorage,
			outputRawRimStorage,
			uniformStorage,
			shaderReadyPromise,
			cityCount,
			azimuthSampleCount,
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
		const cs = r.computeShader;

		const cityCount = Math.min(staticTown.cityNed2EcefMatrices.length / 16, Math.floor(dynamicTown.cityLinkRanges.length / 2));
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
		const rawRimTextureDimensions = computeRawRimTextureDimensions(cityCount, r.azimuthSampleCount, Number.MAX_SAFE_INTEGER);
		r.cityLinksStorage.update(terrestrialLinks);
		r.cityPrevLinkIndexBySampleStorage.update(lookupTables.cityPrevLinkIndexBySample);
		r.cityNextLinkIndexBySampleStorage.update(lookupTables.cityNextLinkIndexBySample);
		r.uniformStorage.update(
			buildConeRawUniformBlock(
				cityCount,
				r.azimuthSampleCount,
				coneLengthMeters,
				dynamicTown.roadAlpha,
				attenuationRadians ?? 0.2617993878,
				rawRimTextureDimensions.width,
				rawRimTextureDimensions.height,
			),
		);

		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('city_matrices', r.cityMatricesStorage);
		cs.setStorageBuffer('city_links', r.cityLinksStorage);
		cs.setStorageBuffer('city_prev_link_index_by_sample', r.cityPrevLinkIndexBySampleStorage);
		cs.setStorageBuffer('city_next_link_index_by_sample', r.cityNextLinkIndexBySampleStorage);
		cs.setStorageBuffer('raw_rim_ecef', r.outputRawRimStorage);

		await r.shaderReadyPromise;
		if (!cs.dispatch(Math.max(Math.ceil((cityCount * r.azimuthSampleCount) / 64), 1), 1, 1)) {
			throw new Error('WebGPU raw-cones dispatch failed');
		}
		await this.waitForGpuQueue();
		if (options?.mode === 'native') {
			const rawConeRimEcef: NativeConeRimHandle = {
				kind: 'native',
				dataBuffer: r.outputRawRimStorage.getBuffer(),
				vertexCount: cityCount * r.azimuthSampleCount * 4,
			};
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

		const rawRimByteLength = cityCount * r.azimuthSampleCount * 4 * Float32Array.BYTES_PER_ELEMENT;
		const data = await this.readStorageBuffer(r.outputRawRimStorage, rawRimByteLength);
		return {
			kind: 'readback',
			cityCount,
			azimuthSampleCount: r.azimuthSampleCount,
			coneLengthMeters,
			attenuationRadians,
			rawConeRimEcef: new Float32Array(data, 0, cityCount * r.azimuthSampleCount * 4),
			coneAlphaRadians: new Float32Array(cityCount * r.azimuthSampleCount).fill(dynamicTown.roadAlpha),
		};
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
			&& this.intersectionsResources.includeDebugMetadata === includeDebugMetadata
		) {
			return;
		}
		this.disposeConeIntersections();

		const rayCount = cityCount * azimuthSampleCount;

		const matricesStorage = this.createAndUploadStorage(
			'intersections-matrices',
			this.staticTownPrecompute?.cityNed2EcefMatrices.subarray(0, cityCount * 16) ?? new Float32Array(cityCount * 16),
		);

		const candidatesStorage = this.createAndUploadStorage(
			'intersections-candidates',
			this.staticTownPrecompute?.overlapCandidates.subarray(0, cityCount * neighborLimit) ?? new Uint32Array(cityCount * neighborLimit),
		);

		const candidateCountsStorage = this.createAndUploadStorage(
			'intersections-counts',
			this.staticTownPrecompute?.overlapCandidateCounts.subarray(0, cityCount) ?? new Uint32Array(cityCount),
		);
		const outputTConesStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(computeCiseledConeBufferByteLength(cityCount, azimuthSampleCount) / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-tcones',
		);

		const uniformStorage = new StorageBuffer(
			this.engine,
			CONE_INTERSECTION_UNIFORM_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-uniforms',
		);
		uniformStorage.update(new Float32Array(CONE_INTERSECTION_UNIFORM_FLOAT_COUNT));

		const debugWinningNeighborStorage = this.createAndUploadStorage('intersections-debug-neighbor', new Uint32Array(rayCount));
		const debugWinningFaceStorage = this.createAndUploadStorage('intersections-debug-face', new Uint32Array(rayCount));
		const debugTestedCountStorage = this.createAndUploadStorage('intersections-debug-tested', new Uint32Array(rayCount));

		const bindingsMapping: ComputeBindingMapping = {
			city_matrices: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.city_matrices },
			raw_rim_ecef: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.raw_rim_ecef },
			overlap_candidates: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.overlap_candidates },
			overlap_candidate_counts: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.overlap_candidate_counts },
			uniforms: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.uniforms },
			t_cones: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.t_cones },
		};

		const computeShader = this.createComputeShader({
			name: 'cone-intersections',
			wgsl: coneIntersectionsShaderSource,
			bindingsMapping,
			defines: undefined,
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.intersectionsResources = {
			computeShader,
			matricesStorage,
			candidatesStorage,
			candidateCountsStorage,
			outputTConesStorage,
			uniformStorage,
			shaderReadyPromise,
			includeDebugMetadata,
			stabilityLimit,
			algorithmMode,
			debugWinningNeighborStorage,
			debugWinningFaceStorage,
			debugTestedCountStorage,
			cityCount,
			azimuthSampleCount,
			neighborLimit,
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
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		const rawNative = !!rawRimEcef && typeof rawRimEcef === 'object' && 'kind' in rawRimEcef && rawRimEcef.kind === 'native';
		const sharedRawCones = (!rawNative && !rawRimEcef) && this.rawConesResources
			&& this.rawConesResources.cityCount === r.cityCount
			&& this.rawConesResources.azimuthSampleCount === r.azimuthSampleCount
			? this.rawConesResources
			: null;
		const rawRimStorage = sharedRawCones?.outputRawRimStorage;
		const rawRimDispatchStorage = rawNative
			? (sharedRawCones?.outputRawRimStorage ?? (() => { throw new Error('Cone-intersections GPU engine needs shared raw-cones storage for native mode'); })())
			: rawRimStorage ?? (() => {
				if (!rawRimEcef || typeof rawRimEcef === 'object') {
					throw new Error('Cone-intersections GPU engine needs raw rim data or a prepared raw-cones stage');
				}
				const rawRimData = rawRimEcef as Float32Array;
				const storage = new StorageBuffer(
				this.engine,
				Math.max(32, Math.ceil(rawRimData.byteLength / 4) * 4),
				Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
				'intersection-rawrim-dispatch',
				);
				storage.update(rawRimData);
				return storage;
			})();

		r.uniformStorage.update(
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit, r.stabilityLimit, r.algorithmMode),
		);

		cs.setStorageBuffer('city_matrices', r.matricesStorage);
		cs.setStorageBuffer('raw_rim_ecef', rawRimDispatchStorage);
		cs.setStorageBuffer('overlap_candidates', r.candidatesStorage);
		cs.setStorageBuffer('overlap_candidate_counts', r.candidateCountsStorage);
		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('t_cones', r.outputTConesStorage);


		this.logIntersectionPhase('dispatch:start');
		await r.shaderReadyPromise;
		const dispatchX = Math.max(Math.ceil(rayCount / 64), 1);
		let dispatched = false;
		for (let attempt = 0; attempt < 120 && !dispatched; attempt += 1) {
			if (cs.dispatch(dispatchX, 1, 1)) {
				dispatched = true;
				break;
			}
			await new Promise<void>((resolve) => setTimeout(resolve, 250));
		}
		if (!dispatched) {
			throw new Error('WebGPU cone-intersections dispatch failed');
		}
		await this.waitForGpuQueue();
		this.logIntersectionPhase('dispatch:done');

		if (options?.mode === 'native') {
			if (!rawRimStorage) {
				rawRimDispatchStorage.dispose();
			}
			const tCones: NativeConeTConesHandle = {
				kind: 'native',
				dataBuffer: r.outputTConesStorage.getBuffer(),
				vertexCount: rayCount,
			};
			return {
				kind: 'native',
				tCones,
				rawConeRimEcef: rawRimStorage
					? {
						kind: 'native',
						dataBuffer: rawRimStorage.getBuffer(),
						vertexCount: r.cityCount * r.azimuthSampleCount * 4,
					}
					: undefined,
			};
		}

		const ciseledByteLength = computeCiseledConeBufferByteLength(r.cityCount, r.azimuthSampleCount);
		this.logIntersectionPhase('readback:start');

		const tConesData = await this.readStorageBuffer(r.outputTConesStorage, ciseledByteLength);
		this.logIntersectionPhase('readback:done');

		if (!rawRimStorage) {
			rawRimDispatchStorage.dispose();
		}

		const output: ConeGpuConeIntersectionsOutput = {
			kind: 'readback',
			tCones: new Float32Array(tConesData, 0, rayCount),
			rawConeRimEcef: (typeof rawRimEcef === 'object' ? new Float32Array(0) : rawRimEcef) ?? new Float32Array(0),
		};

		if (r.includeDebugMetadata) {
			const neighborData = await this.readStorageBuffer(r.debugWinningNeighborStorage, rayCount * Uint32Array.BYTES_PER_ELEMENT);
			const faceData = await this.readStorageBuffer(r.debugWinningFaceStorage, rayCount * Uint32Array.BYTES_PER_ELEMENT);
			const testedData = await this.readStorageBuffer(r.debugTestedCountStorage, rayCount * Uint32Array.BYTES_PER_ELEMENT);
			output.winningNeighborCityIndexes = new Uint32Array(neighborData);
			output.winningFaceIndexes = new Uint32Array(faceData);
			output.testedFaceCounts = new Uint32Array(testedData);
		}

		return output;
	}

	private async dispatchConeIntersectionsFromBuffer(
		rawRimStorage: StorageBuffer,
	): Promise<void> {
		const r = this.intersectionsResources;
		if (!r) throw new Error('Cone-intersections GPU engine not prepared');
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		r.uniformStorage.update(
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit, r.stabilityLimit, r.algorithmMode),
		);

		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('city_matrices', r.matricesStorage);
		cs.setStorageBuffer('raw_rim_ecef', rawRimStorage);
		cs.setStorageBuffer('t_cones', r.outputTConesStorage);
		cs.setStorageBuffer('overlap_candidates', r.candidatesStorage);
		cs.setStorageBuffer('overlap_candidate_counts', r.candidateCountsStorage);
		cs.setStorageBuffer('debug_winning_neighbor', r.debugWinningNeighborStorage);
		cs.setStorageBuffer('debug_winning_face', r.debugWinningFaceStorage);
		cs.setStorageBuffer('debug_tested_count', r.debugTestedCountStorage);

		this.logIntersectionPhase('dispatch:start');
		await r.shaderReadyPromise;
		const dispatchX = Math.max(Math.ceil(rayCount / 64), 1);
		let dispatched = false;
		for (let attempt = 0; attempt < 120 && !dispatched; attempt += 1) {
			if (cs.dispatch(dispatchX, 1, 1)) {
				dispatched = true;
				break;
			}
			await new Promise<void>((resolve) => setTimeout(resolve, 250));
		}
		if (!dispatched) {
			throw new Error('WebGPU cone-intersections dispatch failed');
		}
		await this.waitForGpuQueue();
		this.logIntersectionPhase('dispatch:done');
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Final cones (T3)
	// ═════════════════════════════════════════════════════════════════════════

	async prepareFinalCones(
		cityCount: number,
		azimuthSampleCount: number,
	): Promise<void> {
		if (
			this.combinedResources
			&& this.combinedResources.cityCount === cityCount
			&& this.combinedResources.azimuthSampleCount === azimuthSampleCount
		) {
			return;
		}
		this.disposeFinalCones();

		const rayCount = cityCount * azimuthSampleCount;
		const geometryByteLength = computeFinalConeGeometryByteLength(cityCount, azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(cityCount, azimuthSampleCount);

		const usesSharedRawRimStorage = !!this.rawConesResources
			&& this.rawConesResources.cityCount === cityCount
			&& this.rawConesResources.azimuthSampleCount === azimuthSampleCount;
		const rawRimStorage = usesSharedRawRimStorage
			? this.rawConesResources!.outputRawRimStorage
			: new StorageBuffer(
				this.engine,
				Math.max(32, Math.ceil(rayCount * 4 * Float32Array.BYTES_PER_ELEMENT / 4) * 4),
				Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
				'combined-raw-rim',
			);
		const tPaysStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(rayCount * Float32Array.BYTES_PER_ELEMENT / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'combined-tpays',
		);
		const tConesStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(rayCount * Float32Array.BYTES_PER_ELEMENT / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'combined-tcones',
		);
		const cityMatricesStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(cityCount * 16 * Float32Array.BYTES_PER_ELEMENT / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'combined-city-matrices',
		);
		if (this.staticTownPrecompute) {
			cityMatricesStorage.update(this.staticTownPrecompute.cityNed2EcefMatrices.subarray(0, cityCount * 16));
		}
		const uniformStorage = new StorageBuffer(
			this.engine,
			COMBINED_RAW_FINAL_UNIFORM_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'combined-uniforms',
		);
		uniformStorage.update(new Float32Array(COMBINED_RAW_FINAL_UNIFORM_FLOAT_COUNT));

		const outputGeometryStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(geometryByteLength / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'combined-output-geometry',
		);
		const outputUvsStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(uvsByteLength / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'combined-output-uvs',
		);

		const wgsl = projectionShaderSource + '\n' + finalConesShaderSource;
		const computeShader = this.createComputeShader({
			name: 'final-cones',
			wgsl,
			bindingsMapping: {
				uniforms: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.uniforms },
				city_matrices: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.city_matrices },
				raw_rim_ecef: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.raw_rim_ecef },
				t_pays: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.t_pays },
				t_cones: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.t_cones },
				output_geometry: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.output_geometry },
				output_uvs: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.output_uvs },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.combinedResources = {
			computeShader,
			rawRimStorage,
			usesSharedRawRimStorage,
			tPaysStorage,
			tConesStorage,
			cityMatricesStorage,
			uniformStorage,
			outputGeometryStorage,
			outputUvsStorage,
			shaderReadyPromise,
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
		const r = this.combinedResources;
		if (!r) throw new Error('Combined raw+final GPU engine not prepared');

		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		const rawNative = !!rawRimEcef && typeof rawRimEcef === 'object' && 'kind' in rawRimEcef && rawRimEcef.kind === 'native';
		const tConesNative = !!tCones && typeof tCones === 'object' && 'kind' in tCones && tCones.kind === 'native';

		const sharedRawCones = (!rawNative && !rawRimEcef) && this.rawConesResources
			&& this.rawConesResources.cityCount === r.cityCount
			&& this.rawConesResources.azimuthSampleCount === r.azimuthSampleCount
			? this.rawConesResources
			: null;
		const rawRimStorage = sharedRawCones?.outputRawRimStorage;
		const rawRimDispatchStorage = rawNative
			? (sharedRawCones?.outputRawRimStorage ?? r.rawRimStorage)
			: rawRimStorage ?? (() => {
				if (!rawRimEcef || typeof rawRimEcef === 'object') {
					throw new Error('Final cones GPU engine needs raw rim data or a prepared raw-cones stage');
				}
				r.rawRimStorage.update(rawRimEcef);
				return r.rawRimStorage;
			})();
		r.tPaysStorage.update(tPays);
		const tConesStorage = tConesNative
			? (this.intersectionsResources?.outputTConesStorage ?? r.tConesStorage)
			: r.tConesStorage;
		if (!tConesNative) {
			tConesStorage.update(tCones as Float32Array);
		}
		r.uniformStorage.update(buildCombinedRawFinalUniformBlock(uniforms));

		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('city_matrices', r.cityMatricesStorage);
		cs.setStorageBuffer('raw_rim_ecef', rawRimDispatchStorage);
		cs.setStorageBuffer('t_pays', r.tPaysStorage);
		cs.setStorageBuffer('t_cones', tConesStorage);
		cs.setStorageBuffer('output_geometry', r.outputGeometryStorage);
		cs.setStorageBuffer('output_uvs', r.outputUvsStorage);

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU final-cones dispatch failed');
		}
		await this.waitForGpuQueue();

		if (options?.mode !== 'readback') {
			if (!rawRimStorage) {
				r.rawRimStorage.dispose();
			}
			return {
				kind: 'native',
				finalConeGeometry: {
					kind: 'native',
					dataBuffer: r.outputGeometryStorage.getBuffer(),
					vertexCount: r.cityCount * r.azimuthSampleCount * 3,
				},
				finalConeUvs: {
					kind: 'native',
					dataBuffer: r.outputUvsStorage.getBuffer(),
					vertexCount: r.cityCount * (r.azimuthSampleCount + 1) * 2,
				},
			};
		}

		const geometryByteLength = computeFinalConeGeometryByteLength(r.cityCount, r.azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(r.cityCount, r.azimuthSampleCount);

		const geometryData = await this.readStorageBuffer(r.outputGeometryStorage, geometryByteLength);
		const uvsData = await this.readStorageBuffer(r.outputUvsStorage, uvsByteLength);

		return {
			kind: 'float32',
			finalConeGeometry: new Float32Array(geometryData, 0, r.cityCount * r.azimuthSampleCount * 4),
			finalConeUvs: new Float32Array(uvsData, 0, r.cityCount * (r.azimuthSampleCount + 1) * 2),
		};
	}

	private disposeFinalCones(): void {
		if (!this.combinedResources) return;
		const r = this.combinedResources;
		if (!r.usesSharedRawRimStorage) {
			r.rawRimStorage.dispose();
		}
		r.tPaysStorage.dispose();
		r.tConesStorage.dispose();
		r.cityMatricesStorage.dispose();
		r.uniformStorage.dispose();
		r.outputGeometryStorage.dispose();
		r.outputUvsStorage.dispose();
		this.combinedResources = null;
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
		r.cityMatricesStorage.dispose();
		r.cityLinksStorage.dispose();
		r.cityPrevLinkIndexBySampleStorage.dispose();
		r.cityNextLinkIndexBySampleStorage.dispose();
		r.outputRawRimStorage.dispose();
		r.uniformStorage.dispose();
		this.rawConesResources = null;
		this.rawConesLookupCache = null;
	}

	private disposeConeIntersections(): void {
		if (!this.intersectionsResources) return;
		const r = this.intersectionsResources;
		r.matricesStorage.dispose();
		r.candidatesStorage.dispose();
		r.candidateCountsStorage.dispose();
		r.outputTConesStorage.dispose();
		r.uniformStorage.dispose();
		r.debugWinningNeighborStorage.dispose();
		r.debugWinningFaceStorage.dispose();
		r.debugTestedCountStorage.dispose();
		this.intersectionsResources = null;
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Helpers
	// ═════════════════════════════════════════════════════════════════════════

	private createStorageBuffer(name: string, byteLength: number, readable: boolean): StorageBuffer {
		// WebGPU validation can require a larger binding size than the raw payload
		// for small storage buffers, so keep every storage binding at least 32 bytes.
		const paddedByteLength = Math.max(32, Math.ceil(byteLength / 4) * 4);
		return new StorageBuffer(
			this.engine,
			paddedByteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE |
				Constants.BUFFER_CREATIONFLAG_WRITE |
				(readable ? Constants.BUFFER_CREATIONFLAG_READ : 0),
			name,
		);
	}

	private createAndUploadStorage(name: string, data: Float32Array | Uint32Array): StorageBuffer {
		const storage = this.createStorageBuffer(name, data.byteLength, true);
		storage.update(data);
		return storage;
	}

	private async readStorageBuffer(storage: StorageBuffer, byteLength: number): Promise<ArrayBuffer> {
		const view = await storage.read(0, byteLength, undefined, true);
		const buf = view.buffer as ArrayBuffer;
		return buf.slice(view.byteOffset, view.byteOffset + view.byteLength);
	}

	private async waitForGpuQueue(): Promise<void> {
		await (this.engine as WebGPUEngine & { _device: GPUDevice })._device.queue.onSubmittedWorkDone();
	}

	private makeShaderReadyPromise(cs: ComputeShader): Promise<void> {
		return cs.isReady()
			? Promise.resolve()
			: new Promise<void>((resolve, reject) => {
					let settled = false;
					const done = () => { if (!settled) { settled = true; resolve(); } };
					cs.onCompiled = () => {
						cs.onCompiled = null;
						done();
					};
					cs.onError = (_effect, errors) => {
						cs.onError = null;
						if (!settled) {
							settled = true;
							reject(new Error(errors ?? 'Compute shader compilation failed'));
						}
					};
					const poll = () => {
						if (settled) return;
						if (cs.isReady()) { done(); return; }
						setTimeout(poll, 16);
					};
					setTimeout(poll, 0);
				});
	}
}
