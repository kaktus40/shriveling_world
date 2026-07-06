import { describe, expect, it } from 'vitest';
import {
	buildAnnualConeAlphaDictionaryEntry,
	buildAnnualConeAlphaDictionary,
} from '$lib/domain/precompute/annual-cone-alpha-dictionary';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/precompute/types';
import type { PreparedDataset } from '$lib/domain/data';

function makePreparedDataset(yearValues: number[]): PreparedDataset {
	return {
		datasetKey: 'test',
		cities: yearValues.map((_, i) => ({
			cityIndex: i,
			code: String(i),
			name: `City${i}`,
			latitudeRadians: 0,
			longitudeRadians: 0,
		})),
		edges: [],
		cityIndexByCode: new Map(),
		cityLonLatRadians: new Float32Array(yearValues.length * 2),
		yearlyRoadAlphaRadians: new Map(yearValues.map((y) => [y, new Float32Array([0.5])])),
		yearValues,
	};
}

function makeStaticTown(cityCount: number): StaticTownPrecompute {
	return {
		datasetKey: 'test',
		cityCount,
		sectorCount: 4,
		neighborLimit: 8,
		cityNed2EcefMatrices: new Float32Array(cityCount * 16),
		cityPairInvariants: new Float32Array(cityCount * cityCount * 4),
		cityPairSectorIndexes: new Uint32Array(cityCount * cityCount),
		cityPairCurveControlsEcef: new Float32Array(cityCount * 4 * 4),
		overlapCandidates: new Uint32Array(0),
		overlapCandidateCounts: new Uint32Array(0),
	};
}

describe('buildAnnualConeAlphaDictionaryEntry', () => {
	it('propagates roadAlpha, renames cityLinks → terrestrialLinks', () => {
		const cityLinks = new Float32Array([0.1, 0.2, 0.3, 0.4]);
		const dynamicTown: DynamicTownPrecompute = {
			datasetKey: 'test',
			year: 2020,
			roadAlpha: 0.5,
			citiesDict: new Float32Array([0, 1]),
			cityLinks,
			cityLinkOffsets: new Uint32Array([0]),
			cityLinkCounts: new Uint32Array([2]),
			cityLinkDestinationIndexes: new Uint32Array([1]),
			cityLinkAzimuthRadians: new Float32Array([0.1, 0.3]),
			cityLinkAlphaRadians: new Float32Array([0.2, 0.4]),
			cityFastestTerrestrialAlphaRadians: new Float32Array([0.2]),
		};

		const entry = buildAnnualConeAlphaDictionaryEntry(dynamicTown);

		expect(entry.roadAlpha).toBe(0.5);
		expect(entry.terrestrialLinks).toBe(cityLinks);
		expect(entry.terrestrialLinks[0]).toBeCloseTo(0.1, 5);
		expect(entry.terrestrialLinks[1]).toBeCloseTo(0.2, 5);
	});

	it('entrelaces cityLinkOffsets + cityLinkCounts into cityLinkRanges', () => {
		const dynamicTown: DynamicTownPrecompute = {
			datasetKey: 'test',
			year: 2020,
			roadAlpha: 0.5,
			citiesDict: new Float32Array(4),
			cityLinks: new Float32Array(8),
			cityLinkOffsets: new Uint32Array([0, 2]),
			cityLinkCounts: new Uint32Array([2, 2]),
			cityLinkDestinationIndexes: new Uint32Array([1, 0]),
			cityLinkAzimuthRadians: new Float32Array([0.1, 2.0]),
			cityLinkAlphaRadians: new Float32Array([0.2, 0.3]),
			cityFastestTerrestrialAlphaRadians: new Float32Array([0.2, 0.3]),
		};

		const entry = buildAnnualConeAlphaDictionaryEntry(dynamicTown);

		expect(entry.cityLinkRanges).toBeInstanceOf(Uint32Array);
		expect(entry.cityLinkRanges.length).toBe(4);
		expect(entry.cityLinkRanges[0]).toBe(0);
		expect(entry.cityLinkRanges[1]).toBe(2);
		expect(entry.cityLinkRanges[2]).toBe(2);
		expect(entry.cityLinkRanges[3]).toBe(2);
	});

	it('handles a city with no links (count = 0)', () => {
		const dynamicTown: DynamicTownPrecompute = {
			datasetKey: 'test',
			year: 2020,
			roadAlpha: 0.5,
			citiesDict: new Float32Array([-1, -1]),
			cityLinks: new Float32Array(0),
			cityLinkOffsets: new Uint32Array([0]),
			cityLinkCounts: new Uint32Array([0]),
			cityLinkDestinationIndexes: new Uint32Array(0),
			cityLinkAzimuthRadians: new Float32Array(0),
			cityLinkAlphaRadians: new Float32Array(0),
			cityFastestTerrestrialAlphaRadians: new Float32Array([0.5]),
		};

		const entry = buildAnnualConeAlphaDictionaryEntry(dynamicTown);

		expect(entry.cityLinkRanges.length).toBe(2);
		expect(entry.cityLinkRanges[0]).toBe(0);
		expect(entry.cityLinkRanges[1]).toBe(0);
		expect(entry.terrestrialLinks.length).toBe(0);
	});

	it('preserves the array order for multiple cities', () => {
		const dynamicTown: DynamicTownPrecompute = {
			datasetKey: 'test',
			year: 2020,
			roadAlpha: 0.3,
			citiesDict: new Float32Array([0, 0, 1, 1]),
			cityLinks: new Float32Array([1.0, 1.1, 2.0, 2.1]),
			cityLinkOffsets: new Uint32Array([0, 1]),
			cityLinkCounts: new Uint32Array([1, 1]),
			cityLinkDestinationIndexes: new Uint32Array([1, 0]),
			cityLinkAzimuthRadians: new Float32Array([1.0, 2.0]),
			cityLinkAlphaRadians: new Float32Array([1.1, 2.1]),
			cityFastestTerrestrialAlphaRadians: new Float32Array([1.1, 2.1]),
		};

		const entry = buildAnnualConeAlphaDictionaryEntry(dynamicTown);

		expect(entry.terrestrialLinks[0]).toBeCloseTo(1.0, 5);
		expect(entry.terrestrialLinks[1]).toBeCloseTo(1.1, 5);
		expect(entry.terrestrialLinks[2]).toBeCloseTo(2.0, 5);
		expect(entry.terrestrialLinks[3]).toBeCloseTo(2.1, 5);
		expect(entry.cityLinkRanges[0]).toBe(0);
		expect(entry.cityLinkRanges[1]).toBe(1);
		expect(entry.cityLinkRanges[2]).toBe(1);
		expect(entry.cityLinkRanges[3]).toBe(1);
	});
});

describe('buildAnnualConeAlphaDictionary', () => {
	it('returns a map indexed by year', () => {
		const prepared = makePreparedDataset([2020, 2021]);
		const staticTown = makeStaticTown(2);

		const dict = buildAnnualConeAlphaDictionary(prepared, staticTown);

		expect(dict.has(2020)).toBe(true);
		expect(dict.has(2021)).toBe(true);
		expect(dict.size).toBe(2);
	});

	it('each entry has the expected shape', () => {
		const prepared = makePreparedDataset([2020]);
		const staticTown = makeStaticTown(1);

		const dict = buildAnnualConeAlphaDictionary(prepared, staticTown);
		const entry2020 = dict.get(2020)!;

		expect(entry2020).toBeDefined();
		expect(typeof entry2020.roadAlpha).toBe('number');
		expect(entry2020.terrestrialLinks).toBeInstanceOf(Float32Array);
		expect(entry2020.cityLinkRanges).toBeInstanceOf(Uint32Array);
	});

	it('supports multiple years independently', () => {
		const prepared = makePreparedDataset([2000, 2010, 2020]);
		const staticTown = makeStaticTown(3);

		const dict = buildAnnualConeAlphaDictionary(prepared, staticTown);

		for (const year of [2000, 2010, 2020]) {
			const entry = dict.get(year);
			expect(entry).toBeDefined();
			expect(entry!.cityLinkRanges.length).toBe(3 * 2);
		}
	});
});
