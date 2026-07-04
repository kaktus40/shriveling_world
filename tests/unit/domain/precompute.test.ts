import { describe, expect, it } from 'vitest';
import { APP_DEFAULT_PROJECTION_SETTINGS } from '$lib/application/app/projection';
import { ingestDataset, prepareDataset } from '$lib/domain/data';
import {
	computeDynamicTownPrecomputeForYearCpu,
	computeFinalConesPrecomputeCpu,
	computeFinalCountriesCpu,
	computeFinalCurvesPrecomputeCpu,
	computeStaticTownPrecomputeCpu,
	createFinalCurvesAnnualCacheCpu,
	createFinalCurvesAnnualCacheEntryCpu,
} from '$lib/domain/precompute/cpu';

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
		expect(staticTown.overlapCandidateCounts[0]).toBe(1);
		expect(staticTown.overlapCandidates[0]).toBe(1);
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
