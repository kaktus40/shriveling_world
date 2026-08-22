import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeScientificTimeline, ingestDataset, mergeScientificDatasetFiles, prepareDataset, type SourceFile } from '$lib/domain/dataset';
import {
	AZIMUTH_CELL_COUNT,
	azimuthToBits,
	buildEdgeAlphaAtlas,
	packYears,
	unpackYearBegin,
	unpackYearEnd,
} from '$lib/domain/topology';

const fixtureDir = join(process.cwd(), 'tests/fixtures/scientific-historical');

function loadHistoricalFixture(): SourceFile[] {
	return readdirSync(fixtureDir).map((name) => ({
		name,
		text: readFileSync(join(fixtureDir, name), 'utf8'),
	}));
}

function buildFixtureContext() {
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
	return { merged, timeline, prepared };
}

describe('edge alpha atlas', () => {
	it('builds canonical origin-grouped records with dense mode indexes', () => {
		const { merged, timeline, prepared } = buildFixtureContext();
		const atlas = buildEdgeAlphaAtlas(merged, prepared, timeline);

		expect(atlas.totalEdges).toBeGreaterThan(0);
		expect(atlas.records.length).toBe(atlas.totalEdges * 3);
		expect(atlas.modeDenseIndexes.length).toBe(atlas.totalEdges);

		let previousOrigin = -1;
		let previousDest = -1;
		let previousMode = -1;
		let rangeCursor = 0;
		for (let index = 0; index < atlas.totalEdges; index += 1) {
			const origin = findOriginForIndex(atlas, index, prepared.cities.length);
			const dest = atlas.records[index * 3];
			const mode = atlas.modeDenseIndexes[index];

			if (origin !== previousOrigin) {
				previousDest = -1;
				previousMode = -1;
			}
			expect(origin).toBeGreaterThanOrEqual(previousOrigin);
			if (origin === previousOrigin) {
				expect(dest).toBeGreaterThanOrEqual(previousDest);
				if (dest === previousDest) {
					expect(mode).toBeGreaterThan(previousMode);
				}
			}
			previousOrigin = origin;
			previousDest = dest;
			previousMode = mode;

			if (index === 0 || origin !== findOriginForIndex(atlas, index - 1, prepared.cities.length)) {
				rangeCursor += 1;
			}
		}

		for (let cityIndex = 0; cityIndex < prepared.cities.length; cityIndex += 1) {
			const offset = atlas.cityRanges[cityIndex * 2];
			const count = atlas.cityRanges[cityIndex * 2 + 1];
			if (count === 0) continue;
			expect(offset + count).toBeLessThanOrEqual(atlas.totalEdges);
			for (let localIndex = 0; localIndex < count; localIndex += 1) {
				expect(findOriginForIndex(atlas, offset + localIndex, prepared.cities.length)).toBe(cityIndex);
			}
		}
	});

	it('quantizes azimuths into 0.01 degree cells and packs years', () => {
		const { merged, timeline, prepared } = buildFixtureContext();
		const atlas = buildEdgeAlphaAtlas(merged, prepared, timeline);

		for (let index = 0; index < atlas.totalEdges; index += 1) {
			const azimuthBits = atlas.records[index * 3 + 1];
			expect(azimuthBits).toBeGreaterThanOrEqual(0);
			expect(azimuthBits).toBeLessThan(AZIMUTH_CELL_COUNT);

			const yearsPacked = atlas.records[index * 3 + 2];
			expect(unpackYearBegin(yearsPacked)).toBeGreaterThanOrEqual(timeline.span.begin);
			expect(unpackYearEnd(yearsPacked)).toBeLessThanOrEqual(timeline.span.end);
			expect(unpackYearBegin(yearsPacked)).toBeLessThanOrEqual(unpackYearEnd(yearsPacked));
		}
	});

	it('matches the CPU azimuth oracle within the 0.01 degree equality rule', () => {
		const { merged, timeline, prepared } = buildFixtureContext();
		const atlas = buildEdgeAlphaAtlas(merged, prepared, timeline);

		for (let index = 0; index < atlas.totalEdges; index += 1) {
			const origin = findOriginForIndex(atlas, index, prepared.cities.length);
			const dest = atlas.records[index * 3];
			const azimuthBits = atlas.records[index * 3 + 1];
			const reference = forwardAzimuthDegreesF32(
				prepared.cities[origin].longitudeRadians,
				prepared.cities[origin].latitudeRadians,
				prepared.cities[dest].longitudeRadians,
				prepared.cities[dest].latitudeRadians,
			);
			expect(Math.abs(azimuthToBits(reference) - azimuthBits)).toBeLessThanOrEqual(1);
		}

		expect(packYears(1900, 2000)).toBe(0x07d0076c);
		expect(unpackYearBegin(0x07d0076c)).toBe(1900);
		expect(unpackYearEnd(0x07d0076c)).toBe(2000);
		expect(azimuthToBits(0)).toBe(0);
		expect(azimuthToBits(359.99)).toBe(35999);
		expect(azimuthToBits(360)).toBe(35999);
		expect(azimuthToBits(-1)).toBe(0);
	});
});

/** GPU azimuth formula simulated in f32 (Math.fround at each intermediate step). */
function forwardAzimuthDegreesF32(
	originLonRadians: number,
	originLatRadians: number,
	destinationLonRadians: number,
	destinationLatRadians: number,
): number {
	const TWO_PI = Math.fround(6.283185307179586);
	const deltaLongitude = Math.fround(destinationLonRadians - originLonRadians);
	const y = Math.fround(Math.fround(Math.sin(deltaLongitude)) * Math.fround(Math.cos(destinationLatRadians)));
	const x = Math.fround(
		Math.fround(Math.fround(Math.cos(originLatRadians)) * Math.fround(Math.sin(destinationLatRadians))) -
			Math.fround(
				Math.fround(Math.fround(Math.sin(originLatRadians)) * Math.fround(Math.cos(destinationLatRadians))) *
					Math.fround(Math.cos(deltaLongitude)),
			),
	);
	const angle = Math.atan2(y, x);
	const positiveAngle = angle >= 0 ? angle : angle + TWO_PI;
	return (positiveAngle * 180) / Math.PI;
}

function findOriginForIndex(atlas: ReturnType<typeof buildEdgeAlphaAtlas>, index: number, cityCount: number): number {
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const offset = atlas.cityRanges[cityIndex * 2];
		const count = atlas.cityRanges[cityIndex * 2 + 1];
		if (index >= offset && index < offset + count) return cityIndex;
	}
	return -1;
}