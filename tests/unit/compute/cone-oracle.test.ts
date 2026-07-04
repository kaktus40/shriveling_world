import { describe, expect, it } from 'vitest';
import { ingestDataset, prepareDataset } from '$lib/domain/data';
import {
	computeStaticTownPrecomputeCpu,
	computeDynamicTownPrecomputeForYearCpu,
} from '$lib/domain/precompute/cpu';
import {
	computeRawConePrecomputeCpu,
	computeConeAlphaSamplesCpu,
	getRawConeAzimuthRadians,
	buildRawConeLocalNedDirection,
} from '$lib/domain/precompute/cpu/raw-cone-cpu';
import { computeFinalConePrecomputeCpu } from '$lib/domain/precompute/cpu/final-cone-cpu';
import { runCpuConeIntersectionStage } from '$lib/compute/cpu/cone';
import {
	encodeFinalConeRestrictionMode,
	decodeFinalConeRestrictionMode,
} from '$lib/compute/shared';
import type { ConeIntersectionOraclePrecompute } from '$lib/domain/precompute';
import type { DynamicTownPrecompute } from '$lib/domain/precompute';

function buildTestData() {
	const prepared = prepareDataset(
		ingestDataset({
			datasetKey: 'cone-test',
			cities: [
				{
					code: 'AMS',
					name: 'Amsterdam',
					latitudeDegrees: 52.3676,
					longitudeDegrees: 4.9041,
					yearlyRoadAlphaDegrees: { 2024: 8, 2025: 9 },
				},
				{
					code: 'BRU',
					name: 'Brussels',
					latitudeDegrees: 50.8503,
					longitudeDegrees: 4.3517,
					yearlyRoadAlphaDegrees: { 2024: 10, 2025: 12 },
				},
				{
					code: 'LON',
					name: 'London',
					latitudeDegrees: 51.5074,
					longitudeDegrees: -0.1278,
					yearlyRoadAlphaDegrees: { 2024: 11, 2025: 13 },
				},
			],
			edges: [
				{ originCode: 'AMS', destinationCode: 'BRU' },
				{ originCode: 'BRU', destinationCode: 'AMS' },
				{ originCode: 'AMS', destinationCode: 'LON' },
				{ originCode: 'LON', destinationCode: 'AMS' },
				{ originCode: 'BRU', destinationCode: 'LON' },
				{ originCode: 'LON', destinationCode: 'BRU' },
			],
		}),
	);
	return prepared;
}

const commonOptions = {
	sectorCount: 8,
	neighborLimit: 2,
	azimuthSampleCount: 36,
	coneLengthMeters: 500_000,
};

describe('cone CPU oracle pipeline', () => {
	const prepared = buildTestData();
	const staticTown = computeStaticTownPrecomputeCpu(prepared, commonOptions);
	const dynamicTown = computeDynamicTownPrecomputeForYearCpu(prepared, staticTown, 2024);

	it('produces correct raw cone azimuth samples', () => {
		expect(getRawConeAzimuthRadians(0, 360)).toBe(0);
		expect(getRawConeAzimuthRadians(180, 360)).toBeCloseTo(Math.PI, 5);
		expect(() => getRawConeAzimuthRadians(360, 360)).toThrow();
		expect(() => getRawConeAzimuthRadians(0, 2)).toThrow();
	});

	it('produces correct raw cone local NED direction', () => {
		const direction = buildRawConeLocalNedDirection(0, 0, 100);
		expect(direction[0]).toBeCloseTo(100, 5);
		expect(direction[1]).toBeCloseTo(0, 5);
		expect(direction[2]).toBeCloseTo(0, 5);
	});

	it('computes alpha samples for all cities', () => {
		const alphaSamples = computeConeAlphaSamplesCpu(dynamicTown, {
			shape: 'road',
			azimuthSampleCount: 36,
			attenuationRadians: Math.PI / 2,
		});
		expect(alphaSamples.cityCount).toBe(3);
		expect(alphaSamples.coneAlphaRadians).toHaveLength(3 * 36);
	});

	it('uses road alpha for cities without raw-cone links', () => {
		const noLinkDynamicTown: DynamicTownPrecompute = {
			...dynamicTown,
			roadAlpha: 0.42,
			roadAlphaRadians: new Float32Array([0.42, 0.42, 0.42]),
			citiesDict: new Float32Array([-1, -1, -1, -1, -1, -1]),
			cityLinks: new Float32Array(),
			cityFastestTerrestrialAlphaRadians: new Float32Array([0.42, 0.42, 0.42]),
		};
		const alphaSamples = computeConeAlphaSamplesCpu(noLinkDynamicTown, {
			shape: 'complex',
			azimuthSampleCount: 12,
			attenuationRadians: Math.PI / 4,
		});

		for (const alpha of alphaSamples.coneAlphaRadians) {
			expect(alpha).toBeCloseTo(0.42, 6);
		}
	});

	it('interpolates circularly across the 0 / 2PI seam', () => {
		const roadAlpha = 0.8;
		const fastAlpha = 0.2;
		const seamDynamicTown: DynamicTownPrecompute = {
			...dynamicTown,
			roadAlpha,
			roadAlphaRadians: new Float32Array([roadAlpha]),
			citiesDict: new Float32Array([0, 1]),
			cityLinks: new Float32Array([
				Math.PI / 18,
				fastAlpha,
				2 * Math.PI - Math.PI / 18,
				fastAlpha,
			]),
			cityLinkOffsets: new Uint32Array([0]),
			cityLinkCounts: new Uint32Array([2]),
			cityLinkDestinationIndexes: new Uint32Array([0, 0]),
			cityLinkAzimuthRadians: new Float32Array([Math.PI / 18, 2 * Math.PI - Math.PI / 18]),
			cityLinkAlphaRadians: new Float32Array([fastAlpha, fastAlpha]),
			cityFastestTerrestrialAlphaRadians: new Float32Array([fastAlpha]),
		};
		const alphaSamples = computeConeAlphaSamplesCpu(seamDynamicTown, {
			shape: 'complex',
			azimuthSampleCount: 36,
			attenuationRadians: Math.PI / 3,
		});

		expect(alphaSamples.coneAlphaRadians[0]).toBeCloseTo(fastAlpha, 6);
		expect(alphaSamples.coneAlphaRadians[18]).toBeCloseTo(roadAlpha, 6);
	});

	it('produces raw cone rims in ECEF', () => {
		const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
			shape: 'road',
			azimuthSampleCount: 36,
			coneLengthMeters: 500_000,
		});
		expect(rawCones.cityCount).toBe(3);
		expect(rawCones.azimuthSampleCount).toBe(36);
		expect(rawCones.rawConeRimEcef).toHaveLength(3 * 36 * 4);
		expect(rawCones.shape).toBe('road');
		const summitX = staticTown.cityNed2EcefMatrices[12];
		const summitY = staticTown.cityNed2EcefMatrices[13];
		const summitZ = staticTown.cityNed2EcefMatrices[14];
		const rimDistance = Math.hypot(
			rawCones.rawConeRimEcef[0] - summitX,
			rawCones.rawConeRimEcef[1] - summitY,
			rawCones.rawConeRimEcef[2] - summitZ,
		);
		expect(rimDistance).toBeGreaterThan(0);
		expect(Array.from(rawCones.rawConeRimEcef.slice(0, 3))).not.toEqual([summitX, summitY, summitZ]);
	});

	it('produces oracle intersections via dispatcher', () => {
		const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
			shape: 'road',
			azimuthSampleCount: 36,
			coneLengthMeters: 500_000,
		});
		const result = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'oracle');
		expect(result.cityCount).toBe(3);
		expect(result.azimuthSampleCount).toBe(36);
		expect(result.ciseledConeRimEcef).toHaveLength(3 * 36 * 4);
		expect(result.testedFaceCounts).toBeUndefined();

		const debugResult = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'oracle', {
			includeDebugMetadata: true,
		});
		expect(debugResult.testedFaceCounts).toHaveLength(3 * 36);
	});

	it('produces final cone geometry with UVs', () => {
		const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
			shape: 'road',
			azimuthSampleCount: 36,
			coneLengthMeters: 500_000,
		});
		const intersections = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'oracle');

		const citySummitsEcef = new Float32Array(3 * 3);
		for (let i = 0; i < 3; i++) {
			citySummitsEcef[i * 3] = staticTown.cityNed2EcefMatrices[i * 16 + 12];
			citySummitsEcef[i * 3 + 1] = staticTown.cityNed2EcefMatrices[i * 16 + 13];
			citySummitsEcef[i * 3 + 2] = staticTown.cityNed2EcefMatrices[i * 16 + 14];
		}

		const result = computeFinalConePrecomputeCpu(
			intersections,
			rawCones,
			6_371_000,
			citySummitsEcef,
			'cones-only',
			{ begin: 1, end: 2, percent: 50 },
		);
		expect(result.cityCount).toBe(3);
		expect(result.azimuthSampleCount).toBe(36);
		expect(result.finalConeGeometryEcef).toHaveLength(3 * 36 * 4);
		expect(result.finalConeUvs).toHaveLength(3 * (36 + 1) * 2);
	});
});

describe('cone intersection oracle vs heuristics', () => {
	const prepared = buildTestData();
	const staticTown = computeStaticTownPrecomputeCpu(prepared, commonOptions);
	const dynamicTown = computeDynamicTownPrecomputeForYearCpu(prepared, staticTown, 2024);

	function runOracle(azimuthSampleCount: number) {
		const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
			shape: 'complex',
			azimuthSampleCount,
			coneLengthMeters: 500_000,
			attenuationRadians: Math.PI / 2,
		});
		const oracle = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'oracle');
		return { rawCones, oracle };
	}

	it('symmetric order matches oracle for 36 azimuth samples', () => {
		const { rawCones, oracle } = runOracle(36);
		const symmetric = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'symmetric-order');
		expect(symmetric.ciseledConeRimEcef).toEqual(oracle.ciseledConeRimEcef);
	});

	it('symmetric order matches oracle for 12 azimuth samples', () => {
		const { rawCones, oracle } = runOracle(12);
		const symmetric = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'symmetric-order');
		expect(symmetric.ciseledConeRimEcef).toEqual(oracle.ciseledConeRimEcef);
	});

	it('alpha-aware order matches oracle', () => {
		const { rawCones, oracle } = runOracle(36);
		const alphaAware = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'alpha-aware-order', {
			alphaAware: { bilateralNeighborhoodFaceCount: 4 },
		});
		expect(alphaAware.ciseledConeRimEcef).toEqual(oracle.ciseledConeRimEcef);
	});

	it('block-pruned matches oracle', () => {
		const { rawCones, oracle } = runOracle(36);
		const blockPruned = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'alpha-aware-block-pruned', {
			alphaAware: { bilateralNeighborhoodFaceCount: 4, blockFaceCount: 4 },
		});
		expect(blockPruned.ciseledConeRimEcef).toEqual(oracle.ciseledConeRimEcef);
	});
});

describe('final cone restriction mode', () => {
	it('encodes and decodes all four modes', () => {
		const modes = ['raw', 'cones-only', 'country-only', 'country-and-cones'] as const;
		for (const mode of modes) {
			const encoded = encodeFinalConeRestrictionMode(mode);
			const decoded = decodeFinalConeRestrictionMode(encoded);
			expect(decoded).toBe(mode);
		}
	});
});

describe('cone intersection annual cache', () => {
	it('stores and retrieves entries', async () => {
		const { createConeIntersectionAnnualCache } = await import('$lib/pipeline/cone/imperative-cache');
		const cache = createConeIntersectionAnnualCache();
		const dummy: ConeIntersectionOraclePrecompute = {
			cityCount: 3,
			azimuthSampleCount: 36,
			coneIntersectionDistanceMeters: new Float32Array(108),
			ciseledConeRimEcef: new Float32Array(432),
			winningNeighborCityIndexes: new Uint32Array(108),
			winningFaceIndexes: new Uint32Array(108),
			testedFaceCounts: new Uint32Array(108),
		};
		cache.set(2024, dummy);
		expect(cache.has(2024)).toBe(true);
		expect(cache.get(2024)).toBe(dummy);
		expect(cache.years()).toEqual([2024]);
	});
});
