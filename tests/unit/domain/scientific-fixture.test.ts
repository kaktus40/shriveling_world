import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	computeScientificTimeline,
	ingestDataset,
	mergeScientificDatasetFiles,
	prepareDataset,
	type SourceFile,
} from '$lib/domain/dataset';
import { computeScientificDynamicTownPrecomputeForYearCpu } from '../../helpers/scientific-dynamic-town-fixture';
import { computeStaticTownPrecomputeOracle } from '../../helpers/static-town-oracle';

const fixtureDir = join(process.cwd(), 'tests/fixtures/scientific-historical');

function loadHistoricalFixture(): SourceFile[] {
	return readdirSync(fixtureDir).map((name) => ({
		name,
		text: readFileSync(join(fixtureDir, name), 'utf8'),
	}));
}

function roundArray(values: Iterable<number>, precision = 6): number[] {
	const factor = 10 ** precision;
	return Array.from(values, (value) => Math.round(value * factor) / factor);
}

describe('scientific historical fixture', () => {
	it('snapshots numeric non-regression values for the scientific pipeline', async () => {
		const files = loadHistoricalFixture();
		const merged = mergeScientificDatasetFiles('scientific-historical-fixture', files);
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
		const dynamicTown = computeScientificDynamicTownPrecomputeForYearCpu(
			merged,
			timeline,
			prepared,
			staticTown,
			2000,
		);

		const maxSpeedPerYear = Object.fromEntries(
			timeline.years.map((year) => [year, timeline.yearlyData.get(year)?.maxSpeed ?? null]),
		);
		const roadAlpha = Object.fromEntries(
			timeline.years.map((year) => [year, timeline.yearlyData.get(year)?.roadAlpha ?? null]),
		);

				expect({
					roadCode: merged.roadCode,
					span: timeline.span,
					maxSpeedPerYear,
					roadAlpha,
					cityLinkRanges: Array.from(dynamicTown.cityLinkRanges),
					cityLinkOffsets: Array.from(dynamicTown.cityLinkOffsets ?? []),
					cityLinkCounts: Array.from(dynamicTown.cityLinkCounts ?? []),
					terrestrialLinks: roundArray(dynamicTown.terrestrialLinks),
				}).toMatchInlineSnapshot(`
			{
			  "cityLinkCounts": [
			    2,
			    1,
			    1,
			  ],
			  "cityLinkOffsets": [
			    0,
			    2,
			    3,
			  ],
			  "cityLinkRanges": [
			    0,
			    2,
			    2,
			    1,
			    3,
			    1,
			  ],
			  "maxSpeedPerYear": {
			    "2000": 500,
			    "2001": 700,
			  },
			  "roadAlpha": {
			    "2000": 1.4706289056333368,
			    "2001": 1.484976736289001,
			  },
			  "roadCode": 1,
			  "span": {
			    "begin": 2000,
			    "end": 2001,
			  },
			  "terrestrialLinks": [
			    0,
			    1.328431,
			    1.570796,
			    1.328431,
			    4.712389,
			    1.328431,
			    3.141593,
			    1.328431,
			  ],
			}
		`);
	});

	it('validates compact buffer invariants across all cities', async () => {
		const files = loadHistoricalFixture();
		const merged = mergeScientificDatasetFiles('scientific-historical-fixture', files);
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
		const dynamicTown = computeScientificDynamicTownPrecomputeForYearCpu(
			merged,
			timeline,
			prepared,
			staticTown,
			2000,
		);

		const cityLinkOffsets = dynamicTown.cityLinkOffsets ?? new Uint32Array(0);
		const cityLinkCounts = dynamicTown.cityLinkCounts ?? new Uint32Array(0);
		const { cityLinkRanges, terrestrialLinks } = dynamicTown;
		const totalDeclared = cityLinkCounts.reduce((sum, count) => sum + count, 0);

		// Each link offset points to start of a valid range
		for (let ci = 0; ci < cityLinkOffsets.length; ci++) {
			expect(cityLinkOffsets[ci]).toBeLessThanOrEqual(terrestrialLinks.length / 2);
			expect(cityLinkOffsets[ci] + cityLinkCounts[ci]).toBeLessThanOrEqual(terrestrialLinks.length / 2);
			expect(cityLinkRanges[ci * 2]).toBe(cityLinkOffsets[ci]);
			expect(cityLinkRanges[ci * 2 + 1]).toBe(cityLinkCounts[ci]);
		}

		// Total link count consistency
		expect(totalDeclared).toBe(cityLinkOffsets.reduce((max, _, i) => Math.max(max, cityLinkOffsets[i] + cityLinkCounts[i]), 0));
		expect(cityLinkOffsets.length).toBe(cityLinkCounts.length);
	});
});
