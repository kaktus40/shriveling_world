import { describe, expect, it } from 'vitest';
import { ingestDataset, prepareDataset, type PreparedDataset, type PreparedDatasetWithTimeline, type ScientificDatasetTimeline } from '$lib/domain/data';
import { createConePipeline, type ConePreparedDataset } from '$lib/pipeline/cone';
import { prepareDatasetContext, type DatasetComputeContext } from '$lib/domain/pipeline';
import type { ConeGpuEngine, ConeGpuFusedConesOutput } from '$lib/compute/backends/cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '$lib/compute/shared/final-cone-geometry';
import type { ConeIntersectionDispatchOptions } from '$lib/compute/backends/cone-compute-backend';
import type { StaticTownPrecompute } from '$lib/domain/precompute';

function buildTimeline(years: readonly number[]): ScientificDatasetTimeline {
	const yearlyData = new Map(years.map((year) => [year, {
		year,
		maxSpeed: 1,
		modeSpeeds: new Map(),
		modeAlphas: new Map(),
		terrestrialMinAlpha: 0.25,
		roadAlpha: 0.35,
	}]));
	return {
		span: { begin: years[0] ?? 0, end: years[years.length - 1] ?? 0 },
		years: [...years],
		yearlyData,
		diagnostics: [],
	};
}

function buildDataset(): ConePreparedDataset {
	const prepared = prepareDataset(
		ingestDataset({
			datasetKey: 'cone-pipeline-cache-test',
			cities: [
				{ code: 'AMS', name: 'Amsterdam', latitudeDegrees: 52.3676, longitudeDegrees: 4.9041, yearlyRoadAlphaDegrees: { 2024: 8, 2025: 9 } },
				{ code: 'BRU', name: 'Brussels', latitudeDegrees: 50.8503, longitudeDegrees: 4.3517, yearlyRoadAlphaDegrees: { 2024: 10, 2025: 12 } },
				{ code: 'LON', name: 'London', latitudeDegrees: 51.5074, longitudeDegrees: -0.1278, yearlyRoadAlphaDegrees: { 2024: 11, 2025: 13 } },
			],
			edges: [
				{ originCode: 'AMS', destinationCode: 'BRU' },
				{ originCode: 'BRU', destinationCode: 'LON' },
				{ originCode: 'LON', destinationCode: 'AMS' },
			],
		}),
	);
	return {
		...prepared,
		scientificTimeline: buildTimeline([2024, 2025]),
		countryContourNVectorBuffer: new Float32Array(16),
		countryContourOffsets: new Int32Array([0]),
		countryContourSizes: new Int32Array([4]),
		cityContourIndexes: new Int32Array([0, 0, 0]),
	};
}

function createMockEngine() {
  const counts = {
		computeStaticTown: 0,
		prepareFusedCones: 0,
		dispatchFusedCones: 0,
		dispatchTpays: 0,
		prepareFinalCones: 0,
		dispatchFinalCones: 0,
		dispose: 0,
	};
	let capturedCombinedRawFinalUniforms: CombinedRawFinalInputUniforms | null = null;

	function buildStaticTownStub(preparedDataset: PreparedDataset, sectorCount: number, neighborLimit: number): StaticTownPrecompute {
		const cityCount = preparedDataset.cities.length;
		return {
			datasetKey: preparedDataset.datasetKey,
			cityCount,
			sectorCount,
			neighborLimit,
			cityNed2EcefMatrices: new Float32Array(cityCount * 16),
			overlapCandidates: new Uint32Array(Math.max(1, cityCount)),
			overlapCandidateCounts: new Uint32Array(cityCount),
		};
	}

	const gpuEngine: ConeGpuEngine = {
		profile: 'webgpu',
		async setStaticTownPrecompute() {
			return;
		},
		async computeStaticTown(preparedDataset, sectorCount, neighborLimit) {
			counts.computeStaticTown += 1;
			return buildStaticTownStub(preparedDataset, sectorCount, neighborLimit);
		},
		async prepareRawCones(_cityCount: number, _azimuthSampleCount: number) {
		},
		async dispatchRawCones() {
			return {
				kind: 'native' as const,
				cityCount: 3,
				azimuthSampleCount: 24,
				coneLengthMeters: 400_000,
				attenuationRadians: 0.25,
				coneAlphaRadians: new Float32Array(72),
				rawConeRimEcef: { kind: 'native' as const, dataBuffer: {} as any, vertexCount: 72 * 4 },
			};
		},
		async dispatchTpays() {
			counts.dispatchTpays += 1;
			return new Float32Array(12);
		},
		async prepareConeIntersections(_cityCount: number, _azimuthSampleCount: number, _neighborLimit: number, _options?: ConeIntersectionDispatchOptions) {
		},
		async dispatchConeIntersections() {
			return { kind: 'native' as const, tCones: { kind: 'native' as const, dataBuffer: {} as any, vertexCount: 12 }, rawConeRimEcef: undefined };
		},
		async prepareFusedCones() {
			counts.prepareFusedCones += 1;
		},
		async dispatchFusedCones(): Promise<ConeGpuFusedConesOutput> {
			counts.dispatchFusedCones += 1;
			return {
				kind: 'native',
				cityCount: 3,
				azimuthSampleCount: 24,
				coneLengthMeters: 400_000,
				attenuationRadians: 0.25,
				fusedCones: {} as any,
			};
		},
		releaseFusedCones() {},
		async prepareFinalCones() {
			counts.prepareFinalCones += 1;
		},
		async dispatchFinalCones(_fusedCones, _tPays, _cityMatrices, _uniforms, _options?) {
			counts.dispatchFinalCones += 1;
			capturedCombinedRawFinalUniforms = _uniforms;
			return {
				kind: 'float32' as const,
				finalConeGeometry: new Float32Array(12),
				finalConeUvs: new Float32Array(12),
			};
		},
		dispose() {
			counts.dispose += 1;
		},
	};

	return { gpuEngine, counts, getCapturedCombinedRawFinalUniforms: () => capturedCombinedRawFinalUniforms };
}

async function buildDatasetContext(
	preparedDataset: ConePreparedDataset,
	gpuEngine: ConeGpuEngine,
	sectorCount: number,
	neighborLimit: number,
	azimuthSampleCount = 24,
): Promise<DatasetComputeContext> {
	return prepareDatasetContext(preparedDataset, sectorCount, neighborLimit, gpuEngine, azimuthSampleCount);
}

describe('cone pipeline cache lifecycle', () => {
	it('warms the remaining raw-cones years after the first run', async () => {
		const pipeline = createConePipeline();
		const dataset = buildDataset();
		const { gpuEngine, counts } = createMockEngine();
		const input = {
			preparedDataset: dataset,
			year: 2024,
			angularPrecisionDeg: 15,
			neighborLimit: 32,
			restrictionMode: 'raw' as const,
			coneLengthMeters: 400_000,
			userScale: 1,
			projectionStart: 'none' as const,
			projectionEnd: 'none' as const,
			projectionPercent: 100,
			projectionStartSettings: { globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
			projectionEndSettings: { globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
		};

		const ctx = await buildDatasetContext(dataset, gpuEngine, 8, 32);

		await pipeline.run(input, gpuEngine, ctx);
		for (let attempt = 0; attempt < 10 && counts.dispatchFusedCones < 2; attempt += 1) {
			await new Promise((resolve) => setTimeout(resolve, 0));
		}

		expect(counts.prepareFusedCones).toBe(1);
		expect(counts.dispatchFusedCones).toBe(2);

		await pipeline.run({ ...input, year: 2025 }, gpuEngine, ctx);
		expect(counts.prepareFusedCones).toBe(1);
		expect(counts.dispatchFusedCones).toBe(2);
	});

	it('reuses prepared GPU resources across replays and re-prepares after invalidation', async () => {
		const pipeline = createConePipeline();
		const dataset = buildDataset();
		const { gpuEngine, counts, getCapturedCombinedRawFinalUniforms } = createMockEngine();
		const input = {
			preparedDataset: dataset,
			year: 2024,
			angularPrecisionDeg: 15,
			neighborLimit: 32,
			restrictionMode: 'raw' as const,
			coneLengthMeters: 400_000,
			userScale: 1,
			projectionStart: 'none' as const,
			projectionEnd: 'none' as const,
			projectionPercent: 100,
			projectionStartSettings: { globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
			projectionEndSettings: { globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
		};

		const ctx = await buildDatasetContext(dataset, gpuEngine, 8, 32);

		await pipeline.run(input, gpuEngine, ctx);
		await pipeline.run({ ...input, year: 2025 }, gpuEngine, ctx);

		expect(counts.prepareFusedCones).toBe(1);
		expect(counts.prepareFinalCones).toBe(1);
		expect(counts.computeStaticTown).toBe(1);
		expect(counts.dispatchFusedCones).toBe(2);
		expect(counts.dispatchTpays).toBe(1);
		expect(counts.dispatchFinalCones).toBe(2);
		expect(getCapturedCombinedRawFinalUniforms()?.userScale).toBe(1);
		expect(getCapturedCombinedRawFinalUniforms()?.coneLengthMeters).toBe(400_000);

		await pipeline.run({ ...input, coneLengthMeters: 700_000 }, gpuEngine, ctx);

		expect(counts.prepareFusedCones).toBe(1);
		expect(counts.dispatchFusedCones).toBe(2);
		expect(counts.dispatchFinalCones).toBe(3);
		expect(getCapturedCombinedRawFinalUniforms()?.coneLengthMeters).toBe(700_000);

		await pipeline.run({
			...input,
			projectionStart: 'Mercator' as const,
			projectionEnd: 'Winkel' as const,
			projectionPercent: 37,
			projectionStartSettings: {
				globeRadius: 2,
				referenceLongitudeRadians: 0.2,
				referenceLatitudeRadians: -0.3,
				referenceHeightMeters: 150,
				standardParallel1Radians: 0.4,
				standardParallel2Radians: 0.6,
				zCoefficient: 1.25,
			},
			projectionEndSettings: {
				globeRadius: 3,
				referenceLongitudeRadians: -0.15,
				referenceLatitudeRadians: 0.1,
				referenceHeightMeters: 75,
				standardParallel1Radians: 0.2,
				standardParallel2Radians: 0.5,
				zCoefficient: 0.75,
			},
		}, gpuEngine, ctx);

		expect(counts.prepareFusedCones).toBe(1);
		expect(counts.dispatchFusedCones).toBe(2);
		expect(counts.dispatchFinalCones).toBe(4);
		expect(getCapturedCombinedRawFinalUniforms()?.projectionStart).toBe('Mercator');
		expect(getCapturedCombinedRawFinalUniforms()?.projectionEnd).toBe('Winkel');
		expect(getCapturedCombinedRawFinalUniforms()?.projectionPercent).toBe(37);

		pipeline.invalidateIntersectionCache();
		await pipeline.run({ ...input, year: 2025 }, gpuEngine, ctx);

		expect(counts.prepareFusedCones).toBe(2);
		expect(counts.prepareFinalCones).toBe(2);
		expect(counts.dispatchTpays).toBe(1);
		expect(counts.dispatchFusedCones).toBe(2);
		expect(counts.dispatchFinalCones).toBe(5);
		expect(counts.dispose).toBe(0);

		pipeline.dispose();
		expect(counts.dispose).toBe(1);
	});

	it('rebuilds the topology context on neighborLimit or sectorCount change, and raw-cones only on neighborLimit change', async () => {
		const pipeline = createConePipeline();
		const dataset = buildDataset();
		const { gpuEngine, counts } = createMockEngine();
		const baseInput = {
			preparedDataset: dataset,
			year: 2024,
			angularPrecisionDeg: 15,
			neighborLimit: 16,
			sectorCount: 8,
			restrictionMode: 'raw' as const,
			coneLengthMeters: 400_000,
			userScale: 1,
			projectionStart: 'none' as const,
			projectionEnd: 'none' as const,
			projectionPercent: 100,
			projectionStartSettings: { globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
			projectionEndSettings: { globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
		};

		const ctxBase = await buildDatasetContext(dataset, gpuEngine, 8, 16);
		await pipeline.run(baseInput, gpuEngine, ctxBase);
		expect(counts.computeStaticTown).toBe(1);
		expect(counts.prepareFusedCones).toBe(1);

		const ctxNeighbor = await buildDatasetContext(dataset, gpuEngine, 8, 32);
		await pipeline.run({ ...baseInput, neighborLimit: 32 }, gpuEngine, ctxNeighbor);

		expect(counts.computeStaticTown).toBe(2);
		expect(counts.prepareFusedCones).toBe(2);

		const ctxSector = await buildDatasetContext(dataset, gpuEngine, 12, 32);
		await pipeline.run({ ...baseInput, sectorCount: 12, neighborLimit: 32 }, gpuEngine, ctxSector);

		expect(counts.computeStaticTown).toBe(3);
		expect(counts.prepareFusedCones).toBe(2);
	});
});
