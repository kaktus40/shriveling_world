import { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { ComputeBindingMapping } from '@babylonjs/core/Engines/Extensions/engine.computeShader.pure';
import type { DataBuffer } from '@babylonjs/core/Buffers/dataBuffer';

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
	buildAnnualConeLinks,
	buildConeLinksFromPrecomputed,
	type AnnualConeSamples,
	type DynamicTownPrecompute,
	type StaticTownPrecompute,
} from '$lib/domain/topology';
import type { PreparedDataset } from '$lib/domain/dataset';
import { computeStaticTownPrecomputeWithWebGpu } from './static-town-runtime';
import rawConesShaderSource from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import tpaysShaderSource from '$lib/compute/kernels/country-ray-cast/webgpu.wgsl?raw';
import coneIntersectionsShaderSource from '$lib/compute/kernels/cone-intersections/webgpu.wgsl?raw';
import finalConesShaderSource from '$lib/compute/kernels/final-cones/webgpu.wgsl?raw';
import projectionShaderSource from '$lib/compute/kernels/shared/projection/webgpu.wgsl?raw';


import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

function dispatchX64(rayCount: number): number {
	return Math.max(Math.ceil(rayCount / 64), 1);
}

function dispatchX128(rayCount: number): number {
	return Math.max(Math.ceil(rayCount / 128), 1);
}

function dispatchY(rayCount: number): number {
	return 1;
}

function dispatchZ(rayCount: number): number {
	return 1;
}

// ─────────────────────────────────────────────────────────────────────────────
// WebGPU memory / device-loss instrumentation
// ─────────────────────────────────────────────────────────────────────────────
class WebGpuResourceTracker {
	private bufferCount = 0;
	private totalBytes = 0;

	recordBuffer(byteLength: number, label: string): void {
		this.bufferCount += 1;
		this.totalBytes += byteLength;
		console.log(`[WGPU-TRACK] buffer ${label} allocated ${(byteLength / 1024).toFixed(1)} KB (total buffers: ${this.bufferCount}, tracked: ${(this.totalBytes / 1024 / 1024).toFixed(1)} MB)`);
	}

	recordDeviceError(error: any, context: string): void {
		console.error(`[WGPU-TRACK] device error in ${context}:`, error);
	}

	summary(): string {
		return `WGPU resources: buffers=${this.bufferCount}, tracked=${(this.totalBytes / 1024 / 1024).toFixed(1)} MB`;
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Raw cones resources
// ─────────────────────────────────────────────────────────────────────────────
interface WebGpuRawConesResources {
	readonly computeShader: ComputeShader;
	readonly cityMatricesStorage: StorageBuffer;
	readonly cityLinksStorage: StorageBuffer;
	readonly cityLinkRangesStorage: StorageBuffer;
	readonly outputRawRimStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	cityCount: number;
	azimuthSampleCount: number;
}

interface WebGpuConeIntersectionsResources {
	readonly computeShader: ComputeShader;
	readonly matricesStorage: StorageBuffer;
	readonly candidatesStorage: StorageBuffer;
	readonly candidateCountsStorage: StorageBuffer;
	readonly outputFusedConesStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	readonly includeDebugMetadata: boolean;
	readonly algorithmMode: number;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
}

interface WebGpuFusedConesAnnualResources {
	readonly outputFusedConesStorage: StorageBuffer;
}

interface WebGpuCombinedRawFinalResources {
	readonly computeShader: ComputeShader;
	readonly fusedStorage: StorageBuffer;
	readonly usesSharedFusedStorage: boolean;
	readonly tPaysStorage: StorageBuffer;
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
	private intersectionsResources: WebGpuConeIntersectionsResources | null = null;
	private combinedResources: WebGpuCombinedRawFinalResources | null = null;
	private readonly fusedAnnualResources = new Set<WebGpuFusedConesAnnualResources>();
	private fusedHandleToResources = new WeakMap<DataBuffer, WebGpuFusedConesAnnualResources>();
	private staticTownPrecompute: StaticTownPrecompute | null = null;
	private readonly tracker = new WebGpuResourceTracker();

	constructor(private readonly engine: WebGPUEngine) {
		console.log(`[WGPU-TRACK] WebGpuConeGpuEngine constructed — ${this.tracker.summary()}`);
		const device = (this.engine as any)._device as GPUDevice | undefined;
		if (device) {
			device.lost.then((info) => {
				console.error(`[WGPU-TRACK] device lost: reason=${info.reason} message=${info.message}`);
				this.tracker.recordDeviceError(info, 'device-lost');
			});
		} else {
			console.warn('[WGPU-TRACK] no GPUDevice available at construction for lost listener');
		}
	}

	dumpTrackerSummary(): void {
		console.log(`[WGPU-TRACK] ${this.tracker.summary()}`);
	}

	private resetGpuTiming(cs: ComputeShader): void {
		const counter = (cs as any).gpuTimeInFrame?.counter as { _fetchResult?: () => void; fetchNewFrame?: () => void } | undefined;
		counter?._fetchResult?.();
		counter?.fetchNewFrame?.();
	}

	private sumGpuTimingMs(...shaders: ComputeShader[]): number | undefined {
		let totalNs = 0;
		let any = false;
		for (const cs of shaders) {
			const counter = (cs as any).gpuTimeInFrame?.counter as { _current?: number } | undefined;
			const ns = counter?._current ?? 0;
			if (ns > 0) {
				totalNs += ns;
				any = true;
			}
		}
		if (!any) return undefined;
		return totalNs / 1e6;
	}

	private async dispatchWithErrorScope(cs: ComputeShader, label: string, dispatchFn: () => boolean): Promise<boolean> {
		const device = (this.engine as any)._device as GPUDevice;
		if (!device) {
			console.error(`[WGPU-TRACK] ${label}: no GPUDevice available`);
			return false;
		}
		device.pushErrorScope('validation');
		device.pushErrorScope('out-of-memory');
		device.pushErrorScope('internal');
		try {
			const ok = dispatchFn();
			await this.waitForGpuQueue();
			const validationErrors = await device.popErrorScope();
			const oomErrors = await device.popErrorScope();
			const internalErrors = await device.popErrorScope();
			if (validationErrors) this.tracker.recordDeviceError(validationErrors, `${label}-validation`);
			if (oomErrors) this.tracker.recordDeviceError(oomErrors, `${label}-oom`);
			if (internalErrors) this.tracker.recordDeviceError(internalErrors, `${label}-internal`);
			if (!ok) {
				console.error(`[WGPU-TRACK] ${label}: dispatch returned false`);
			}
			return ok;
		} catch (error) {
			console.error(`[WGPU-TRACK] ${label}: dispatch threw`, error);
			this.tracker.recordDeviceError(error, label);
			return false;
		}
	}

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

	private ensureStorageCapacity(storage: StorageBuffer, byteLength: number): void {
		const sb = storage as unknown as { _bufferSize: number; _creationFlags: number; _create: (size: number, flags: number) => void };
		if (byteLength <= sb._bufferSize) {
			return;
		}
		const padded = Math.max(32, Math.ceil(byteLength / 4) * 4);
		sb._create(padded, sb._creationFlags);
	}

	async computeStaticTown(preparedDataset: PreparedDataset, sectorCount: number, neighborLimit: number): Promise<StaticTownPrecompute> {
		return computeStaticTownPrecomputeWithWebGpu(this.engine, preparedDataset, sectorCount, neighborLimit);
	}

	disposeResources(): void {
		this.disposeRawCones();
		this.disposeConeIntersections();
		this.disposeFinalCones();
		this.disposeFusedAnnualResources();
		for (const shader of this.pipelineCache.values()) {
			(shader as { dispose?: () => void }).dispose?.();
		}
		this.pipelineCache.clear();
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
		const dispatchOk = await withTimeout('tpays:webgpu:dispatch', this.dispatchWithErrorScope(computeShader, 'tpays', () => computeShader.dispatch(dispatchX64(rayCount), 1, 1)));
		if (!dispatchOk) {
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

		const rayCount = cityCount * azimuthSampleCount;
		const outputStorageByteLength = Math.max(32, Math.ceil(computeRawConeBufferByteLength(cityCount, azimuthSampleCount) / 4) * 4);
		const outputRawRimStorage = new StorageBuffer(
			this.engine,
			outputStorageByteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'raw-cones-output',
		);

		const cityMatricesStorage = this.createAndUploadStorage(
			'raw-cones-city-matrices',
			this.staticTownPrecompute?.cityNed2EcefMatrices.subarray(0, cityCount * 16) ?? new Float32Array(cityCount * 16),
		);
		const cityLinksStorage = this.createAndUploadStorage('raw-cones-city-links', new Float32Array(0));
		const cityLinkRangesStorage = this.createStorageBuffer(
			'raw-cones-city-link-ranges',
			cityCount * 2 * Uint32Array.BYTES_PER_ELEMENT,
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
				city_link_ranges: { group: 0, binding: WGPU_CONTRACTS.RAW_CONES.city_link_ranges },
				fused_cones: { group: 0, binding: WGPU_CONTRACTS.RAW_CONES.fused_cones },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);
		this.rawConesResources = {
			computeShader,
			cityMatricesStorage,
			cityLinksStorage,
			cityLinkRangesStorage,
			outputRawRimStorage,
			uniformStorage,
			shaderReadyPromise,
			cityCount,
			azimuthSampleCount,
		};
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Cone intersections
	// ═════════════════════════════════════════════════════════════════════════

	async prepareConeIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: { includeDebugMetadata?: boolean; algorithmMode?: number },
	): Promise<void> {
		const includeDebugMetadata = options?.includeDebugMetadata === true;
		const algorithmMode = options?.algorithmMode ?? 1;
		if (
			this.intersectionsResources
			&& this.intersectionsResources.cityCount === cityCount
			&& this.intersectionsResources.azimuthSampleCount === azimuthSampleCount
			&& this.intersectionsResources.neighborLimit === neighborLimit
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
		const outputFusedConesStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(computeCiseledConeBufferByteLength(cityCount, azimuthSampleCount) / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-fused-cones',
		);

		const uniformStorage = new StorageBuffer(
			this.engine,
			CONE_INTERSECTION_UNIFORM_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-uniforms',
		);
		uniformStorage.update(new Float32Array(CONE_INTERSECTION_UNIFORM_FLOAT_COUNT));

		const bindingsMapping: ComputeBindingMapping = {
			city_matrices: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.city_matrices },
			fused_cones: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.fused_cones },
			overlap_candidates: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.overlap_candidates },
			overlap_candidate_counts: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.overlap_candidate_counts },
			uniforms: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.uniforms },
			fused_cones_output: { group: 0, binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.fused_cones_output },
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
			outputFusedConesStorage,
			uniformStorage,
			shaderReadyPromise,
			includeDebugMetadata,
			algorithmMode,
			cityCount,
			azimuthSampleCount,
			neighborLimit,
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

		const cityCount = Math.min(staticTown.cityNed2EcefMatrices.length / 16, Math.floor(dynamicTown.cityLinkRanges.length / 2));
		const rayCount = cityCount * raw.azimuthSampleCount;
		const sortedLinks = annualConeSamples
			? buildAnnualConeLinks(annualConeSamples, dynamicTown.roadAlpha)
			: buildConeLinksFromPrecomputed(dynamicTown.terrestrialLinks, dynamicTown.cityLinkRanges);
		const rawRimTextureDimensions = computeRawRimTextureDimensions(cityCount, raw.azimuthSampleCount, Number.MAX_SAFE_INTEGER);

		// Re-use or update uniform buffer
        this.ensureStorageCapacity(raw.uniformStorage, CONE_RAW_UNIFORM_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT);
        raw.uniformStorage.update(
            buildConeRawUniformBlock(
                cityCount,
                raw.azimuthSampleCount,
                coneLengthMeters,
                dynamicTown.roadAlpha,
                attenuationRadians ?? 0.2617993878,
                rawRimTextureDimensions.width,
                rawRimTextureDimensions.height,
            ),
        );
        
        // Pass A
		const rawCs = raw.computeShader;
		rawCs.setStorageBuffer('uniforms', raw.uniformStorage);
		rawCs.setStorageBuffer('city_matrices', raw.cityMatricesStorage);
		rawCs.setStorageBuffer('city_links', raw.cityLinksStorage);
		rawCs.setStorageBuffer('city_link_ranges', raw.cityLinkRangesStorage);
		rawCs.setStorageBuffer('fused_cones', raw.outputRawRimStorage);

		await raw.shaderReadyPromise;
		this.resetGpuTiming(rawCs);
		const rawOk = await this.dispatchWithErrorScope(rawCs, 'raw-cones', () => rawCs.dispatch(dispatchX64(rayCount), 1, 1));
		if (!rawOk) {
			throw new Error('WebGPU raw-cones dispatch failed');
		}

		// ── Pass B: intersections → fusedConesOutput (vec4: xyz = raw rim, w = tCone) ──
		inter.matricesStorage.update(staticTown.cityNed2EcefMatrices.subarray(0, cityCount * 16));
		
		// Re-use or update intersection uniform buffer
        this.ensureStorageCapacity(inter.uniformStorage, CONE_INTERSECTION_UNIFORM_FLOAT_COUNT * Float32Array.BYTES_PER_ELEMENT);
		inter.uniformStorage.update(
			buildConeIntersectionUniformBlock(inter.cityCount, inter.azimuthSampleCount, inter.neighborLimit, inter.algorithmMode),
		);
		
		const interCs = inter.computeShader;
		interCs.setStorageBuffer('city_matrices', inter.matricesStorage);
		interCs.setStorageBuffer('fused_cones', raw.outputRawRimStorage);
		interCs.setStorageBuffer('overlap_candidates', inter.candidatesStorage);
		interCs.setStorageBuffer('overlap_candidate_counts', inter.candidateCountsStorage);
		interCs.setStorageBuffer('uniforms', inter.uniformStorage);


		const isNativeMode = options?.mode !== 'readback';
		const outputStorage = isNativeMode
			? inter.outputFusedConesStorage
			: new StorageBuffer(
				this.engine,
				Math.max(32, Math.ceil(computeCiseledConeBufferByteLength(cityCount, raw.azimuthSampleCount) / 4) * 4),
				Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
				'fused-cones-tmp',
			);
		interCs.setStorageBuffer('fused_cones_output', outputStorage);

		await inter.shaderReadyPromise;
		this.resetGpuTiming(interCs);
		const interOk = await this.dispatchWithErrorScope(interCs, 'cone-intersections', () => interCs.dispatch(dispatchX128(rayCount), 1, 1));
		if (!interOk) {
			throw new Error('WebGPU fused-cones intersections dispatch failed');
		}

		if (isNativeMode) {
			const annual: WebGpuFusedConesAnnualResources = { outputFusedConesStorage: outputStorage };
			this.fusedAnnualResources.add(annual);
			const dataBuffer = outputStorage.getBuffer();
			this.fusedHandleToResources.set(dataBuffer, annual);
			const handle: NativeConeRimHandle = {
				kind: 'native',
				dataBuffer,
				vertexCount: rayCount * 4,
			};
			return {
				kind: 'native',
				cityCount,
				azimuthSampleCount: raw.azimuthSampleCount,
			coneLengthMeters,
			attenuationRadians: attenuationRadians ?? 0.2617993878,
			fusedCones: handle,
			gpuTimingsMs: this.sumGpuTimingMs(rawCs, interCs),
		};
		}

		const ciseledByteLength = computeCiseledConeBufferByteLength(cityCount, raw.azimuthSampleCount);
		const fusedData = await this.readStorageBuffer(outputStorage, ciseledByteLength);
		outputStorage.dispose();
		return {
			kind: 'readback',
			cityCount,
			azimuthSampleCount: raw.azimuthSampleCount,
			coneLengthMeters,
			attenuationRadians: attenuationRadians ?? 0.2617993878,
			fusedCones: new Float32Array(fusedData, 0, rayCount * 4),
			gpuTimingsMs: this.sumGpuTimingMs(rawCs, interCs),
		};
	}

	releaseFusedCones(fusedCones: NativeConeRimHandle): void {
		if ('dataBuffer' in fusedCones) {
			const annual = this.fusedHandleToResources.get(fusedCones.dataBuffer);
			if (annual) {
				annual.outputFusedConesStorage.dispose();
				this.fusedHandleToResources.delete(fusedCones.dataBuffer);
				this.fusedAnnualResources.delete(annual);
			}
		}
	}

	async readbackFusedCones(handle: NativeConeRimHandle, cityCount: number, azimuthSampleCount: number): Promise<Float32Array> {
		if (!('dataBuffer' in handle)) {
			throw new Error('readbackFusedCones: handle is not a WebGPU native handle');
		}
		const annual = this.fusedHandleToResources.get(handle.dataBuffer);
		if (!annual) {
			throw new Error('readbackFusedCones: no resources found for handle');
		}
		const rayCount = cityCount * azimuthSampleCount;
		const byteLength = rayCount * 4 * Float32Array.BYTES_PER_ELEMENT;
		const data = await this.readStorageBuffer(annual.outputFusedConesStorage, byteLength);
		return new Float32Array(data, 0, rayCount * 4);
	}

	private disposeFusedAnnualResources(): void {
		for (const annual of this.fusedAnnualResources) {
			annual.outputFusedConesStorage.dispose();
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

		const usesSharedFusedStorage = !!this.rawConesResources
			&& this.rawConesResources.cityCount === cityCount
			&& this.rawConesResources.azimuthSampleCount === azimuthSampleCount;
		const fusedStorage = usesSharedFusedStorage
			? this.rawConesResources!.outputRawRimStorage
			: new StorageBuffer(
				this.engine,
				Math.max(32, Math.ceil(rayCount * 4 * Float32Array.BYTES_PER_ELEMENT / 4) * 4),
				Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
				'combined-fused',
			);
		const tPaysStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(rayCount * Float32Array.BYTES_PER_ELEMENT / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'combined-tpays',
		);
		const cityMatricesStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(cityCount * 16 * Float32Array.BYTES_PER_ELEMENT / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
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
				fused_cones: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.fused_cones },
				t_pays: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.t_pays },
				output_geometry: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.output_geometry },
				output_uvs: { group: 0, binding: WGPU_CONTRACTS.FINAL_CONES.output_uvs },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.combinedResources = {
			computeShader,
			fusedStorage,
			usesSharedFusedStorage,
			tPaysStorage,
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
		fusedCones: Float32Array | ConeGpuFusedConesOutput | undefined,
		tPays: Float32Array,
		cityMatrices: Float32Array,
		uniforms: CombinedRawFinalInputUniforms,
		options?: { readonly mode?: ComputeOutputMode },
	): Promise<ConeGpuOutput> {
		const r = this.combinedResources;
		if (!r) throw new Error('Combined raw+final GPU engine not prepared');

		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		const fusedNative = !!fusedCones && typeof fusedCones === 'object' && 'kind' in fusedCones && fusedCones.kind === 'native';
		const fusedStorage = fusedNative
			? (() => {
				const handle = (fusedCones as ConeGpuFusedConesNativeOutput).fusedCones;
				if ('dataBuffer' in handle) {
					const annual = this.fusedHandleToResources.get(handle.dataBuffer);
					if (annual) return annual.outputFusedConesStorage;
				}
				throw new Error('Final cones WebGPU needs a native fused-cones storage handle');
			})()
			: r.fusedStorage;

		if (!fusedNative) {
			if (fusedCones instanceof Float32Array) {
				r.fusedStorage.update(fusedCones);
			} else if (fusedCones && typeof fusedCones === 'object' && 'fusedCones' in fusedCones) {
				const data = (fusedCones as ConeGpuFusedConesReadbackOutput).fusedCones;
				r.fusedStorage.update(data);
			}
		}

		r.tPaysStorage.update(tPays);
		r.cityMatricesStorage.update(cityMatrices);
		r.uniformStorage.update(buildCombinedRawFinalUniformBlock(uniforms));

		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('city_matrices', r.cityMatricesStorage);
		cs.setStorageBuffer('fused_cones', fusedStorage);
		cs.setStorageBuffer('t_pays', r.tPaysStorage);
		cs.setStorageBuffer('output_geometry', r.outputGeometryStorage);
		cs.setStorageBuffer('output_uvs', r.outputUvsStorage);

		await r.shaderReadyPromise;

		this.resetGpuTiming(cs);
		const finalOk = await this.dispatchWithErrorScope(cs, 'final-cones', () => cs.dispatch(dispatchX64(rayCount), 1, 1));
		if (!finalOk) {
			throw new Error('WebGPU final-cones dispatch failed');
		}

		if (options?.mode !== 'readback') {
			if (!r.usesSharedFusedStorage && !fusedNative) {
				r.fusedStorage.dispose();
			}
			return {
				kind: 'native',
				finalConeGeometry: {
					kind: 'native',
					dataBuffer: r.outputGeometryStorage.getBuffer(),
					vertexCount: rayCount * 3,
				},
				finalConeUvs: {
					kind: 'native',
					dataBuffer: r.outputUvsStorage.getBuffer(),
					vertexCount: r.cityCount * (r.azimuthSampleCount + 1) * 2,
				},
				gpuTimingsMs: this.sumGpuTimingMs(cs),
			};
		}

		const geometryByteLength = computeFinalConeGeometryByteLength(r.cityCount, r.azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(r.cityCount, r.azimuthSampleCount);

		const geometryData = await this.readStorageBuffer(r.outputGeometryStorage, geometryByteLength);
		const uvsData = await this.readStorageBuffer(r.outputUvsStorage, uvsByteLength);

		return {
			kind: 'float32',
			finalConeGeometry: new Float32Array(geometryData, 0, rayCount * 4),
			finalConeUvs: new Float32Array(uvsData, 0, r.cityCount * (r.azimuthSampleCount + 1) * 2),
			gpuTimingsMs: this.sumGpuTimingMs(cs),
		};
	}

	private disposeFinalCones(): void {
		if (!this.combinedResources) return;
		const r = this.combinedResources;
		if (!r.usesSharedFusedStorage) {
			r.fusedStorage.dispose();
		}
		r.tPaysStorage.dispose();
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
		this.disposeFusedAnnualResources();
	}

	private disposeRawCones(): void {
		if (!this.rawConesResources) return;
		const r = this.rawConesResources;
		r.cityMatricesStorage.dispose();
		r.cityLinksStorage.dispose();
		r.cityLinkRangesStorage.dispose();
		r.outputRawRimStorage.dispose();
		r.uniformStorage.dispose();
		this.rawConesResources = null;
	}

	private disposeConeIntersections(): void {
		if (!this.intersectionsResources) return;
		const r = this.intersectionsResources;
		r.matricesStorage.dispose();
		r.candidatesStorage.dispose();
		r.candidateCountsStorage.dispose();
		r.outputFusedConesStorage.dispose();
		r.uniformStorage.dispose();
		this.intersectionsResources = null;
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Helpers
	// ═════════════════════════════════════════════════════════════════════════

	private createStorageBuffer(name: string, byteLength: number, readable: boolean): StorageBuffer {
		// WebGPU validation can require a larger binding size than the raw payload
		// for small storage buffers, so keep every storage binding at least 32 bytes.
		const paddedByteLength = Math.max(32, Math.ceil(byteLength / 4) * 4);
		const storage = new StorageBuffer(
			this.engine,
			paddedByteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE |
				Constants.BUFFER_CREATIONFLAG_WRITE |
				(readable ? Constants.BUFFER_CREATIONFLAG_READ : 0),
			name,
		);
		this.tracker.recordBuffer(paddedByteLength, name);
		return storage;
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
