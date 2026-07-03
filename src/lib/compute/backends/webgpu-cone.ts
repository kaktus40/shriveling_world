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
	buildConeFinalUniformBlock,
	buildConeIntersectionUniformBlock,
} from '../shared/final-cone-geometry';

import finalConesShaderSource from '$lib/compute/kernels/final-cones/webgpu.wgsl?raw';
import rawConesShaderSource from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import coneIntersectionsShaderSource from '$lib/compute/kernels/cone-intersections/webgpu.wgsl?raw';

import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

interface WebGpuRawConesResources {
	readonly computeShader: ComputeShader;
	readonly outputRawRimStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	cityCount: number;
	azimuthSampleCount: number;
	coneLengthMeters: number;
}

interface WebGpuConeIntersectionsResources {
	readonly computeShader: ComputeShader;
	readonly outputCiseledStorage: StorageBuffer;
	readonly outputDistancesStorage: StorageBuffer;
	readonly outputWinningNeighborStorage: StorageBuffer;
	readonly outputWinningFaceStorage: StorageBuffer;
	readonly outputTestedCountStorage: StorageBuffer;
	readonly uniformStorage: StorageBuffer;
	readonly shaderReadyPromise: Promise<void>;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
}

interface WebGpuFinalConesResources {
	readonly computeShader: ComputeShader;
	readonly ciseledRimStorage: StorageBuffer;
	readonly rawRimStorage: StorageBuffer;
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
	private finalResources: WebGpuFinalConesResources | null = null;

	constructor(private readonly engine: WebGPUEngine) {}

	private createComputeShader(descriptor: {
		name: string;
		wgsl: string;
		bindingsMapping: ComputeBindingMapping;
		entryPoint?: string;
	}): ComputeShader {
		const cached = this.pipelineCache.get(descriptor.wgsl);
		if (cached) return cached;
		const cs = new ComputeShader(
			descriptor.name,
			this.engine,
			{ computeSource: descriptor.wgsl },
			{
				bindingsMapping: descriptor.bindingsMapping,
				entryPoint: descriptor.entryPoint ?? 'main',
			},
		);
		this.pipelineCache.set(descriptor.wgsl, cs);
		return cs;
	}

	async dispatchRoadConePipeline(input: ConeGpuRoadPipelineInput): Promise<ConeGpuOutput> {
		this.dispose();

		const rayCount = input.cityCount * input.azimuthSampleCount;
		const rawRimByteLength = computeRawConeBufferByteLength(input.cityCount, input.azimuthSampleCount);
		const ciseledByteLength = computeCiseledConeBufferByteLength(input.cityCount, input.azimuthSampleCount);
		const geometryByteLength = computeFinalConeGeometryByteLength(input.cityCount, input.azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(input.cityCount, input.azimuthSampleCount);

		const cityMatricesStorage = this.createAndUploadStorage('road-pipeline-city-matrices', input.cityMatrices);
		const roadAlphaStorage = this.createAndUploadStorage('road-pipeline-road-alpha', input.roadAlphaRadians);
		const overlapCandidatesStorage = this.createAndUploadStorage('road-pipeline-overlap-candidates', input.overlapCandidates);
		const overlapCandidateCountsStorage = this.createAndUploadStorage('road-pipeline-overlap-counts', input.overlapCandidateCounts);

		const rawUniformStorage = this.createStorageBuffer('road-pipeline-raw-uniforms', 4 * Float32Array.BYTES_PER_ELEMENT, false);
		rawUniformStorage.update(new Float32Array([
			rayCount,
			input.cityCount,
			input.azimuthSampleCount,
			input.coneLengthMeters,
		]));

		const intersectionUniformStorage = this.createStorageBuffer('road-pipeline-intersection-uniforms', 4 * Float32Array.BYTES_PER_ELEMENT, false);
		intersectionUniformStorage.update(buildConeIntersectionUniformBlock(input.cityCount, input.azimuthSampleCount, input.neighborLimit));

		const finalUniformStorage = this.createStorageBuffer('road-pipeline-final-uniforms', 24 * Float32Array.BYTES_PER_ELEMENT, false);
		finalUniformStorage.update(buildConeFinalUniformBlock(input.finalUniforms));

		const rawRimStorage = this.createStorageBuffer('road-pipeline-raw-rim', rawRimByteLength, true);
		const ciseledRimStorage = this.createStorageBuffer('road-pipeline-ciseled-rim', ciseledByteLength, true);
		const intersectionDistancesStorage = this.createStorageBuffer('road-pipeline-intersection-distances', rayCount * Float32Array.BYTES_PER_ELEMENT, true);
		const winningNeighborStorage = this.createStorageBuffer('road-pipeline-winning-neighbor', rayCount * Uint32Array.BYTES_PER_ELEMENT, true);
		const winningFaceStorage = this.createStorageBuffer('road-pipeline-winning-face', rayCount * Uint32Array.BYTES_PER_ELEMENT, true);
		const testedCountStorage = this.createStorageBuffer('road-pipeline-tested-count', rayCount * Uint32Array.BYTES_PER_ELEMENT, true);
		const outputGeometryStorage = this.createStorageBuffer('road-pipeline-final-geometry', geometryByteLength, true);
		const outputUvsStorage = this.createStorageBuffer('road-pipeline-final-uvs', uvsByteLength, true);

		const rawShader = this.createComputeShader({
			name: 'raw-cones',
			wgsl: rawConesShaderSource,
			bindingsMapping: {
				city_matrices: { group: 0, binding: 0 },
				road_alpha_radians: { group: 0, binding: 1 },
				uniforms: { group: 0, binding: 2 },
				output_raw_rim_ecef: { group: 0, binding: 3 },
			},
		});
		const intersectionShader = this.createComputeShader({
			name: 'cone-intersections',
			wgsl: coneIntersectionsShaderSource,
			bindingsMapping: {
				city_matrices: { group: 0, binding: 0 },
				raw_rim_ecef: { group: 0, binding: 1 },
				overlap_candidates: { group: 0, binding: 2 },
				overlap_candidate_counts: { group: 0, binding: 3 },
				uniforms: { group: 0, binding: 4 },
				ciseled_rim_ecef: { group: 0, binding: 5 },
				intersection_distances: { group: 0, binding: 6 },
				winning_neighbor_indexes: { group: 0, binding: 7 },
				winning_face_indexes: { group: 0, binding: 8 },
				tested_face_counts: { group: 0, binding: 9 },
			},
		});
		const finalShader = this.createComputeShader({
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

		try {
			rawShader.setStorageBuffer('city_matrices', cityMatricesStorage);
			rawShader.setStorageBuffer('road_alpha_radians', roadAlphaStorage);
			rawShader.setStorageBuffer('uniforms', rawUniformStorage);
			rawShader.setStorageBuffer('output_raw_rim_ecef', rawRimStorage);
			await this.makeShaderReadyPromise(rawShader);
			if (!rawShader.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
				throw new Error('WebGPU road pipeline raw-cones dispatch failed');
			}

			intersectionShader.setStorageBuffer('city_matrices', cityMatricesStorage);
			intersectionShader.setStorageBuffer('raw_rim_ecef', rawRimStorage);
			intersectionShader.setStorageBuffer('overlap_candidates', overlapCandidatesStorage);
			intersectionShader.setStorageBuffer('overlap_candidate_counts', overlapCandidateCountsStorage);
			intersectionShader.setStorageBuffer('uniforms', intersectionUniformStorage);
			intersectionShader.setStorageBuffer('ciseled_rim_ecef', ciseledRimStorage);
			intersectionShader.setStorageBuffer('intersection_distances', intersectionDistancesStorage);
			intersectionShader.setStorageBuffer('winning_neighbor_indexes', winningNeighborStorage);
			intersectionShader.setStorageBuffer('winning_face_indexes', winningFaceStorage);
			intersectionShader.setStorageBuffer('tested_face_counts', testedCountStorage);
			await this.makeShaderReadyPromise(intersectionShader);
			if (!intersectionShader.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
				throw new Error('WebGPU road pipeline cone-intersections dispatch failed');
			}

			finalShader.setStorageBuffer('ciseled_rim_ecef', ciseledRimStorage);
			finalShader.setStorageBuffer('raw_rim_ecef', rawRimStorage);
			finalShader.setStorageBuffer('city_matrices', cityMatricesStorage);
			finalShader.setStorageBuffer('uniforms', finalUniformStorage);
			finalShader.setStorageBuffer('output_geometry', outputGeometryStorage);
			finalShader.setStorageBuffer('output_uvs', outputUvsStorage);
			await this.makeShaderReadyPromise(finalShader);
			if (!finalShader.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
				throw new Error('WebGPU road pipeline final-cones dispatch failed');
			}

			const geometryData = await this.readStorageBuffer(outputGeometryStorage, geometryByteLength);
			const uvsData = await this.readStorageBuffer(outputUvsStorage, uvsByteLength);
			return {
				finalConeGeometry: new Float32Array(geometryData, 0, rayCount * 4),
				finalConeUvs: new Float32Array(uvsData, 0, input.cityCount * (input.azimuthSampleCount + 1) * 2),
			};
		} finally {
			cityMatricesStorage.dispose();
			roadAlphaStorage.dispose();
			overlapCandidatesStorage.dispose();
			overlapCandidateCountsStorage.dispose();
			rawUniformStorage.dispose();
			intersectionUniformStorage.dispose();
			finalUniformStorage.dispose();
			rawRimStorage.dispose();
			ciseledRimStorage.dispose();
			intersectionDistancesStorage.dispose();
			winningNeighborStorage.dispose();
			winningFaceStorage.dispose();
			testedCountStorage.dispose();
			outputGeometryStorage.dispose();
			outputUvsStorage.dispose();
		}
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

		const outputRawRimStorage = new StorageBuffer(
			this.engine,
			outputByteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'raw-cones-output',
		);

		const uniformStorage = new StorageBuffer(
			this.engine,
			4 * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'raw-cones-uniforms',
		);

		uniformStorage.update(new Float32Array(4));

		const computeShader = this.createComputeShader({
			name: 'raw-cones',
			wgsl: rawConesShaderSource,
			bindingsMapping: {
				city_matrices: { group: 0, binding: 0 },
				road_alpha_radians: { group: 0, binding: 1 },
				uniforms: { group: 0, binding: 2 },
				output_raw_rim_ecef: { group: 0, binding: 3 },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.rawConesResources = {
			computeShader,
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
		roadAlphaRadians: Float32Array,
	): Promise<ConeGpuRawConesOutput> {
		const r = this.rawConesResources;
		if (!r) throw new Error('Raw-cones GPU engine not prepared');
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		// Upload city matrices as storage buffer
		const matricesStorage = new StorageBuffer(
			this.engine,
			cityMatrices.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'raw-cones-matrices-dispatch',
		);
		matricesStorage.update(cityMatrices);

		// Upload road alpha radians as storage buffer
		const alphaStorage = new StorageBuffer(
			this.engine,
			roadAlphaRadians.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'raw-cones-alpha-dispatch',
		);
		alphaStorage.update(roadAlphaRadians);

		r.uniformStorage.update(new Float32Array([
			r.cityCount * r.azimuthSampleCount,
			r.cityCount,
			r.azimuthSampleCount,
			r.coneLengthMeters,
		]));

		cs.setStorageBuffer('city_matrices', matricesStorage);
		cs.setStorageBuffer('road_alpha_radians', alphaStorage);
		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('output_raw_rim_ecef', r.outputRawRimStorage);

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU raw-cones dispatch failed');
		}

		const rawRimByteLength = computeRawConeBufferByteLength(r.cityCount, r.azimuthSampleCount);
		const rawData = await this.readStorageBuffer(r.outputRawRimStorage, rawRimByteLength);

		matricesStorage.dispose();
		alphaStorage.dispose();

		return {
			rawConeRimEcef: new Float32Array(rawData, 0, rayCount * 4),
		};
	}

	// ═════════════════════════════════════════════════════════════════════════
	//  Cone intersections
	// ═════════════════════════════════════════════════════════════════════════

	async prepareConeIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
	): Promise<void> {
		this.disposeConeIntersections();

		const rayCount = cityCount * azimuthSampleCount;

		const outputCiseledStorage = new StorageBuffer(
			this.engine,
			computeCiseledConeBufferByteLength(cityCount, azimuthSampleCount),
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-ciseled',
		);

		const outputDistancesStorage = new StorageBuffer(
			this.engine,
			rayCount * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-distances',
		);

		const outputWinningNeighborStorage = new StorageBuffer(
			this.engine,
			rayCount * Uint32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-winning-neighbor',
		);

		const outputWinningFaceStorage = new StorageBuffer(
			this.engine,
			rayCount * Uint32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-winning-face',
		);

		const outputTestedCountStorage = new StorageBuffer(
			this.engine,
			rayCount * Uint32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-tested-count',
		);

		const uniformStorage = new StorageBuffer(
			this.engine,
			4 * Float32Array.BYTES_PER_ELEMENT,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersections-uniforms',
		);
		uniformStorage.update(new Float32Array(4));

		const computeShader = this.createComputeShader({
			name: 'cone-intersections',
			wgsl: coneIntersectionsShaderSource,
			bindingsMapping: {
				city_matrices: { group: 0, binding: 0 },
				raw_rim_ecef: { group: 0, binding: 1 },
				overlap_candidates: { group: 0, binding: 2 },
				overlap_candidate_counts: { group: 0, binding: 3 },
				uniforms: { group: 0, binding: 4 },
				ciseled_rim_ecef: { group: 0, binding: 5 },
				intersection_distances: { group: 0, binding: 6 },
				winning_neighbor_indexes: { group: 0, binding: 7 },
				winning_face_indexes: { group: 0, binding: 8 },
				tested_face_counts: { group: 0, binding: 9 },
			},
		});

		const shaderReadyPromise = this.makeShaderReadyPromise(computeShader);

		this.intersectionsResources = {
			computeShader,
			outputCiseledStorage,
			outputDistancesStorage,
			outputWinningNeighborStorage,
			outputWinningFaceStorage,
			outputTestedCountStorage,
			uniformStorage,
			shaderReadyPromise,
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
	): Promise<ConeGpuConeIntersectionsOutput> {
		const r = this.intersectionsResources;
		if (!r) throw new Error('Cone-intersections GPU engine not prepared');
		const rayCount = r.cityCount * r.azimuthSampleCount;
		const cs = r.computeShader;

		const matricesStorage = new StorageBuffer(
			this.engine,
			cityMatrices.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersection-matrices-dispatch',
		);
		matricesStorage.update(cityMatrices);

		const rawRimStorage = new StorageBuffer(
			this.engine,
			rawRimEcef.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersection-rawrim-dispatch',
		);
		rawRimStorage.update(rawRimEcef);

		const candidatesStorage = new StorageBuffer(
			this.engine,
			overlapCandidates.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersection-candidates-dispatch',
		);
		candidatesStorage.update(overlapCandidates);

		const candidateCountsStorage = new StorageBuffer(
			this.engine,
			overlapCandidateCounts.byteLength,
			Constants.BUFFER_CREATIONFLAG_STORAGE | Constants.BUFFER_CREATIONFLAG_READ | Constants.BUFFER_CREATIONFLAG_WRITE,
			'intersection-counts-dispatch',
		);
		candidateCountsStorage.update(overlapCandidateCounts);

		r.uniformStorage.update(
			buildConeIntersectionUniformBlock(r.cityCount, r.azimuthSampleCount, r.neighborLimit),
		);

		cs.setStorageBuffer('city_matrices', matricesStorage);
		cs.setStorageBuffer('raw_rim_ecef', rawRimStorage);
		cs.setStorageBuffer('overlap_candidates', candidatesStorage);
		cs.setStorageBuffer('overlap_candidate_counts', candidateCountsStorage);
		cs.setStorageBuffer('uniforms', r.uniformStorage);
		cs.setStorageBuffer('ciseled_rim_ecef', r.outputCiseledStorage);
		cs.setStorageBuffer('intersection_distances', r.outputDistancesStorage);
		cs.setStorageBuffer('winning_neighbor_indexes', r.outputWinningNeighborStorage);
		cs.setStorageBuffer('winning_face_indexes', r.outputWinningFaceStorage);
		cs.setStorageBuffer('tested_face_counts', r.outputTestedCountStorage);

		await r.shaderReadyPromise;

		if (!cs.dispatch(Math.max(Math.ceil(rayCount / 64), 1), 1, 1)) {
			throw new Error('WebGPU cone-intersections dispatch failed');
		}

		const ciseledByteLength = computeCiseledConeBufferByteLength(r.cityCount, r.azimuthSampleCount);

		const ciseledData = await this.readStorageBuffer(r.outputCiseledStorage, ciseledByteLength);
		const distanceData = await this.readStorageBuffer(r.outputDistancesStorage, rayCount * Float32Array.BYTES_PER_ELEMENT);
		const neighborData = await this.readStorageBuffer(r.outputWinningNeighborStorage, rayCount * Uint32Array.BYTES_PER_ELEMENT);
		const faceData = await this.readStorageBuffer(r.outputWinningFaceStorage, rayCount * Uint32Array.BYTES_PER_ELEMENT);
		const testedData = await this.readStorageBuffer(r.outputTestedCountStorage, rayCount * Uint32Array.BYTES_PER_ELEMENT);

		matricesStorage.dispose();
		rawRimStorage.dispose();
		candidatesStorage.dispose();
		candidateCountsStorage.dispose();

		return {
			ciseledConeRimEcef: new Float32Array(ciseledData, 0, rayCount * 4),
			intersectionDistances: new Float32Array(distanceData, 0, rayCount),
			winningNeighborCityIndexes: new Uint32Array(neighborData, 0, rayCount),
			winningFaceIndexes: new Uint32Array(faceData, 0, rayCount),
			testedFaceCounts: new Uint32Array(testedData, 0, rayCount),
		};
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

		cs.setStorageBuffer('ciseled_rim_ecef', r.ciseledRimStorage);
		cs.setStorageBuffer('raw_rim_ecef', r.rawRimStorage);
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
		r.outputRawRimStorage.dispose();
		r.uniformStorage.dispose();
		this.rawConesResources = null;
	}

	private disposeConeIntersections(): void {
		if (!this.intersectionsResources) return;
		const r = this.intersectionsResources;
		r.outputCiseledStorage.dispose();
		r.outputDistancesStorage.dispose();
		r.outputWinningNeighborStorage.dispose();
		r.outputWinningFaceStorage.dispose();
		r.outputTestedCountStorage.dispose();
		r.uniformStorage.dispose();
		this.intersectionsResources = null;
	}

	private disposeFinalCones(): void {
		if (!this.finalResources) return;
		const r = this.finalResources;
		r.ciseledRimStorage.dispose();
		r.rawRimStorage.dispose();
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
		const dataBuffer = storage.getBuffer();
		const gpuBuffer: any = dataBuffer.underlyingResource;
		const device: any = (this.engine as any)._device;

		const readBuffer = device.createBuffer({
			size: byteLength,
			usage: 5, // COPY_DST (4) | MAP_READ (1)
		});

		const commandEncoder = device.createCommandEncoder();
		commandEncoder.copyBufferToBuffer(gpuBuffer, 0, readBuffer, 0, byteLength);
		device.queue.submit([commandEncoder.finish()]);

		await readBuffer.mapAsync(1); // MAP_READ
		const mappedRange = readBuffer.getMappedRange(0, byteLength);
		const result = (mappedRange as ArrayBuffer).slice(0);
		readBuffer.unmap();
		readBuffer.destroy();

		return result;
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
