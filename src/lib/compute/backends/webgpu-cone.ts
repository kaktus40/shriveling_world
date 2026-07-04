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
	computeIntersectionMetadataByteLength,
	buildConeFinalUniformBlock,
	buildConeIntersectionUniformBlock,
} from '../shared/final-cone-geometry';

import finalConesShaderSource from '$lib/compute/kernels/final-cones/webgpu.wgsl?raw';
import rawConesShaderSource from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import coneIntersectionsShaderSource from '$lib/compute/kernels/cone-intersections/webgpu.wgsl?raw';
import combinedRawIntersectionsShaderSource from '$lib/compute/kernels/combined-raw-intersections/webgpu.wgsl?raw';

import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

interface WebGpuRawConesResources {
	readonly computeShader: ComputeShader;
	readonly matricesStorage: StorageBuffer;
	readonly linkAzimuthsStorage: StorageBuffer;
	readonly linkAlphasStorage: StorageBuffer;
	readonly linkOffsetsStorage: StorageBuffer;
	readonly linkCountsStorage: StorageBuffer;
	readonly baseAlphasStorage: StorageBuffer;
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
	readonly outputCiseledStorage: StorageBuffer;
	readonly outputMetadataStorage: StorageBuffer | null;
	readonly uniformStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	readonly includeDebugMetadata: boolean;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
}

interface WebGpuCombinedRawIntersectionsResources {
	readonly computeShader: ComputeShader;
	readonly matricesStorage: StorageBuffer;
	readonly candidatesStorage: StorageBuffer;
	readonly candidateCountsStorage: StorageBuffer;
	readonly invariantsStorage: StorageBuffer;
	readonly outputCiseledStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	cityCount: number;
	azimuthSampleCount: number;
	coneLengthMeters: number;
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
	private combinedResources: WebGpuCombinedRawIntersectionsResources | null = null;
	private finalResources: WebGpuFinalConesResources | null = null;

	constructor(private readonly engine: WebGPUEngine) {}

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

		const linkAzimuthsStorage = new StorageBuffer(
			this.engine,
			4,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'raw-cones-link-azimuths',
		);

		const linkAlphasStorage = new StorageBuffer(
			this.engine,
			4,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'raw-cones-link-alphas',
		);

		const linkOffsetsStorage = new StorageBuffer(
			this.engine,
			cityCount * 4,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'raw-cones-link-offsets',
		);

		const linkCountsStorage = new StorageBuffer(
			this.engine,
			cityCount * 4,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'raw-cones-link-counts',
		);

		const baseAlphasStorage = new StorageBuffer(
			this.engine,
			cityCount * 4,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ,
			'raw-cones-base-alphas',
		);

		const outputRawRimStorage = new StorageBuffer(
			this.engine,
			outputByteLength,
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
				city_link_azimuths: { group: 0, binding: 1 },
				city_link_alphas: { group: 0, binding: 2 },
				city_link_offsets: { group: 0, binding: 3 },
				city_link_counts: { group: 0, binding: 4 },
				city_base_alphas: { group: 0, binding: 5 },
				uniforms: { group: 0, binding: 6 },
				output_raw_rim_ecef: { group: 0, binding: 7 },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.rawConesResources = {
			computeShader,
			matricesStorage,
			linkAzimuthsStorage,
			linkAlphasStorage,
			linkOffsetsStorage,
			linkCountsStorage,
			baseAlphasStorage,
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
		roadAlphas: Float32Array,
		cityLinkAzimuths: Float32Array,
		cityLinkAlphas: Float32Array,
		cityLinkOffsets: Uint32Array,
		cityLinkCounts: Uint32Array,
		attenuationRadians: number,
	): Promise<ConeGpuRawConesOutput> {
		await this.dispatchRawConesToBuffer(cityMatrices, roadAlphas, cityLinkAzimuths, cityLinkAlphas, cityLinkOffsets, cityLinkCounts, attenuationRadians);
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
		roadAlphas: Float32Array,
		cityLinkAzimuths: Float32Array,
		cityLinkAlphas: Float32Array,
		cityLinkOffsets: Uint32Array,
		cityLinkCounts: Uint32Array,
		attenuationRadians: number,
	): Promise<void> {
		const r = this.rawConesResources;
		if (!r) throw new Error('Raw-cones GPU engine not prepared');
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		r.matricesStorage.update(cityMatrices);

		r.linkAzimuthsStorage.update(cityLinkAzimuths);
		r.linkAlphasStorage.update(cityLinkAlphas);
		r.linkOffsetsStorage.update(cityLinkOffsets);
		r.linkCountsStorage.update(cityLinkCounts);

		r.linkOffsetsStorage.update(new Uint32Array(cityLinkOffsets));
		r.linkCountsStorage.update(new Uint32Array(cityLinkCounts));

		r.baseAlphasStorage.update(roadAlphas);

		r.uniformStorage.update(new Float32Array([
			r.cityCount * r.azimuthSampleCount,
			r.cityCount,
			r.azimuthSampleCount,
			r.coneLengthMeters,
			0,
			attenuationRadians,
			0,
			0,
		]));

		cs.setStorageBuffer('city_matrices', r.matricesStorage);
		cs.setStorageBuffer('city_link_azimuths', r.linkAzimuthsStorage);
		cs.setStorageBuffer('city_link_alphas', r.linkAlphasStorage);
		cs.setStorageBuffer('city_link_offsets', r.linkOffsetsStorage);
		cs.setStorageBuffer('city_link_counts', r.linkCountsStorage);
		cs.setStorageBuffer('city_base_alphas', r.baseAlphasStorage);
		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('output_raw_rim_ecef', r.outputRawRimStorage);

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU raw-cones dispatch failed');
		}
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

		const rayCount = cityCount * azimuthSampleCount;
		const includeDebugMetadata = options?.includeDebugMetadata === true;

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

		const outputCiseledStorage = new StorageBuffer(
			this.engine,
			computeCiseledConeBufferByteLength(cityCount, azimuthSampleCount),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-ciseled',
		);

		const outputMetadataStorage = includeDebugMetadata
			? new StorageBuffer(
				this.engine,
				computeIntersectionMetadataByteLength(cityCount, azimuthSampleCount),
				Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
				'intersections-metadata',
			)
			: null;

		const uniformStorage = new StorageBuffer(
			this.engine,
			4 * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-uniforms',
		);
		uniformStorage.update(new Float32Array(4));

		const bindingsMapping: ComputeBindingMapping = {
			city_matrices: { group: 0, binding: 0 },
			raw_rim_ecef: { group: 0, binding: 1 },
			overlap_candidates: { group: 0, binding: 2 },
			overlap_candidate_counts: { group: 0, binding: 3 },
			uniforms: { group: 0, binding: 4 },
			ciseled_rim_ecef: { group: 0, binding: 5 },
			pair_invariants: { group: 0, binding: 6 },
		};
		if (includeDebugMetadata) {
			bindingsMapping.intersection_metadata = { group: 0, binding: 7 };
		}

		const computeShader = this.createComputeShader({
			name: 'cone-intersections',
			wgsl: coneIntersectionsShaderSource,
			bindingsMapping,
			defines: includeDebugMetadata ? ['#define DEBUG_INTERSECTION_METADATA'] : undefined,
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.intersectionsResources = {
			computeShader,
			matricesStorage,
			candidatesStorage,
			candidateCountsStorage,
			invariantsStorage,
			outputCiseledStorage,
			outputMetadataStorage,
			uniformStorage,
			shaderReadyPromise,
			includeDebugMetadata,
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
			rawRimEcef.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersection-rawrim-dispatch',
		);
		rawRimStorage.update(rawRimEcef);

		r.uniformStorage.update(
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit),
		);

		cs.setStorageBuffer('city_matrices', r.matricesStorage);
		cs.setStorageBuffer('raw_rim_ecef', rawRimStorage);
		cs.setStorageBuffer('overlap_candidates', r.candidatesStorage);
		cs.setStorageBuffer('overlap_candidate_counts', r.candidateCountsStorage);
		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('ciseled_rim_ecef', r.outputCiseledStorage);
		cs.setStorageBuffer('pair_invariants', r.invariantsStorage);
		if (r.outputMetadataStorage) {
			cs.setStorageBuffer('intersection_metadata', r.outputMetadataStorage);
		}

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU cone-intersections dispatch failed');
		}

		const ciseledByteLength = computeCiseledConeBufferByteLength(r.cityCount, r.azimuthSampleCount);

		const ciseledData = await this.readStorageBuffer(r.outputCiseledStorage, ciseledByteLength);

		rawRimStorage.dispose();

		const output: ConeGpuConeIntersectionsOutput = {
			ciseledConeRimEcef: new Float32Array(ciseledData, 0, rayCount * 4),
		};

		if (r.outputMetadataStorage) {
			const metadataByteLength = computeIntersectionMetadataByteLength(r.cityCount, r.azimuthSampleCount);
			const metadataData = await this.readStorageBuffer(r.outputMetadataStorage, metadataByteLength);
			const metadataFloats = new Float32Array(metadataData);
			const metadataUints = new Uint32Array(metadataData);
			const intersectionDistances = new Float32Array(rayCount);
			const winningNeighborCityIndexes = new Uint32Array(rayCount);
			const winningFaceIndexes = new Uint32Array(rayCount);
			const testedFaceCounts = new Uint32Array(rayCount);
			for (let i = 0; i < rayCount; i++) {
				const base = i * 4;
				intersectionDistances[i] = metadataFloats[base];
				winningNeighborCityIndexes[i] = metadataUints[base + 1];
				winningFaceIndexes[i] = metadataUints[base + 2];
				testedFaceCounts[i] = metadataUints[base + 3];
			}
			return {
				...output,
				intersectionDistances,
				winningNeighborCityIndexes,
				winningFaceIndexes,
				testedFaceCounts,
			};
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
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit),
		);

		cs.setStorageBuffer('city_matrices', r.matricesStorage);
		cs.setStorageBuffer('raw_rim_ecef', rawRimStorage);
		cs.setStorageBuffer('overlap_candidates', r.candidatesStorage);
		cs.setStorageBuffer('overlap_candidate_counts', r.candidateCountsStorage);
		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('ciseled_rim_ecef', r.outputCiseledStorage);
		cs.setStorageBuffer('pair_invariants', r.invariantsStorage);
		if (r.outputMetadataStorage) {
			cs.setStorageBuffer('intersection_metadata', r.outputMetadataStorage);
		}

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU cone-intersections dispatch failed');
		}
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
		this.disposeFinalCones();

		const rayCount = cityCount * azimuthSampleCount;
		const geometryByteLength = computeFinalConeGeometryByteLength(cityCount, azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(cityCount, azimuthSampleCount);

		const ciseledRimStorage = new StorageBuffer(
			this.engine,
			ciseledRimEcef.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'cone-ciseled-rim',
		);
		ciseledRimStorage.update(ciseledRimEcef);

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

		// Placeholder uniform block — will be overwritten at dispatch
		uniformStorage.update(new Float32Array(24));

		const computeShader = this.createComputeShader({
			name: 'final-cones',
			wgsl: finalConesShaderSource,
			bindingsMapping: {
				ciseled_rim_ecef: { group: 0, binding: 0 },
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

		cs.setStorageBuffer('ciseled_rim_ecef', r.ciseledRimStorage!);
		cs.setStorageBuffer('raw_rim_ecef', r.rawRimStorage!);
		cs.setStorageBuffer('city_matrices', r.cityMatricesStorage);
		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('output_geometry', r.outputGeometryStorage);
		cs.setStorageBuffer('output_uvs', r.outputUvsStorage);

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU final-cones dispatch failed');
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

	// ═════════════════════════════════════════════════════════════════════════
	//  Combined raw+intersections (single pass, no intermediate readback)
	// ═════════════════════════════════════════════════════════════════════════

	async prepareCombinedRawIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		coneLengthMeters: number,
		neighborLimit: number,
		options?: { includeDebugMetadata?: boolean },
	): Promise<void> {
		this.disposeCombinedRawIntersections();

		const matricesStorage = this.createAndUploadStorage(
			'combined-matrices',
			new Float32Array(cityCount * 16),
		);
		const candidatesStorage = this.createAndUploadStorage(
			'combined-candidates',
			new Uint32Array(cityCount * neighborLimit),
		);
		const candidateCountsStorage = this.createAndUploadStorage(
			'combined-counts',
			new Uint32Array(cityCount),
		);
		const invariantsStorage = this.createAndUploadStorage(
			'combined-invariants',
			new Float32Array(cityCount * neighborLimit * 2),
		);
		const outputCiseledStorage = new StorageBuffer(
			this.engine,
			computeCiseledConeBufferByteLength(cityCount, azimuthSampleCount),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'combined-ciseled',
		);
		const uniformStorage = new StorageBuffer(
			this.engine,
			4 * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'combined-uniforms',
		);
		uniformStorage.update(new Float32Array(4));

		const computeShader = this.createComputeShader({
			name: 'combined-raw-intersections',
			wgsl: combinedRawIntersectionsShaderSource,
			bindingsMapping: {
				city_matrices: { group: 0, binding: 0 },
				road_alpha_radians: { group: 0, binding: 1 },
				overlap_candidates: { group: 0, binding: 2 },
				overlap_candidate_counts: { group: 0, binding: 3 },
				uniforms: { group: 0, binding: 4 },
				ciseled_rim_ecef: { group: 0, binding: 5 },
				pair_invariants: { group: 0, binding: 6 },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.combinedResources = {
			computeShader,
			matricesStorage,
			candidatesStorage,
			candidateCountsStorage,
			invariantsStorage,
			outputCiseledStorage,
			uniformStorage,
			shaderReadyPromise,
			cityCount,
			azimuthSampleCount,
			coneLengthMeters,
			neighborLimit,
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
		const r = this.combinedResources;
		if (!r) throw new Error('Combined raw-intersections GPU engine not prepared');
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		r.matricesStorage.update(cityMatrices);
		r.candidatesStorage.update(overlapCandidates);
		r.candidateCountsStorage.update(overlapCandidateCounts);
		r.invariantsStorage.update(cityPairInvariants);

		const alphaStorage = this.createAndUploadStorage('combined-alpha', roadAlphas);

		r.uniformStorage.update(new Float32Array([
			r.neighborLimit,
			r.cityCount,
			r.azimuthSampleCount,
			r.coneLengthMeters,
			0,
			0,
			0,
			0,
		]));

		cs.setStorageBuffer('city_matrices', r.matricesStorage);
		cs.setStorageBuffer('road_alpha_radians', alphaStorage);
		cs.setStorageBuffer('overlap_candidates', r.candidatesStorage);
		cs.setStorageBuffer('overlap_candidate_counts', r.candidateCountsStorage);
		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('ciseled_rim_ecef', r.outputCiseledStorage);
		cs.setStorageBuffer('pair_invariants', r.invariantsStorage);

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU combined raw-intersections dispatch failed');
		}

		alphaStorage.dispose();

		const ciseledByteLength = computeCiseledConeBufferByteLength(r.cityCount, r.azimuthSampleCount);
		const ciseledData = await this.readStorageBuffer(r.outputCiseledStorage, ciseledByteLength);

		return {
			ciseledConeRimEcef: new Float32Array(ciseledData, 0, rayCount * 4),
		};
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  GPU-resident pipeline (no CPU round-trips between stages)
	// ═════════════════════════════════════════════════════════════════════════

	private async prepareFinalConesFromBuffers(
		ciseledRimStorage: StorageBuffer,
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
				ciseled_rim_ecef: { group: 0, binding: 0 },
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
			ownsInputs: false,
			cityCount,
			azimuthSampleCount,
		};
	}

	async dispatchRoadConePipeline(input: ConeGpuRoadPipelineInput): Promise<ConeGpuOutput> {
		await this.prepareRawCones(input.cityCount, input.azimuthSampleCount, input.coneLengthMeters);
		await this.dispatchRawConesToBuffer(input.cityMatrices, input.roadAlphas, input.cityLinkAzimuths, input.cityLinkAlphas, input.cityLinkOffsets, input.cityLinkCounts, input.attenuationRadians);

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
			intersections.outputCiseledStorage,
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
		this.disposeCombinedRawIntersections();
		this.disposeFinalCones();
	}

	private disposeRawCones(): void {
		if (!this.rawConesResources) return;
		const r = this.rawConesResources;
		r.matricesStorage.dispose();
		r.linkAzimuthsStorage.dispose();
		r.linkAlphasStorage.dispose();
		r.linkOffsetsStorage.dispose();
		r.linkCountsStorage.dispose();
		r.baseAlphasStorage.dispose();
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
		r.outputCiseledStorage.dispose();
		r.outputMetadataStorage?.dispose();
		r.uniformStorage.dispose();
		this.intersectionsResources = null;
	}

	private disposeCombinedRawIntersections(): void {
		if (!this.combinedResources) return;
		const r = this.combinedResources;
		r.matricesStorage.dispose();
		r.candidatesStorage.dispose();
		r.candidateCountsStorage.dispose();
		r.invariantsStorage.dispose();
		r.outputCiseledStorage.dispose();
		r.uniformStorage.dispose();
		this.combinedResources = null;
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
		return new StorageBuffer(
			this.engine,
			byteLength,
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
						if (!settled) { settled = true; reject(new Error(errors ?? 'Compute shader compilation failed')); }
					};
					const poll = () => {
						if (settled) return;
						if (cs.isReady()) { done(); return; }
						requestAnimationFrame(poll);
					};
					requestAnimationFrame(poll);
				});
	}
}
