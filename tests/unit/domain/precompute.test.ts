import { describe, expect, it } from 'vitest';
import { APP_DEFAULT_PROJECTION_SETTINGS } from '$lib/application/app/projection';
import {
	computeScientificTimeline,
	ingestDataset,
	mergeScientificDatasetFiles,
	prepareDataset,
	type SourceFile,
} from '$lib/domain/data';
import {
	computeDynamicTownPrecomputeForYearCpu,
	computeFinalConesPrecomputeCpu,
	computeFinalCountriesCpu,
	computeFinalCurvesPrecomputeCpu,
	computeScientificCurvePrecomputeForYearCpu,
	computeScientificDynamicTownPrecomputeForYearCpu,
	computeStaticTownPrecomputeCpu,
	createFinalCurvesAnnualCacheCpu,
	createFinalCurvesAnnualCacheEntryCpu,
	getModelledSpeed,
} from '$lib/domain/precompute/cpu';
import { sphericalToCartesian } from '$lib/compute/shared/geo';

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

function scientificCurveFiles(): SourceFile[] {
	return [
		{ name: 'cities.csv', text: 'cityCode,latitude,longitude,radius,cityName\n1,0,0,1,A\n2,0,10,1,B' },
		{ name: 'transport_modes.csv', text: 'code,name,terrestrial\n1,Road,1\n2,Air,0\n3,Rail,1' },
		{ name: 'transport_mode_speed.csv', text: 'transportModeCode,year,speedKPH\n1,2000,50\n2,2000,800\n3,2000,100' },
		{ name: 'transport_network.csv', text: 'transportModeCode,cityCodeDes,cityCodeOri,eYearBegin,eYearEnd\n2,2,1,2000,2000\n2,1,2,2000,2000\n3,2,1,2001,2001' },
		{ name: 'population.csv', text: 'cityCode,pop2000\n1,1000\n2,2000' },
		{ name: 'countries.geojson', text: '{"type":"FeatureCollection","features":[]}' },
	];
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

	it('builds stable static invariants', () => {
		const staticTown = computeStaticTownPrecomputeCpu(prepared, {
			sectorCount: 8,
			neighborLimit: 1,
		});

		expect(staticTown.cityNed2EcefMatrices).toHaveLength(32);
		expect(staticTown.cityPairInvariants).toHaveLength(16);
		expect(staticTown.cityPairSectorIndexes).toHaveLength(4);
		expect(staticTown.cityPairCurveControlsEcef).toHaveLength(64);
		expect(staticTown.overlapCandidateCounts[0]).toBe(1);
		expect(staticTown.overlapCandidates[0]).toBe(1);
	});

	it('computes static town CPU oracle geometry', () => {
		const staticPrepared = prepareDataset(
			ingestDataset({
				datasetKey: 'static-town-oracle',
				cities: [
					{ code: 'O', name: 'Origin', latitudeDegrees: 0, longitudeDegrees: 0 },
					{ code: 'E', name: 'East', latitudeDegrees: 0, longitudeDegrees: 10 },
					{ code: 'N', name: 'North', latitudeDegrees: 10, longitudeDegrees: 0 },
				],
				edges: [],
			}),
		);
		const staticTown = computeStaticTownPrecomputeCpu(staticPrepared, {
			sectorCount: 4,
			neighborLimit: 2,
		});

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

	it('builds yearly dynamic invariants from the prepared dataset', () => {
		const staticTown = computeStaticTownPrecomputeCpu(prepared, {
			sectorCount: 8,
			neighborLimit: 1,
		});
		const dynamicTown = computeDynamicTownPrecomputeForYearCpu(prepared, staticTown, 2024);

		expect(dynamicTown.year).toBe(2024);
		expect(dynamicTown.roadAlphaRadians[0]).toBeGreaterThan(0);
		expect(dynamicTown.cityLinkCounts[0]).toBe(1);
		expect(Array.from(dynamicTown.citiesDict.slice(0, 2))).toEqual([0, 0]);
		expect(dynamicTown.cityLinks).toHaveLength(4);
		expect(dynamicTown.cityLinkDestinationIndexes[0]).toBe(1);
		expect(dynamicTown.cityFastestTerrestrialAlphaRadians).toHaveLength(2);
	});

	it('builds scientific dynamic-town buffers from active terrestrial transport edges', () => {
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
		const staticTown = computeStaticTownPrecomputeCpu(scientificPrepared, {
			sectorCount: 4,
			neighborLimit: 2,
		});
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
		for (const alpha of dynamicTown.roadAlphaRadians) {
			expect(alpha).toBeCloseTo(dynamicTown.roadAlpha, 6);
		}

		expect(Array.from(dynamicTown.cityLinkCounts)).toEqual([1, 1, 0]);
		expect(Array.from(dynamicTown.citiesDict)).toEqual([0, 0, 1, 1, -1, -1]);
		expect(dynamicTown.cityLinks).toHaveLength(4);

		const cityAIndex = scientificPrepared.cityIndexByCode.get('1') ?? -1;
		const cityBIndex = scientificPrepared.cityIndexByCode.get('2') ?? -1;
		const cityCIndex = scientificPrepared.cityIndexByCode.get('3') ?? -1;
		expect(cityAIndex).toBe(0);
		expect(cityBIndex).toBe(1);
		expect(cityCIndex).toBe(2);
		expect(dynamicTown.cityLinkDestinationIndexes[0]).toBe(cityBIndex);
		expect(dynamicTown.cityLinkDestinationIndexes[1]).toBe(cityAIndex);

		const railAlpha = data2000?.modeAlphas.get(2);
		const tramAlpha = data2000?.modeAlphas.get(4);
		const airAlpha = data2000?.modeAlphas.get(3);
		expect(railAlpha).toBeDefined();
		expect(tramAlpha).toBeDefined();
		expect(airAlpha).toBeDefined();
		expect(railAlpha as number).toBeLessThan(tramAlpha as number);
		expect(dynamicTown.cityLinkAlphaRadians[0]).toBe(railAlpha);
		expect(dynamicTown.cityLinkAlphaRadians[1]).toBe(railAlpha);
		expect(dynamicTown.cityFastestTerrestrialAlphaRadians[0]).toBe(railAlpha);
		expect(dynamicTown.cityFastestTerrestrialAlphaRadians[1]).toBe(railAlpha);
		expect(dynamicTown.cityFastestTerrestrialAlphaRadians[2]).toBeCloseTo(dynamicTown.roadAlpha, 6);

		const azimuthAB = staticTown.cityPairInvariants[(cityAIndex * scientificPrepared.cities.length + cityBIndex) * 4];
		const azimuthBA = staticTown.cityPairInvariants[(cityBIndex * scientificPrepared.cities.length + cityAIndex) * 4];
		expect(dynamicTown.cityLinks[0]).toBe(azimuthAB);
		expect(dynamicTown.cityLinks[2]).toBe(azimuthBA);
	});

	it('builds scientific curve prerequisites with historical speed ratios', () => {
		const merged = mergeScientificDatasetFiles('scientific-curves', scientificCurveFiles());
		const timeline = computeScientificTimeline(merged);
		const curvePrepared = prepareDataset(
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
		const staticTown = computeStaticTownPrecomputeCpu(curvePrepared, {
			sectorCount: 4,
			neighborLimit: 1,
		});
		const curves = computeScientificCurvePrecomputeForYearCpu(merged, timeline, curvePrepared, staticTown, 2000);
		const cityCount = curvePrepared.cities.length;
		const theta = staticTown.cityPairInvariants[(0 * cityCount + 1) * 4 + 2];
		const expectedAirSpeed = getModelledSpeed(theta, 800, false);
		const expectedRatio = ((timeline.yearlyData.get(2000)?.maxSpeed ?? 0) * theta) / (2 * expectedAirSpeed);

		expect(getModelledSpeed(theta, 100, true)).toBe(100);
		expect(expectedAirSpeed).toBeCloseTo((6_371 * theta * 800) / 2_000, 5);
		expect(curves.curveEdgePairs).toEqual(new Uint32Array([0, 1, 1, 0]));
		expect(curves.curveTransportModeCodes).toEqual(new Uint32Array([2, 2]));
		expect(curves.thetaRadians[0]).toBeCloseTo(theta, 6);
		expect(curves.modelledSpeedKph[0]).toBeCloseTo(expectedAirSpeed, 4);
		expect(curves.speedRatio[0]).toBeCloseTo(expectedRatio, 5);

		const forwardControls = staticTown.cityPairCurveControlsEcef.subarray((0 * cityCount + 1) * 16, (0 * cityCount + 1) * 16 + 16);
		const reverseControls = staticTown.cityPairCurveControlsEcef.subarray((1 * cityCount + 0) * 16, (1 * cityCount + 0) * 16 + 16);
		expect(Array.from(curves.curveControlPointsEcef.slice(0, 16))).toEqual(Array.from(forwardControls));
		expect(Array.from(curves.curveControlPointsEcef.slice(16, 32))).toEqual(Array.from(reverseControls));
	});

	it('builds final geometry for countries, curves, and cones', () => {
		const projection = { begin: 1, end: 2, percent: 50 };
		const countries = computeFinalCountriesCpu(
			[
				{
					sourceFeatureId: 1,
					sourceContourId: 1,
					vertices: new Float32Array([1, 2, 3, 4, 5, 6]),
					uvs: new Float32Array([0, 0, 1, 1]),
					indexes: new Uint32Array([0, 1, 2]),
					bottomVertexCount: 1,
					extruded: { begin: 0, end: 1 },
				},
			],
			'none',
			'equirectangular',
			50,
			APP_DEFAULT_PROJECTION_SETTINGS,
			APP_DEFAULT_PROJECTION_SETTINGS,
			25,
			'demo',
		);
		const curves = computeFinalCurvesPrecomputeCpu(
			{
				curveControlPoints: new Float32Array([1, 1, 1, 2, 2, 2]),
				curveVertexPositions: new Float32Array([1, 2, 3, 4, 5, 6]),
			},
			projection,
			2024,
			'demo',
		);
		const cones = computeFinalConesPrecomputeCpu(
			{
				tMin: new Float32Array([1, 2, 3]),
				annualCiseledRim: new Float32Array([1, 1, 1, 2, 2, 2]),
			},
			projection,
			2024,
			'country-and-cones',
			'demo',
		);

		expect(countries.countryVertexPositions).toHaveLength(6);
		expect(curves.curveVertexPositions).toHaveLength(6);
		expect(cones.finalConeGeometry).toHaveLength(6);
		expect(cones.restrictionMode).toBe('country-and-cones');
	});

	it('creates an annual curve cache entry', () => {
		const cache = createFinalCurvesAnnualCacheCpu();
		const entry = createFinalCurvesAnnualCacheEntryCpu(
			2024,
			new Float32Array([1, 2, 3]),
			new Float32Array([4, 5, 6]),
		);

		cache.set(2024, entry, 'background');

		expect(cache.get(2024)?.year).toBe(2024);
		expect(cache.get(2024)?.curveControlPoints).toHaveLength(3);
	});
});
