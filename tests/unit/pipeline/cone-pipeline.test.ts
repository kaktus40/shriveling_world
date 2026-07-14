import { describe, expect, it } from 'vitest';
import { ingestDataset, prepareDataset, type PreparedDatasetWithTimeline, type ScientificDatasetTimeline } from '$lib/domain/data';
import { createConePipeline } from '$lib/pipeline/cone';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '$lib/compute/shared/final-cone-geometry';
import type { ConeIntersectionDispatchOptions } from '$lib/compute/backends/cone-compute-backend';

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

function buildDataset(): PreparedDatasetWithTimeline {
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
	};
}

function createMockEngine() {
	const counts = {
		prepareConeIntersections: 0,
		prepareCombinedRawFinal: 0,
		dispatchConeIntersections: 0,
		dispatchCombinedRawFinal: 0,
		dispose: 0,
	};

	const gpuEngine: ConeGpuEngine = {
		profile: 'webgpu',
		async prepareConeIntersections(_cityCount: number, _azimuthSampleCount: number, _neighborLimit: number, _options?: ConeIntersectionDispatchOptions) {
			counts.prepareConeIntersections += 1;
		},
		async dispatchConeIntersections() {
			counts.dispatchConeIntersections += 1;
			return { tCones: new Float32Array(12) };
		},
		async prepareCombinedRawFinal() {
			counts.prepareCombinedRawFinal += 1;
		},
		async dispatchCombinedRawFinal(_rawRimEcef: Float32Array, _tPays: Float32Array, _tCones: Float32Array, _cityMatrices: Float32Array, _uniforms: CombinedRawFinalInputUniforms) {
			counts.dispatchCombinedRawFinal += 1;
			return {
				finalConeGeometry: new Float32Array(12),
				finalConeUvs: new Float32Array(12),
			};
		},
		dispose() {
			counts.dispose += 1;
		},
	};

	return { gpuEngine, counts };
}

describe('cone pipeline cache lifecycle', () => {
	it('reuses prepared GPU resources across replays and re-prepares after invalidation', async () => {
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
			ecefToAppScale: 1,
			projectionStart: 'none' as const,
			projectionEnd: 'none' as const,
			projectionPercent: 100,
			projectionStartSettings: { globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
			projectionEndSettings: { globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
		};

		await pipeline.run(input, gpuEngine);
		await pipeline.run({ ...input, year: 2025 }, gpuEngine);

		expect(counts.prepareConeIntersections).toBe(1);
		expect(counts.prepareCombinedRawFinal).toBe(1);
		expect(counts.dispatchConeIntersections).toBe(2);
		expect(counts.dispatchCombinedRawFinal).toBe(2);

		pipeline.invalidateIntersectionCache();
		await pipeline.run({ ...input, year: 2025 }, gpuEngine);

		expect(counts.prepareConeIntersections).toBe(2);
		expect(counts.prepareCombinedRawFinal).toBe(2);
		expect(counts.dispose).toBe(0);

		pipeline.dispose();
		expect(counts.dispose).toBe(1);
	});
});
