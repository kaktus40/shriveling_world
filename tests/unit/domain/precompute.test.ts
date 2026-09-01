import { describe, expect, it } from 'vitest';
import {
	computeScientificTimeline,
	ingestDataset,
	mergeScientificDatasetFiles,
	prepareDataset,
	type ScientificDatasetTimeline,
	type SourceFile,
} from '$lib/domain/dataset';
import {
	computeDynamicTownPrecompute,
	buildAnnualConeLinks,
	buildAnnualSamples,
	buildAnnualCurveEntryForPreparedDataset,
} from '$lib/domain/topology';
import { sphericalToCartesian } from '$lib/compute/shared/geo';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import { computePairDistanceAndAzimuthFromMatrices } from '$lib/domain/topology/static-town/pair-metrics';
import { computeScientificDynamicTownPrecomputeForYearCpu } from '../../helpers/scientific-dynamic-town-fixture';
import { computeStaticTownPrecomputeOracle } from '../../helpers/static-town-oracle';
import { selectOverlapCandidates } from '../../helpers/static-town-selection';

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
		expect(staticTown.overlapCandidateCounts[0]).toBe(1);
		expect(staticTown.overlapCandidates[0]).toBe(1);
	});

	it('derives the dataset-fixed cone length from the max pair distance', () => {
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

		let expectedMaxDistanceRadians = 0;
		for (let a = 0; a < quadPrepared.cities.length; a += 1) {
			for (let b = a + 1; b < quadPrepared.cities.length; b += 1) {
				const pair = computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, a, b);
				expectedMaxDistanceRadians = Math.max(expectedMaxDistanceRadians, pair.distanceRadians);
			}
		}

		const expectedConeLengthMeters = EARTH_RADIUS_METERS * Math.min(0.99, 2 * expectedMaxDistanceRadians);
		expect(staticTown.coneLengthMeters).toBeGreaterThan(0);
		expect(staticTown.coneLengthMeters).toBeCloseTo(expectedConeLengthMeters, 3);
	});

	it('caps the derived cone length at 0.99 of the earth radius', () => {
		const widePrepared = prepareDataset(
			ingestDataset({
				datasetKey: 'wide',
				cities: [
					{ code: 'A', name: 'A', latitudeDegrees: 0, longitudeDegrees: 0 },
					{ code: 'B', name: 'B', latitudeDegrees: 0, longitudeDegrees: 120 },
				],
				edges: [],
			}),
		);
		const staticTown = computeStaticTownPrecomputeOracle(widePrepared, { sectorCount: 4, neighborLimit: 1 });

		expect(staticTown.coneLengthMeters).toBeCloseTo(0.99 * EARTH_RADIUS_METERS, 1);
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

	it('lays out overlap candidates with a stride of neighborLimit, zero-padded beyond each count', async () => {
		const quadPrepared = prepareDataset(
			ingestDataset({
				datasetKey: 'stride-contract',
				cities: [
					{ code: 'A', name: 'A', latitudeDegrees: 0, longitudeDegrees: 0 },
					{ code: 'B', name: 'B', latitudeDegrees: 0, longitudeDegrees: 10 },
					{ code: 'C', name: 'C', latitudeDegrees: 10, longitudeDegrees: 0 },
					{ code: 'D', name: 'D', latitudeDegrees: 10, longitudeDegrees: 10 },
				],
				edges: [],
			}),
		);
		const neighborLimit = 3;
		const staticTown = computeStaticTownPrecomputeOracle(quadPrepared, { sectorCount: 8, neighborLimit });

		expect(staticTown.overlapCandidates).toHaveLength(quadPrepared.cities.length * neighborLimit);
		expect(staticTown.overlapCandidateCounts).toHaveLength(quadPrepared.cities.length);

		for (let originIndex = 0; originIndex < quadPrepared.cities.length; originIndex += 1) {
			const count = staticTown.overlapCandidateCounts[originIndex];
			expect(count).toBeGreaterThanOrEqual(0);
			expect(count).toBeLessThanOrEqual(neighborLimit);

			const seen = new Set<number>();
			for (let slot = 0; slot < neighborLimit; slot += 1) {
				const candidate = staticTown.overlapCandidates[originIndex * neighborLimit + slot];
				if (slot < count) {
					expect(candidate).not.toBe(originIndex);
					expect(candidate).toBeGreaterThanOrEqual(0);
					expect(candidate).toBeLessThan(quadPrepared.cities.length);
					expect(seen.has(candidate)).toBe(false);
					seen.add(candidate);
				} else {
					expect(candidate).toBe(0);
				}
			}
		}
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

		const thetaOE = computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, 0, 1).distanceRadians;
		const thetaEO = computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, 1, 0).distanceRadians;
		expect(thetaOE).toBeCloseTo(thetaEO, 6);
		const azimuthOE = computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, 0, 1).forwardAzimuthRadians;
		const azimuthEO = computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, 1, 0).forwardAzimuthRadians;
		expect(azimuthOE).not.toBeCloseTo(azimuthEO, 6);

		const originCandidateStart = 0;
		const firstNeighbor = staticTown.overlapCandidates[originCandidateStart];
		const secondNeighbor = staticTown.overlapCandidates[originCandidateStart + 1];
		expect([firstNeighbor, secondNeighbor].sort((left, right) => left - right)).toEqual([1, 2]);
	});

	it('interleaves neighbors by sector in spiral order', () => {
		const selected = selectOverlapCandidates(
			[
				{ destinationIndex: 1, azimuth: 0.1, distance: 1, sectorIndex: 0 },
				{ destinationIndex: 2, azimuth: 1.7, distance: 1, sectorIndex: 1 },
				{ destinationIndex: 3, azimuth: 3.2, distance: 1, sectorIndex: 2 },
				{ destinationIndex: 4, azimuth: 4.8, distance: 1, sectorIndex: 3 },
				{ destinationIndex: 5, azimuth: 0.2, distance: 2, sectorIndex: 0 },
				{ destinationIndex: 6, azimuth: 1.8, distance: 2, sectorIndex: 1 },
			],
			4,
			5,
		);

		expect(selected.map((candidate) => candidate.destinationIndex)).toEqual([1, 2, 3, 4, 5]);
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
		expect(dynamicTown.cityLinkRanges[0]).toBe(0);
		expect(dynamicTown.cityLinkRanges[1]).toBe(1);
		expect(dynamicTown.terrestrialLinks).toHaveLength(4);
		expect(Array.from(dynamicTown.cityLinkOffsets!)).toEqual([0, 1]);
		expect(Array.from(dynamicTown.cityLinkCounts!)).toEqual([1, 1]);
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

		expect(Array.from(dynamicTown.cityLinkCounts!)).toEqual([1, 1, 0]);
		expect(Array.from(dynamicTown.cityLinkOffsets!)).toEqual([0, 1, 2]);
		expect(Array.from(dynamicTown.cityLinkRanges)).toEqual([0, 1, 1, 1, 2, 0]);
		expect(dynamicTown.terrestrialLinks).toHaveLength(4);

		const cityAIndex = scientificPrepared.cityIndexByCode.get('1') ?? -1;
		const cityBIndex = scientificPrepared.cityIndexByCode.get('2') ?? -1;
		const cityCIndex = scientificPrepared.cityIndexByCode.get('3') ?? -1;
		expect(cityAIndex).toBe(0);
		expect(cityBIndex).toBe(1);
		expect(cityCIndex).toBe(2);

		const azimuthAB = computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, cityAIndex, cityBIndex).forwardAzimuthRadians;
		const azimuthBA = computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, cityBIndex, cityAIndex).forwardAzimuthRadians;

		const railAlpha = data2000?.modeAlphas.get(2);
		const tramAlpha = data2000?.modeAlphas.get(4);
		const airAlpha = data2000?.modeAlphas.get(3);
		expect(railAlpha).toBeDefined();
		expect(tramAlpha).toBeDefined();
		expect(airAlpha).toBeDefined();
		expect(railAlpha as number).toBeLessThan(tramAlpha as number);
		expect(dynamicTown.terrestrialLinks[0]).toBeCloseTo(azimuthAB, 6);
		expect(dynamicTown.terrestrialLinks[2]).toBeCloseTo(azimuthBA, 6);
		expect(dynamicTown.cityLinkRanges[0]).toBe(0);
		expect(dynamicTown.cityLinkRanges[1]).toBe(1);
	});

	it('builds shared annual edge samples for curves and cones', async () => {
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
		const annualSamples = buildAnnualSamples({
			preparedDataset: scientificPrepared,
			mergedDataset: merged,
			staticTown,
			timeline,
			year: 2000,
		});

		expect(annualSamples).toBeDefined();
		if (!annualSamples) return;

		expect(Array.from(annualSamples.cones.cityEdgeCounts)).toEqual([3, 0, 0]);
		expect(Array.from(annualSamples.curves.curveEdgePairs.slice(0, 2))).toEqual([0, 2]);
		expect(Array.from(annualSamples.curves.curveTransportModeCodes)).toEqual([3]);
		const expectedTheta = computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, 0, 1).distanceRadians;
		expect(annualSamples.curves.thetaRadians[0]).toBeCloseTo(expectedTheta, 6);
		expect(annualSamples.curves.speedRatio[0]).toBeCloseTo((timeline.yearlyData.get(2000)?.maxSpeed ?? 0) * expectedTheta / (2 * (timeline.yearlyData.get(2000)?.modeSpeeds.get(3) ?? 1)), 6);
	});

	it('builds annual curve cache entries from prepared edges', () => {
		const preparedWithTimeline = {
			...prepared,
			scientificTimeline: buildRoadAlphaTimeline(2024, 8 * Math.PI / 180),
		};
		const staticTown = computeStaticTownPrecomputeOracle(prepared, { sectorCount: 8, neighborLimit: 1 });
		const entry = buildAnnualCurveEntryForPreparedDataset(preparedWithTimeline, 2024, staticTown);

		expect(entry.curveControlPointsEcef).toHaveLength(32);
		// speedRatio is optional and may be undefined when no matching yearly data
		expect(entry.speedRatio).toBeUndefined();
	});

	it('packs annual cone edge samples into per-city link buffers in edge order', () => {
		const annualConeSamples = {
			cityEdgeOffsets: new Uint32Array([0, 3]),
			cityEdgeCounts: new Uint32Array([3, 2]),
			edgeDestinationCityIndexes: new Uint32Array(5).fill(0),
			edgeTransportModeCodes: new Uint32Array(5).fill(1),
			edgeAzimuthRadians: new Float32Array([0, Math.PI / 2, Math.PI, Math.PI / 4, 0.5]),
			edgeAlphaRadians: new Float32Array([10, 20, 30, 40, 50]),
		};

		const links = buildAnnualConeLinks(annualConeSamples, 0.5);

		expect(Array.from(links.cityLinkRanges)).toEqual([0, 3, 3, 2]);
		expect(Array.from(links.terrestrialLinks)).toEqual([
			0, 10, Math.fround(Math.PI / 2), 20, Math.fround(Math.PI), 30,
			Math.fround(Math.PI / 4), 40, 0.5, 50,
		]);
	});

	it('falls back to the provided alpha when edge alphas are missing', () => {
		const annualConeSamples = {
			cityEdgeOffsets: new Uint32Array([0, 2]),
			cityEdgeCounts: new Uint32Array([2, 0]),
			edgeDestinationCityIndexes: new Uint32Array(2).fill(0),
			edgeTransportModeCodes: new Uint32Array(2).fill(1),
			edgeAzimuthRadians: new Float32Array([0, 1]),
			edgeAlphaRadians: new Float32Array(0),
		};

		const links = buildAnnualConeLinks(annualConeSamples, 0.5);

		expect(links.terrestrialLinks[1]).toBe(0.5);
		expect(links.terrestrialLinks[3]).toBe(0.5);
	});

});
