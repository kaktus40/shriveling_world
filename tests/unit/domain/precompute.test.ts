import { describe, expect, it } from 'vitest';
import {
	computeScientificTimeline,
	ingestDataset,
	mergeScientificDatasetFiles,
	prepareDataset,
	type ScientificDatasetTimeline,
	type SourceFile,
} from '$lib/domain/data';
import {
	computeDynamicTownPrecompute,
	computeDynamicTownLinkLookupTables,
	UNUSED_INDEX,
} from '$lib/domain/precompute';
import { sphericalToCartesian } from '$lib/compute/shared/geo';
import { computeScientificDynamicTownPrecomputeForYearCpu } from '../../helpers/scientific-dynamic-town-fixture';
import { computeStaticTownPrecomputeOracle } from '../../helpers/static-town-oracle';
import { selectOverlapCandidates } from '$lib/domain/precompute/static-town-selection';

const FLOAT_TOLERANCE = 1e-4;

function dot(buffer: Float32Array, offsetA: number, offsetB: number): number {
	return buffer[offsetA] * buffer[offsetB] + buffer[offsetA + 1] * buffer[offsetB + 1] + buffer[offsetA + 2] * buffer[offsetB + 2];
}

function vectorLength(buffer: Float32Array, offset: number): number {
	return Math.hypot(buffer[offset], buffer[offset + 1], buffer[offset + 2]);
}

function expectWithin(actual: number, expected: number, tolerance: number): void {
	expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function scientificDynamicFiles(): SourceFile[] {
	return [
		{ name: 'cities.csv', text: 'cityCode,latitude,longitude,radius,cityName\n1,0,0,1,A\n2,0,10,1,B\n3,10,0,1,C' },
		{ name: 'transport_modes.csv', text: 'code,name,terrestrial\n1,Road,1\n2,Rail,1\n3,Air,0\n4,Tram,1' },
		{ name: 'transport_mode_speed.csv', text: 'transportModeCode,year,speedKPH\n1,2000,50\n2,1998,100\n2,2002,150\n3,2000,80\n4,2000,100' },
		{ name: 'transport_network.csv', text: 'transportModeCode,cityCodeDes,cityCodeOri,eYearBegin,eYearEnd\n1,2,1,2000,2000\n2,2,1,1998,2002\n4,2,1,2000,2000\n3,3,1,2000,2000\n2,3,1,2001,2002' },
		{ name: 'population.csv', text: 'cityCode,pop2000\n1,1000\n2,2000\n3,3000' },
		{ name: 'countries.geojson', text: '{"type":"FeatureCollection","features":[]}' },
	];
}

function buildRoadAlphaTimeline(year: number, roadAlpha: number): ScientificDatasetTimeline {
	return {
		span: { begin: year, end: year },
		years: [year],
		yearlyData: new Map([
			[
				year,
				{
					year,
					maxSpeed: 1,
					modeSpeeds: new Map(),
					modeAlphas: new Map(),
					terrestrialMinAlpha: roadAlpha,
					roadAlpha,
				},
			],
		]),
		diagnostics: [],
	};
}

describe('domain precompute', () => {
	const prepared = prepareDataset(
		ingestDataset({
			datasetKey: 'demo',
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
			],
			edges: [
				{
					originCode: 'AMS',
					destinationCode: 'BRU',
				},
				{
					originCode: 'BRU',
					destinationCode: 'AMS',
				},
			],
		}),
	);

	it('builds stable static invariants', async () => {
		const staticTown = computeStaticTownPrecomputeOracle(prepared, { sectorCount: 8, neighborLimit: 1 });

		expect(staticTown.cityNed2EcefMatrices).toHaveLength(32);
		expect(staticTown.cityPairInvariants).toHaveLength(16);
		expect(staticTown.cityPairSectorIndexes).toHaveLength(4);
		expect(staticTown.cityPairCurveControlsEcef).toHaveLength(64);
		expect(staticTown.overlapCandidateCounts[0]).toBe(1);
		expect(staticTown.overlapCandidates[0]).toBe(1);
	});

	it('guarantees min(neighborLimit, cityCount - 1) neighbors when enough candidates exist', async () => {
		const quadPrepared = prepareDataset(
			ingestDataset({
				datasetKey: 'quad',
				cities: [
					{ code: 'A', name: 'A', latitudeDegrees: 0, longitudeDegrees: 0 },
					{ code: 'B', name: 'B', latitudeDegrees: 0, longitudeDegrees: 10 },
					{ code: 'C', name: 'C', latitudeDegrees: 10, longitudeDegrees: 0 },
					{ code: 'D', name: 'D', latitudeDegrees: 10, longitudeDegrees: 10 },
				],
				edges: [],
			}),
		);
		const staticTown = computeStaticTownPrecomputeOracle(quadPrepared, { sectorCount: 8, neighborLimit: 100 });

		expect(staticTown.overlapCandidateCounts.every((count) => count === 3)).toBe(true);
		expect(staticTown.overlapCandidates.slice(0, 3)).toHaveLength(3);
	});

	it('selects all remaining slots when enough candidates exist', () => {
		const selected = selectOverlapCandidates(
			[
				{ destinationIndex: 1, azimuth: 0.1, distance: 10, sectorIndex: 0 },
				{ destinationIndex: 2, azimuth: 0.2, distance: 8, sectorIndex: 1 },
				{ destinationIndex: 3, azimuth: 0.3, distance: 6, sectorIndex: 2 },
				{ destinationIndex: 4, azimuth: 0.4, distance: 4, sectorIndex: 3 },
			],
			4,
			3,
		);

		expect(selected).toHaveLength(3);
		expect(selected.map((candidate) => candidate.destinationIndex)).toEqual([1, 2, 3]);
	});

	it('computes static town reference geometry', async () => {
		const staticPrepared = prepareDataset(
			ingestDataset({
				datasetKey: 'static-town-reference',
				cities: [
					{ code: 'O', name: 'Origin', latitudeDegrees: 0, longitudeDegrees: 0 },
					{ code: 'E', name: 'East', latitudeDegrees: 0, longitudeDegrees: 10 },
					{ code: 'N', name: 'North', latitudeDegrees: 10, longitudeDegrees: 0 },
				],
				edges: [],
			}),
		);
		const staticTown = computeStaticTownPrecomputeOracle(staticPrepared, { sectorCount: 4, neighborLimit: 2 });

		const matrices = staticTown.cityNed2EcefMatrices;
		for (let cityIndex = 0; cityIndex < staticPrepared.cities.length; cityIndex += 1) {
			const offset = cityIndex * 16;
			expect(vectorLength(matrices, offset + 0)).toBeCloseTo(1, 5);
			expect(vectorLength(matrices, offset + 4)).toBeCloseTo(1, 5);
			expect(vectorLength(matrices, offset + 8)).toBeCloseTo(1, 5);
			expect(dot(matrices, offset + 0, offset + 4)).toBeCloseTo(0, 5);
			expect(dot(matrices, offset + 0, offset + 8)).toBeCloseTo(0, 5);
			expect(dot(matrices, offset + 4, offset + 8)).toBeCloseTo(0, 5);
		}

		const origin = staticPrepared.cities[0];
		const expectedOriginEcef = sphericalToCartesian(origin.longitudeRadians, origin.latitudeRadians, 6_371_000);
		expectWithin(matrices[12], expectedOriginEcef[0], 1);
		expectWithin(matrices[13], expectedOriginEcef[1], 1);
		expectWithin(matrices[14], expectedOriginEcef[2], 1);

		const cityCount = staticPrepared.cities.length;
		const thetaOE = staticTown.cityPairInvariants[(0 * cityCount + 1) * 4 + 2];
		const thetaEO = staticTown.cityPairInvariants[(1 * cityCount + 0) * 4 + 2];
		expect(thetaOE).toBeCloseTo(thetaEO, 6);
		const azimuthOE = staticTown.cityPairInvariants[(0 * cityCount + 1) * 4];
		const azimuthEO = staticTown.cityPairInvariants[(1 * cityCount + 0) * 4];
		expect(azimuthOE).not.toBeCloseTo(azimuthEO, 6);

		const curveOffset = (0 * cityCount + 1) * 16;
		for (const pointOffset of [0, 4, 8, 12]) {
			expectWithin(vectorLength(staticTown.cityPairCurveControlsEcef, curveOffset + pointOffset), 6_371_000, 1);
		}
		expectWithin(staticTown.cityPairCurveControlsEcef[curveOffset], matrices[12], 1);
		expectWithin(staticTown.cityPairCurveControlsEcef[curveOffset + 12], matrices[28], 1);

		const originCandidateStart = 0;
		const firstNeighbor = staticTown.overlapCandidates[originCandidateStart];
		const secondNeighbor = staticTown.overlapCandidates[originCandidateStart + 1];
		const firstAzimuth = staticTown.cityPairInvariants[(firstNeighbor) * 4];
		const secondAzimuth = staticTown.cityPairInvariants[(secondNeighbor) * 4];
		expect(firstAzimuth).toBeLessThanOrEqual(secondAzimuth + FLOAT_TOLERANCE);
	});

	it('builds yearly dynamic invariants from the prepared dataset', async () => {
		const staticTown = computeStaticTownPrecomputeOracle(prepared, { sectorCount: 8, neighborLimit: 1 });
		const dynamicTownByYear = computeDynamicTownPrecompute(
			prepared,
			staticTown,
			buildRoadAlphaTimeline(2024, 8 * Math.PI / 180),
		);
		const dynamicTown = dynamicTownByYear.get(2024);

		expect(dynamicTown).toBeDefined();
		if (!dynamicTown) return;

		expect(dynamicTown.year).toBe(2024);
		expect(dynamicTown.roadAlpha).toBeGreaterThan(0);
		expect(dynamicTown.cityLinkCounts[0]).toBe(1);
		expect(dynamicTown.cityLinks).toHaveLength(4);
		expect(Array.from(dynamicTown.cityLinkOffsets)).toEqual([0, 1]);
		expect(Array.from(dynamicTown.cityLinkCounts)).toEqual([1, 1]);
	});

	it('builds scientific dynamic-town buffers from active terrestrial transport edges', async () => {
		const merged = mergeScientificDatasetFiles('scientific-dynamic-town', scientificDynamicFiles());
		const timeline = computeScientificTimeline(merged);
		const scientificPrepared = prepareDataset(
			ingestDataset({
				datasetKey: merged.datasetKey,
				cities: merged.cities.map((city) => ({
					code: String(city.cityCode),
					name: city.cityName,
					latitudeDegrees: city.latitude,
					longitudeDegrees: city.longitude,
				})),
				edges: [],
			}),
		);
		const staticTown = computeStaticTownPrecomputeOracle(scientificPrepared, { sectorCount: 4, neighborLimit: 2 });
		const dynamicTown = computeScientificDynamicTownPrecomputeForYearCpu(
			merged,
			timeline,
			scientificPrepared,
			staticTown,
			2000,
		);
		const data2000 = timeline.yearlyData.get(2000);

		expect(data2000).toBeDefined();
		expect(dynamicTown.roadAlpha).toBe(data2000?.roadAlpha);

		expect(Array.from(dynamicTown.cityLinkCounts)).toEqual([1, 1, 0]);
		expect(Array.from(dynamicTown.cityLinkOffsets)).toEqual([0, 1, 2]);
		expect(dynamicTown.cityLinks).toHaveLength(4);

		const cityAIndex = scientificPrepared.cityIndexByCode.get('1') ?? -1;
		const cityBIndex = scientificPrepared.cityIndexByCode.get('2') ?? -1;
		const cityCIndex = scientificPrepared.cityIndexByCode.get('3') ?? -1;
		expect(cityAIndex).toBe(0);
		expect(cityBIndex).toBe(1);
		expect(cityCIndex).toBe(2);

		const azimuthAB = staticTown.cityPairInvariants[(cityAIndex * scientificPrepared.cities.length + cityBIndex) * 4];
		const azimuthBA = staticTown.cityPairInvariants[(cityBIndex * scientificPrepared.cities.length + cityAIndex) * 4];

		const railAlpha = data2000?.modeAlphas.get(2);
		const tramAlpha = data2000?.modeAlphas.get(4);
		const airAlpha = data2000?.modeAlphas.get(3);
		expect(railAlpha).toBeDefined();
		expect(tramAlpha).toBeDefined();
		expect(airAlpha).toBeDefined();
		expect(railAlpha as number).toBeLessThan(tramAlpha as number);
		expect(dynamicTown.cityLinkAzimuthRadians[0]).toBeCloseTo(azimuthAB, 6);
		expect(dynamicTown.cityLinkAzimuthRadians[1]).toBeCloseTo(azimuthBA, 6);
		expect(dynamicTown.cityLinks[0]).toBe(azimuthAB);
		expect(dynamicTown.cityLinks[2]).toBe(azimuthBA);
	});

	it('builds prev/next lookup tables with wrap-around and fallback', () => {
		const lookupSource = {
			cityLinkOffsets: new Uint32Array([0, 3, 4]),
			cityLinkCounts: new Uint32Array([3, 0, 1]),
			cityLinkAzimuthRadians: new Float32Array([0, Math.PI / 2, Math.PI, Math.PI / 4]),
		};

		const lookups = computeDynamicTownLinkLookupTables(lookupSource, 4);

		expect(Array.from(lookups.cityPrevLinkIndexBySample)).toEqual([
			0, 1, 2, 2,
			UNUSED_INDEX, UNUSED_INDEX, UNUSED_INDEX, UNUSED_INDEX,
			4, 4, 4, 4,
		]);
		expect(Array.from(lookups.cityNextLinkIndexBySample)).toEqual([
			0, 1, 2, 0,
			UNUSED_INDEX, UNUSED_INDEX, UNUSED_INDEX, UNUSED_INDEX,
			4, 4, 4, 4,
		]);
	});

});
