import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	computeScientificTimeline,
	ingestDataset,
	mergeScientificDatasetFiles,
	prepareDataset,
	type SourceFile,
} from '$lib/domain/data';
import {
	computeScientificDynamicTownPrecomputeForYearCpu,
	computeStaticTownPrecomputeCpu,
} from '$lib/domain/precompute/cpu';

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
	it('snapshots numeric non-regression values for the scientific pipeline', () => {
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
		const staticTown = computeStaticTownPrecomputeCpu(prepared, { sectorCount: 4, neighborLimit: 2 });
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
			citiesDict: Array.from(dynamicTown.citiesDict),
			cityLinks: roundArray(dynamicTown.cityLinks),
		}).toMatchInlineSnapshot(`
			{
			  "citiesDict": [
			    0,
			    1,
			    2,
			    2,
			    3,
			    3,
			  ],
			  "cityLinks": [
			    0,
			    1.328431,
			    1.570796,
			    1.328431,
			    4.712389,
			    1.328431,
			    3.141593,
			    1.328431,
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
			}
		`);
	});
});
