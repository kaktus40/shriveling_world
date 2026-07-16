import { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { ComputeBindingMapping } from '@babylonjs/core/Engines/Extensions/engine.computeShader.pure';

import type {
	ConeGpuEngine,
	ConeGpuOutput,
	ConeGpuConeIntersectionsOutput,
	ConeIntersectionDispatchOptions,
} from './cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';
import {
	buildConeRawUniformBlock,
	computeCiseledConeBufferByteLength,
	computeFinalConeGeometryByteLength,
	computeFinalConeUvsByteLength,
	computeRawConeBufferByteLength,
	CONE_INTERSECTION_UNIFORM_FLOAT_COUNT,
	CONE_RAW_UNIFORM_FLOAT_COUNT,
	COMBINED_RAW_FINAL_UNIFORM_FLOAT_COUNT,
	buildConeIntersectionUniformBlock,
	buildCombinedRawFinalUniformBlock,
} from '../shared/final-cone-geometry';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/precompute';
import type { PreparedDataset } from '$lib/domain/data';
import { computeStaticTownPrecomputeWithWebGpu } from './static-town-runtime';

import rawConesShaderSource from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import coneIntersectionsShaderSource from '$lib/compute/kernels/cone-intersections/webgpu.wgsl?raw';
import combinedRawFinalShaderSource from '$lib/compute/kernels/combined-raw-final/webgpu.wgsl?raw';
import projectionShaderSource from '$lib/compute/kernels/shared/projection/webgpu.wgsl?raw';


import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

interface WebGpuConeIntersectionsResources {
	readonly computeShader: ComputeShader;
	readonly matricesStorage: StorageBuffer;
	readonly candidatesStorage: StorageBuffer;
	readonly candidateCountsStorage: StorageBuffer;
	readonly invariantsStorage: StorageBuffer;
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
	readonly citiesDictStorage: StorageBuffer;
	readonly cityLinksStorage: StorageBuffer;
	readonly outputRawRimStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	cityCount: number;
	azimuthSampleCount: number;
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
	private intersectionsResources: WebGpuConeIntersectionsResources | null = null;
	private combinedResources: WebGpuCombinedRawFinalResources | null = null;

	constructor(private readonly engine: WebGPUEngine) {}

	async computeStaticTown(preparedDataset: PreparedDataset, sectorCount: number, neighborLimit: number): Promise<StaticTownPrecompute> {
		return computeStaticTownPrecomputeWithWebGpu(this.engine, preparedDataset, sectorCount, neighborLimit);
	}

	disposeResources(): void {
		this.disposeRawCones();
		this.disposeConeIntersections();
		this.disposeCombinedRawFinal();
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

	// ═════════════════════════════════════════════════════════════════════════
	//  Raw cones
	// ═════════════════════════════════════════════════════════════════════════

	async prepareRawCones(cityCount: number, azimuthSampleCount: number): Promise<void> {
		this.disposeRawCones();

		const rawRimByteLength = computeRawConeBufferByteLength(cityCount, azimuthSampleCount);
		const outputRawRimStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(rawRimByteLength / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'raw-cones-output',
		);

		const cityMatricesStorage = this.createAndUploadStorage('raw-cones-city-matrices', new Float32Array(cityCount * 16));
		const citiesDictStorage = this.createAndUploadStorage('raw-cones-cities-dict', new Float32Array(cityCount * 2));
		const cityLinksStorage = this.createAndUploadStorage('raw-cones-city-links', new Float32Array(0));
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
				uniforms: { group: 0, binding: 0 },
				city_matrices: { group: 0, binding: 1 },
				cities_dict: { group: 0, binding: 2 },
				city_links: { group: 0, binding: 3 },
				raw_rim_ecef: { group: 0, binding: 4 },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);
		this.rawConesResources = {
			computeShader,
			cityMatricesStorage,
			citiesDictStorage,
			cityLinksStorage,
			outputRawRimStorage,
			uniformStorage,
			shaderReadyPromise,
			cityCount,
			azimuthSampleCount,
		};
	}

	async dispatchRawCones(
		staticTown: StaticTownPrecompute,
		dynamicTown: DynamicTownPrecompute,
		coneLengthMeters: number,
		attenuationRadians?: number,
	): Promise<void> {
		const r = this.rawConesResources;
		if (!r) throw new Error('Raw-cones GPU engine not prepared');
		const cs = r.computeShader;

		const cityCount = Math.min(staticTown.cityNed2EcefMatrices.length / 16, dynamicTown.citiesDict.length / 2);
		r.cityMatricesStorage.update(staticTown.cityNed2EcefMatrices.subarray(0, cityCount * 16));
		r.citiesDictStorage.update(dynamicTown.citiesDict.subarray(0, cityCount * 2));
		r.cityLinksStorage.update(dynamicTown.cityLinks);
		r.uniformStorage.update(
			buildConeRawUniformBlock(
				cityCount,
				r.azimuthSampleCount,
				coneLengthMeters,
				dynamicTown.roadAlpha,
				attenuationRadians ?? 0.2617993878,
			),
		);

		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('city_matrices', r.cityMatricesStorage);
		cs.setStorageBuffer('cities_dict', r.citiesDictStorage);
		cs.setStorageBuffer('city_links', r.cityLinksStorage);
		cs.setStorageBuffer('raw_rim_ecef', r.outputRawRimStorage);

		await r.shaderReadyPromise;
		if (!cs.dispatch(Math.max(Math.ceil((cityCount * r.azimuthSampleCount) / 64), 1), 1, 1)) {
			throw new Error('WebGPU raw-cones dispatch failed');
		}
		await this.waitForGpuQueue();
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
		this.disposeConeIntersections();

		const rayCount = cityCount * azimuthSampleCount;
		const includeDebugMetadata = options?.includeDebugMetadata === true;
		const stabilityLimit = options?.stabilityLimit ?? 32;
		const algorithmMode = options?.algorithmMode ?? 0;

		const matricesStorage = this.createAndUploadStorage(
			'intersections-matrices',
			new Float32Array(cityCount * 16), // placeholder, updated at dispatch
		);

		const candidatesStorage = this.createAndUploadStorage(
			'intersections-candidates',
			new Uint32Array(cityCount * neighborLimit),
		);

		const candidateCountsStorage = this.createAndUploadStorage(
			'intersections-counts',
			new Uint32Array(cityCount),
		);

		const invariantsStorage = this.createAndUploadStorage(
			'intersections-invariants',
			new Float32Array(cityCount * neighborLimit * 2),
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
			uniforms: { group: 0, binding: 0 },
			city_matrices: { group: 0, binding: 1 },
			raw_rim_ecef: { group: 0, binding: 2 },
			t_cones: { group: 0, binding: 3 },
			overlap_candidates: { group: 0, binding: 4 },
			overlap_candidate_counts: { group: 0, binding: 5 },
			pair_invariants: { group: 0, binding: 6 },
			debug_winning_neighbor: { group: 0, binding: 7 },
			debug_winning_face: { group: 0, binding: 8 },
			debug_tested_count: { group: 0, binding: 9 },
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
			invariantsStorage,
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
		rawRimEcef: Float32Array | undefined,
		overlapCandidates: Uint32Array,
		overlapCandidateCounts: Uint32Array,
		cityPairInvariants: Float32Array,
		options?: { readonly readback?: boolean },
	): Promise<ConeGpuConeIntersectionsOutput> {
		const r = this.intersectionsResources;
		if (!r) throw new Error('Cone-intersections GPU engine not prepared');
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		r.matricesStorage.update(cityMatrices);
		r.candidatesStorage.update(overlapCandidates);
		r.candidateCountsStorage.update(overlapCandidateCounts);
		r.invariantsStorage.update(cityPairInvariants);

		const sharedRawCones = this.rawConesResources
			&& this.rawConesResources.cityCount === r.cityCount
			&& this.rawConesResources.azimuthSampleCount === r.azimuthSampleCount
			? this.rawConesResources
			: null;
		const rawRimStorage = sharedRawCones?.outputRawRimStorage;
		const rawRimDispatchStorage = rawRimStorage ?? (() => {
			if (!rawRimEcef) {
				throw new Error('Cone-intersections GPU engine needs raw rim data or a prepared raw-cones stage');
			}
			const storage = new StorageBuffer(
				this.engine,
				Math.max(32, Math.ceil(rawRimEcef.byteLength / 4) * 4),
				Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
				'intersection-rawrim-dispatch',
			);
			storage.update(rawRimEcef);
			return storage;
		})();

		r.uniformStorage.update(
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit, r.stabilityLimit, r.algorithmMode),
		);

		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('city_matrices', r.matricesStorage);
		cs.setStorageBuffer('raw_rim_ecef', rawRimDispatchStorage);
		cs.setStorageBuffer('t_cones', r.outputTConesStorage);
		cs.setStorageBuffer('overlap_candidates', r.candidatesStorage);
		cs.setStorageBuffer('overlap_candidate_counts', r.candidateCountsStorage);
		cs.setStorageBuffer('pair_invariants', r.invariantsStorage);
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

		if (options?.readback === false) {
			if (!rawRimStorage) {
				rawRimDispatchStorage.dispose();
			}
			return {
				tCones: new Float32Array(0),
				rawConeRimEcef: new Float32Array(0),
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
			tCones: new Float32Array(tConesData, 0, rayCount),
			rawConeRimEcef: rawRimEcef ?? new Float32Array(0),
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
		cs.setStorageBuffer('pair_invariants', r.invariantsStorage);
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
	//  Combined raw+final (T3)
	// ═════════════════════════════════════════════════════════════════════════

	async prepareCombinedRawFinal(
		cityCount: number,
		azimuthSampleCount: number,
	): Promise<void> {
		this.disposeCombinedRawFinal();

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

		const wgsl = projectionShaderSource + '\n' + combinedRawFinalShaderSource;
		const computeShader = this.createComputeShader({
			name: 'combined-raw-final',
			wgsl,
			bindingsMapping: {
				uniforms: { group: 0, binding: 0 },
				city_matrices: { group: 0, binding: 1 },
				raw_rim_ecef: { group: 0, binding: 2 },
				t_pays: { group: 0, binding: 3 },
				t_cones: { group: 0, binding: 4 },
				output_geometry: { group: 0, binding: 5 },
				output_uvs: { group: 0, binding: 6 },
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

	async dispatchCombinedRawFinal(
		rawRimEcef: Float32Array | undefined,
		tPays: Float32Array,
		tCones: Float32Array,
		cityMatrices: Float32Array,
		uniforms: CombinedRawFinalInputUniforms,
		options?: { readonly readback?: boolean },
	): Promise<ConeGpuOutput> {
		const r = this.combinedResources;
		if (!r) throw new Error('Combined raw+final GPU engine not prepared');

		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		const sharedRawCones = this.rawConesResources
			&& this.rawConesResources.cityCount === r.cityCount
			&& this.rawConesResources.azimuthSampleCount === r.azimuthSampleCount
			? this.rawConesResources
			: null;
		const rawRimStorage = sharedRawCones?.outputRawRimStorage;
		const rawRimDispatchStorage = rawRimStorage ?? (() => {
			if (!rawRimEcef) {
				throw new Error('Combined raw+final GPU engine needs raw rim data or a prepared raw-cones stage');
			}
			r.rawRimStorage.update(rawRimEcef);
			return r.rawRimStorage;
		})();
		r.tPaysStorage.update(tPays);
		r.tConesStorage.update(tCones);
		r.cityMatricesStorage.update(cityMatrices);
		r.uniformStorage.update(buildCombinedRawFinalUniformBlock(uniforms));

		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('city_matrices', r.cityMatricesStorage);
		cs.setStorageBuffer('raw_rim_ecef', rawRimDispatchStorage);
		cs.setStorageBuffer('t_pays', r.tPaysStorage);
		cs.setStorageBuffer('t_cones', r.tConesStorage);
		cs.setStorageBuffer('output_geometry', r.outputGeometryStorage);
		cs.setStorageBuffer('output_uvs', r.outputUvsStorage);

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU combined-raw-final dispatch failed');
		}
		await this.waitForGpuQueue();

		if (options?.readback === false) {
			if (!rawRimStorage) {
				r.rawRimStorage.dispose();
			}
			return {
				finalConeGeometry: new Float32Array(0),
				finalConeUvs: new Float32Array(0),
			};
		}

		const geometryByteLength = computeFinalConeGeometryByteLength(r.cityCount, r.azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(r.cityCount, r.azimuthSampleCount);

		const geometryData = await this.readStorageBuffer(r.outputGeometryStorage, geometryByteLength);
		const uvsData = await this.readStorageBuffer(r.outputUvsStorage, uvsByteLength);

		return {
			finalConeGeometry: new Float32Array(geometryData, 0, r.cityCount * r.azimuthSampleCount * 4),
			finalConeUvs: new Float32Array(uvsData, 0, r.cityCount * (r.azimuthSampleCount + 1) * 2),
		};
	}

	private disposeCombinedRawFinal(): void {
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
		this.disposeCombinedRawFinal();
	}

	private disposeRawCones(): void {
		if (!this.rawConesResources) return;
		const r = this.rawConesResources;
		r.cityMatricesStorage.dispose();
		r.citiesDictStorage.dispose();
		r.cityLinksStorage.dispose();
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
		r.invariantsStorage.dispose();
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
