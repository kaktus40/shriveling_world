import { ComputeShader } from '@babylonjs/core/Compute/computeShader';
import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { ComputeBindingMapping } from '@babylonjs/core/Engines/Extensions/engine.computeShader.pure';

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
	computeFinalConeUvsByteLength,
	computeRawConeBufferByteLength,
	computeCiseledConeBufferByteLength,
	CONE_INTERSECTION_UNIFORM_FLOAT_COUNT,
	buildConeFinalUniformBlock,
	buildConeIntersectionUniformBlock,
} from '../shared/final-cone-geometry';

import finalConesShaderSource from '$lib/compute/kernels/final-cones/webgpu.wgsl?raw';
import rawConesShaderSource from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import coneIntersectionsShaderSource from '$lib/compute/kernels/cone-intersections/webgpu.wgsl?raw';


import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

interface WebGpuRawConesResources {
	readonly computeShader: ComputeShader;
	readonly matricesStorage: StorageBuffer;
	readonly citiesDictStorage: StorageBuffer;
	readonly cityLinksStorage: StorageBuffer;
	readonly outputRawRimStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	cityCount: number;
	azimuthSampleCount: number;
	coneLengthMeters: number;
}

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
	readonly debugWinningNeighborStorage: StorageBuffer;
	readonly debugWinningFaceStorage: StorageBuffer;
	readonly debugTestedCountStorage: StorageBuffer;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
}

interface WebGpuFinalConesResources {
	readonly computeShader: ComputeShader;
	readonly ciseledRimStorage: StorageBuffer | null;
	readonly rawRimStorage: StorageBuffer | null;
	readonly cityMatricesStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly outputGeometryStorage: StorageBuffer;
	readonly outputUvsStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	readonly ownsInputs: boolean;
	cityCount: number;
	azimuthSampleCount: number;
}

export class WebGpuConeGpuEngine implements ConeGpuEngine {
	readonly profile = 'webgpu' as const;

	private readonly pipelineCache = new Map<string, ComputeShader>();
	private rawConesResources: WebGpuRawConesResources | null = null;
	private intersectionsResources: WebGpuConeIntersectionsResources | null = null;
	private finalResources: WebGpuFinalConesResources | null = null;

	constructor(private readonly engine: WebGPUEngine) {}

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

	async prepareRawCones(
		cityCount: number,
		azimuthSampleCount: number,
		coneLengthMeters: number,
	): Promise<void> {
		this.disposeRawCones();

		const rayCount = cityCount * azimuthSampleCount;
		const outputByteLength = computeRawConeBufferByteLength(cityCount, azimuthSampleCount);

		const matricesStorage = this.createAndUploadStorage(
			'raw-cones-matrices',
			new Float32Array(cityCount * 16), // placeholder, updated at dispatch
		);

		const citiesDictStorage = new StorageBuffer(
			this.engine,
			Math.max(cityCount * 2 * Float32Array.BYTES_PER_ELEMENT, 8),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'raw-cones-cities-dict',
		);

		const cityLinksStorage = new StorageBuffer(
			this.engine,
			8,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'raw-cones-city-links',
		);

		const outputRawRimStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(outputByteLength / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'raw-cones-output',
		);

		const uniformStorage = new StorageBuffer(
			this.engine,
			8 * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'raw-cones-uniforms',
		);

		uniformStorage.update(new Float32Array(8));

		const computeShader = this.createComputeShader({
			name: 'raw-cones',
			wgsl: rawConesShaderSource,
			bindingsMapping: {
				city_matrices: { group: 0, binding: 0 },
				cities_dict: { group: 0, binding: 1 },
				city_links: { group: 0, binding: 2 },
				uniforms: { group: 0, binding: 3 },
				output_raw_rim_ecef: { group: 0, binding: 4 },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.rawConesResources = {
			computeShader,
			matricesStorage,
			citiesDictStorage,
			cityLinksStorage,
			outputRawRimStorage,
			uniformStorage,
			shaderReadyPromise,
			cityCount,
			azimuthSampleCount,
			coneLengthMeters,
		};
	}

	async dispatchRawCones(
		cityMatrices: Float32Array,
		roadAlpha: number,
		citiesDict: Float32Array,
		cityLinks: Float32Array,
		attenuationRadians: number,
	): Promise<ConeGpuRawConesOutput> {
		await this.dispatchRawConesToBuffer(cityMatrices, roadAlpha, citiesDict, cityLinks, attenuationRadians);
		const r = this.rawConesResources;
		if (!r) throw new Error('Raw-cones GPU engine not prepared');
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const rawRimByteLength = computeRawConeBufferByteLength(r.cityCount, r.azimuthSampleCount);
		const rawData = await this.readStorageBuffer(r.outputRawRimStorage, rawRimByteLength);
		return {
			rawConeRimEcef: new Float32Array(rawData, 0, rayCount * 4),
		};
	}

	private async dispatchRawConesToBuffer(
		cityMatrices: Float32Array,
		roadAlpha: number,
		citiesDict: Float32Array,
		cityLinks: Float32Array,
		attenuationRadians: number,
	): Promise<void> {
		const r = this.rawConesResources;
		if (!r) throw new Error('Raw-cones GPU engine not prepared');
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		r.matricesStorage.update(cityMatrices);
		r.citiesDictStorage.update(citiesDict);
		r.cityLinksStorage.update(cityLinks.length > 0 ? cityLinks : new Float32Array(2));

		r.uniformStorage.update(new Float32Array([
			r.cityCount * r.azimuthSampleCount,
			r.cityCount,
			r.azimuthSampleCount,
			r.coneLengthMeters,
			roadAlpha,
			attenuationRadians,
			0,
			0,
		]));

		cs.setStorageBuffer('city_matrices', r.matricesStorage);
		cs.setStorageBuffer('cities_dict', r.citiesDictStorage);
		cs.setStorageBuffer('city_links', r.cityLinksStorage);
		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('output_raw_rim_ecef', r.outputRawRimStorage);

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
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
		options?: { includeDebugMetadata?: boolean; stabilityLimit?: number },
	): Promise<void> {
		this.disposeConeIntersections();

		const rayCount = cityCount * azimuthSampleCount;
		const includeDebugMetadata = options?.includeDebugMetadata === true;
		const stabilityLimit = options?.stabilityLimit ?? 32;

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
		rawRimEcef: Float32Array,
		overlapCandidates: Uint32Array,
		overlapCandidateCounts: Uint32Array,
		cityPairInvariants: Float32Array,
	): Promise<ConeGpuConeIntersectionsOutput> {
		const r = this.intersectionsResources;
		if (!r) throw new Error('Cone-intersections GPU engine not prepared');
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		r.matricesStorage.update(cityMatrices);
		r.candidatesStorage.update(overlapCandidates);
		r.candidateCountsStorage.update(overlapCandidateCounts);
		r.invariantsStorage.update(cityPairInvariants);

		const rawRimStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(rawRimEcef.byteLength / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersection-rawrim-dispatch',
		);
		rawRimStorage.update(rawRimEcef);

		r.uniformStorage.update(
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit, r.stabilityLimit),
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

		const ciseledByteLength = computeCiseledConeBufferByteLength(r.cityCount, r.azimuthSampleCount);
		this.logIntersectionPhase('readback:start');

		const tConesData = await this.readStorageBuffer(r.outputTConesStorage, ciseledByteLength);
		this.logIntersectionPhase('readback:done');

		rawRimStorage.dispose();

		const output: ConeGpuConeIntersectionsOutput = {
			tCones: new Float32Array(tConesData, 0, rayCount),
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
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit, r.stabilityLimit),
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
	//  Final cones
	// ═════════════════════════════════════════════════════════════════════════

	async prepareFinalCones(
		cityCount: number,
		azimuthSampleCount: number,
		tCones: Float32Array,
		rawRimEcef: Float32Array,
		cityMatrices: Float32Array,
	): Promise<void> {
		this.disposeFinalCones();

		const rayCount = cityCount * azimuthSampleCount;
		const geometryByteLength = computeFinalConeGeometryByteLength(cityCount, azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(cityCount, azimuthSampleCount);

		const ciseledRimStorage = new StorageBuffer(
			this.engine,
			tCones.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'cone-tcones',
		);
		ciseledRimStorage.update(tCones);

		const rawRimStorage = new StorageBuffer(
			this.engine,
			rawRimEcef.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'cone-raw-rim',
		);
		rawRimStorage.update(rawRimEcef);

		const cityMatricesStorage = new StorageBuffer(
			this.engine,
			cityMatrices.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'cone-city-matrices',
		);
		cityMatricesStorage.update(cityMatrices);

		const uniformStorage = new StorageBuffer(
			this.engine,
			24 * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'cone-final-uniforms',
		);

		const outputGeometryStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(geometryByteLength / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'cone-final-geometry',
		);

		const outputUvsStorage = new StorageBuffer(
			this.engine,
			Math.max(32, Math.ceil(uvsByteLength / 4) * 4),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'cone-final-uvs',
		);

		// Placeholder uniform block — will be overwritten at dispatch
		uniformStorage.update(new Float32Array(24));

		const computeShader = this.createComputeShader({
			name: 'final-cones',
			wgsl: finalConesShaderSource,
			bindingsMapping: {
				t_cones: { group: 0, binding: 0 },
				raw_rim_ecef: { group: 0, binding: 1 },
				city_matrices: { group: 0, binding: 2 },
				uniforms: { group: 0, binding: 3 },
				output_geometry: { group: 0, binding: 4 },
				output_uvs: { group: 0, binding: 5 },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.finalResources = {
			computeShader,
			ciseledRimStorage,
			rawRimStorage,
			cityMatricesStorage,
			uniformStorage,
			outputGeometryStorage,
			outputUvsStorage,
			shaderReadyPromise,
			ownsInputs: true,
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

		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		r.uniformStorage.update(buildConeFinalUniformBlock(uniforms));

		cs.setStorageBuffer('t_cones', r.ciseledRimStorage!);
		cs.setStorageBuffer('raw_rim_ecef', r.rawRimStorage!);
		cs.setStorageBuffer('city_matrices', r.cityMatricesStorage);
		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('output_geometry', r.outputGeometryStorage);
		cs.setStorageBuffer('output_uvs', r.outputUvsStorage);

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU final-cones dispatch failed');
		}
		await this.waitForGpuQueue();

		const geometryByteLength = computeFinalConeGeometryByteLength(r.cityCount, r.azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(r.cityCount, r.azimuthSampleCount);

		const geometryData = await this.readStorageBuffer(r.outputGeometryStorage, geometryByteLength);
		const uvsData = await this.readStorageBuffer(r.outputUvsStorage, uvsByteLength);

		return {
			finalConeGeometry: new Float32Array(geometryData, 0, r.cityCount * r.azimuthSampleCount * 4),
			finalConeUvs: new Float32Array(uvsData, 0, r.cityCount * (r.azimuthSampleCount + 1) * 2),
		};
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  GPU-resident pipeline (no CPU round-trips between stages)
	// ═════════════════════════════════════════════════════════════════════════

	private async prepareFinalConesFromBuffers(
		tConesStorage: StorageBuffer,
		rawRimStorage: StorageBuffer,
		cityMatrices: Float32Array,
		cityCount: number,
		azimuthSampleCount: number,
	): Promise<void> {
		this.disposeFinalCones();

		const rayCount = cityCount * azimuthSampleCount;
		const geometryByteLength = computeFinalConeGeometryByteLength(cityCount, azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(cityCount, azimuthSampleCount);

		const cityMatricesStorage = this.createAndUploadStorage('cone-city-matrices', cityMatrices);

		const uniformStorage = new StorageBuffer(
			this.engine,
			24 * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'cone-final-uniforms',
		);
		uniformStorage.update(new Float32Array(24));

		const outputGeometryStorage = new StorageBuffer(
			this.engine,
			geometryByteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'cone-final-geometry',
		);

		const outputUvsStorage = new StorageBuffer(
			this.engine,
			uvsByteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'cone-final-uvs',
		);

		const computeShader = this.createComputeShader({
			name: 'final-cones',
			wgsl: finalConesShaderSource,
			bindingsMapping: {
				t_cones: { group: 0, binding: 0 },
				raw_rim_ecef: { group: 0, binding: 1 },
				city_matrices: { group: 0, binding: 2 },
				uniforms: { group: 0, binding: 3 },
				output_geometry: { group: 0, binding: 4 },
				output_uvs: { group: 0, binding: 5 },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.finalResources = {
			computeShader,
			ciseledRimStorage: tConesStorage,
			rawRimStorage,
			cityMatricesStorage,
			uniformStorage,
			outputGeometryStorage,
			outputUvsStorage,
			shaderReadyPromise,
			ownsInputs: false,
			cityCount,
			azimuthSampleCount,
		};
	}

	async dispatchRoadConePipeline(input: ConeGpuRoadPipelineInput): Promise<ConeGpuOutput> {
		await this.prepareRawCones(input.cityCount, input.azimuthSampleCount, input.coneLengthMeters);
		await this.dispatchRawConesToBuffer(input.cityMatrices, input.roadAlpha, input.citiesDict, input.cityLinks, input.attenuationRadians);

		const raw = this.rawConesResources;
		if (!raw) throw new Error('Raw-cones GPU engine not prepared');

		await this.prepareConeIntersections(input.cityCount, input.azimuthSampleCount, input.neighborLimit);
		// Update static buffers with current data before GPU-resident dispatch
		const r = this.intersectionsResources;
		if (!r) throw new Error('Cone-intersections GPU engine not prepared');
		r.matricesStorage.update(input.cityMatrices);
		r.candidatesStorage.update(input.overlapCandidates);
		r.candidateCountsStorage.update(input.overlapCandidateCounts);
		r.invariantsStorage.update(input.cityPairInvariants);

		// Bind raw rim output buffer directly as input to intersections (GPU-resident, no readback)
		await this.dispatchConeIntersectionsFromBuffer(raw.outputRawRimStorage);

		const intersections = this.intersectionsResources;
		if (!intersections) throw new Error('Cone-intersections GPU engine not prepared');

		await this.prepareFinalConesFromBuffers(
			intersections.outputTConesStorage,
			raw.outputRawRimStorage,
			input.cityMatrices,
			input.cityCount,
			input.azimuthSampleCount,
		);
		return this.dispatchFinalCones(input.restrictionMode, input.finalUniforms);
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
		r.matricesStorage.dispose();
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

	private disposeFinalCones(): void {
		if (!this.finalResources) return;
		const r = this.finalResources;
		if (r.ownsInputs) {
			r.ciseledRimStorage?.dispose();
			r.rawRimStorage?.dispose();
		}
		r.cityMatricesStorage.dispose();
		r.uniformStorage.dispose();
		r.outputGeometryStorage.dispose();
		r.outputUvsStorage.dispose();
		this.finalResources = null;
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
