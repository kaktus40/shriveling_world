import { describe, expect, it } from 'vitest';
import { AnnualCacheManager, computeSlidingWindow } from '$lib/domain/pipeline/annual-cache-manager';
import {
	computeScientificTimeline,
	ingestDataset,
	mergeScientificDatasetFiles,
	prepareDataset,
	type SourceFile,
} from '$lib/domain/data';
import { computeStaticTownPrecomputeOracle } from '../../helpers/static-town-oracle';
import type { AnnualConeSamples } from '$lib/domain/precompute';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';
import {
	buildEdgeAlphaAtlas,
	buildModeAlphaTable,
	buildAnnualConeSamplesFromPhase,
	buildAnnualCurveSamplesForPreparedDataset,
	computeEdgeAlphaPhase,
	buildAnnualSamplesForPreparedDataset,
} from '$lib/domain/precompute';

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

function buildContext(datasetKey: string) {
	const merged = mergeScientificDatasetFiles(datasetKey, scientificDynamicFiles());
	const timeline = computeScientificTimeline(merged);
	const prepared = prepareDataset(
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
	const staticTown = computeStaticTownPrecomputeOracle(prepared, { sectorCount: 4, neighborLimit: 2 });
	const conePrepared: ConePreparedDataset = { ...prepared, scientificTimeline: timeline, scientificDataset: merged };
	return { merged, timeline, prepared, staticTown, conePrepared };
}

/** Compares two cone buffers city-by-city after sorting each city's links by azimuth. */
function expectConesEquivalent(a: AnnualConeSamples, b: AnnualConeSamples, cityCount: number): void {
	expect(Array.from(a.cityEdgeCounts)).toEqual(Array.from(b.cityEdgeCounts));
	for (let city = 0; city < cityCount; city += 1) {
		const aOffset = a.cityEdgeOffsets[city] ?? 0;
		const aCount = a.cityEdgeCounts[city] ?? 0;
		const bOffset = b.cityEdgeOffsets[city] ?? 0;
		const bCount = b.cityEdgeCounts[city] ?? 0;
		const aLinks: number[][] = [];
		const bLinks: number[][] = [];
		for (let i = 0; i < aCount; i += 1) {
			aLinks.push([a.edgeAzimuthRadians[aOffset + i] ?? 0, a.edgeAlphaRadians[aOffset + i] ?? 0, a.edgeDestinationCityIndexes[aOffset + i] ?? 0, a.edgeTransportModeCodes[aOffset + i] ?? 0]);
		}
		for (let i = 0; i < bCount; i += 1) {
			bLinks.push([b.edgeAzimuthRadians[bOffset + i] ?? 0, b.edgeAlphaRadians[bOffset + i] ?? 0, b.edgeDestinationCityIndexes[bOffset + i] ?? 0, b.edgeTransportModeCodes[bOffset + i] ?? 0]);
		}
		const sortKey = (link: number[]): number => link[0];
		aLinks.sort((x, y) => sortKey(x) - sortKey(y));
		bLinks.sort((x, y) => sortKey(x) - sortKey(y));
		for (let i = 0; i < aLinks.length; i += 1) {
			expect(Math.abs(aLinks[i][0] - bLinks[i][0])).toBeLessThanOrEqual(1e-4);
			expect(Math.abs(aLinks[i][1] - bLinks[i][1])).toBeLessThan(1e-5);
			expect(aLinks[i][2]).toBe(bLinks[i][2]);
			expect(aLinks[i][3]).toBe(bLinks[i][3]);
		}
	}
}

describe('AnnualCacheManager edge-sample cache (dataset-scoped phase)', () => {
	it('derives cones from the batched phase and curves from the curve-only path', async () => {
		const { merged, timeline, prepared, staticTown, conePrepared } = buildContext('scientific-dynamic-town');
		const manager = new AnnualCacheManager();
		const cache = manager.setupAnnualSamplesCache(conePrepared, staticTown, timeline.years[0] ?? 2000);
		expect(cache).toBeDefined();
		const year = timeline.years[0] ?? 2000;
		const samples = await cache.get(year);
		expect(samples).toBeDefined();
		if (!samples) return;

		const atlas = buildEdgeAlphaAtlas(merged, prepared, timeline);
		const modeTable = buildModeAlphaTable(timeline, atlas.modes);
		const phase = computeEdgeAlphaPhase(atlas, modeTable, timeline);
		const yearIndex = timeline.years.indexOf(year);
		const expectedCones = buildAnnualConeSamplesFromPhase(atlas, phase, yearIndex, prepared.cities.length);
		expect(Array.from(samples.cones.cityEdgeCounts)).toEqual(Array.from(expectedCones.cityEdgeCounts));
		expect(Array.from(samples.cones.edgeAzimuthRadians)).toEqual(Array.from(expectedCones.edgeAzimuthRadians));
		expect(Array.from(samples.cones.edgeAlphaRadians)).toEqual(Array.from(expectedCones.edgeAlphaRadians));
		expect(Array.from(samples.cones.edgeDestinationCityIndexes)).toEqual(Array.from(expectedCones.edgeDestinationCityIndexes));
		expect(Array.from(samples.cones.edgeTransportModeCodes)).toEqual(Array.from(expectedCones.edgeTransportModeCodes));

		const expectedCurves = buildAnnualCurveSamplesForPreparedDataset(conePrepared, staticTown, year);
		expect(Array.from(samples.curves.curveEdgePairs)).toEqual(Array.from(expectedCurves.curveEdgePairs));
		expect(Array.from(samples.curves.thetaRadians)).toEqual(Array.from(expectedCurves.thetaRadians));
		expect(Array.from(samples.curves.curveTransportModeCodes)).toEqual(Array.from(expectedCurves.curveTransportModeCodes));
	});

	it('keeps GPU fused-cones output unchanged versus the legacy full CPU path', async () => {
		const { merged, timeline, prepared, staticTown, conePrepared } = buildContext('scientific-dynamic-town');
		const manager = new AnnualCacheManager();
		const cache = manager.setupAnnualSamplesCache(conePrepared, staticTown, timeline.years[0] ?? 2000);
		const year = timeline.years[0] ?? 2000;
		const samples = await cache.get(year);
		expect(samples).toBeDefined();
		if (!samples) return;

		const legacy = buildAnnualSamplesForPreparedDataset(conePrepared, staticTown, year);
		expect(legacy).not.toBeNull();
		if (legacy) {
			expectConesEquivalent(samples.cones, legacy.cones, prepared.cities.length);
		}
	});

	it('rebuilds the phase when the dataset key changes after invalidation', async () => {
		const { merged, timeline, prepared, staticTown, conePrepared } = buildContext('scientific-dynamic-town');
		const manager = new AnnualCacheManager();
		const cache = manager.setupAnnualSamplesCache(conePrepared, staticTown, timeline.years[0] ?? 2000);
		const year = timeline.years[0] ?? 2000;
		const before = await cache.get(year);
		expect(before).toBeDefined();

		manager.invalidateAll();
		const modifiedPrepared: ConePreparedDataset = { ...conePrepared, datasetKey: conePrepared.datasetKey + '-modified' };
		const cache2 = manager.setupAnnualSamplesCache(modifiedPrepared, staticTown, year);
		const after = await cache2.get(year);
		expect(after).toBeDefined();
		expect(after?.cones.cityEdgeCounts.length).toBe(prepared.cities.length);
	});
});

describe('computeSlidingWindow', () => {
	it('returns a window centered on the requested year', () => {
		const years = [2000, 2001, 2002, 2003, 2004, 2005, 2006];
		const result = computeSlidingWindow(years, 2003, 5);
		expect(result).toEqual([2001, 2002, 2003, 2004, 2005]);
	});

	it('clamps to the start of the array when the window would overflow backwards', () => {
		const years = [2000, 2001, 2002, 2003, 2004];
		const result = computeSlidingWindow(years, 2000, 5);
		expect(result).toEqual([2000, 2001, 2002, 2003, 2004]);
	});

	it('clamps to the end of the array when the window would overflow forwards', () => {
		const years = [2000, 2001, 2002, 2003, 2004];
		const result = computeSlidingWindow(years, 2004, 5);
		expect(result).toEqual([2000, 2001, 2002, 2003, 2004]);
	});

	it('returns the full array when windowSize >= array length', () => {
		const years = [2000, 2001, 2002];
		const result = computeSlidingWindow(years, 2001, 10);
		expect(result).toEqual([2000, 2001, 2002]);
	});

	it('returns an empty array for empty input', () => {
		expect(computeSlidingWindow([], 2000, 5)).toEqual([]);
	});

	it('falls back to the start when centerYear is not found', () => {
		const years = [2000, 2001, 2002, 2003, 2004];
		const result = computeSlidingWindow(years, 1999, 3);
		expect(result).toEqual([2000, 2001, 2002]);
	});

	it('handles an even window size', () => {
		const years = [2000, 2001, 2002, 2003, 2004, 2005, 2006];
		const result = computeSlidingWindow(years, 2003, 4);
		expect(result).toEqual([2001, 2002, 2003, 2004]);
	});
});
