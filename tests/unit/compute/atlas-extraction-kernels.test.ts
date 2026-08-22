import { describe, expect, it } from 'vitest';
import atlasExtractionWebGpuSource from '$lib/compute/kernels/atlas-extraction/webgpu.wgsl?raw';
import atlasExtractionWebGl2Source from '$lib/compute/kernels/atlas-extraction/webgl2.vert?raw';
import {
	AZIMUTH_CELL_COUNT,
	azimuthToBits,
	buildEdgeAlphaAtlas,
} from '$lib/domain/topology';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeScientificTimeline, ingestDataset, mergeScientificDatasetFiles, prepareDataset, type SourceFile } from '$lib/domain/dataset';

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

describe('atlas extraction GPU kernel contracts', () => {
	it('declares the WebGPU atlas extraction bindings', () => {
		expect(atlasExtractionWebGpuSource).toContain('@compute @workgroup_size(64, 1, 1)');
		expect(atlasExtractionWebGpuSource).toContain('var<storage, read> pair_table');
		expect(atlasExtractionWebGpuSource).toContain('var<storage, read> edge_pair_indexes');
		expect(atlasExtractionWebGpuSource).toContain('var<storage, read_write> atlas_extracted');
		expect(atlasExtractionWebGpuSource).toContain('@binding(0)');
		expect(atlasExtractionWebGpuSource).toContain('@binding(1)');
		expect(atlasExtractionWebGpuSource).toContain('@binding(2)');
		expect(atlasExtractionWebGpuSource).toContain('@binding(3)');
	});

	it('declares the WebGL2 atlas extraction texture uniforms', () => {
		expect(atlasExtractionWebGl2Source).toContain('uniform sampler2D u_pairTable');
		expect(atlasExtractionWebGl2Source).toContain('uniform usampler2D u_edgePairIndexes');
		expect(atlasExtractionWebGl2Source).toContain('out vec2 outExtracted');
		expect(atlasExtractionWebGl2Source).toContain('texelFetch');
	});
});

describe('atlas extraction consistency', () => {
	it('reads the same azimuth bits from the pairwise table as the atlas builder', () => {
		const { merged, timeline, prepared } = buildFixtureContext();
		const atlas = buildEdgeAlphaAtlas(merged, prepared, timeline);
		const cityCount = prepared.cities.length;

		// Simulate the pairwise table for every city pair.
		const tableBits = new Map<number, number>();
		for (let origin = 0; origin < cityCount; origin += 1) {
			for (let destination = 0; destination < cityCount; destination += 1) {
				if (origin === destination) continue;
				const originCity = prepared.cities[origin];
				const destCity = prepared.cities[destination];
				const bits = simulateAzimuthBitsF32(
					originCity.longitudeRadians,
					originCity.latitudeRadians,
					destCity.longitudeRadians,
					destCity.latitudeRadians,
				);
				tableBits.set(origin * cityCount + destination, bits);
			}
		}

		// The extraction reads pair_table[edgePairIndexes[i]] for each edge.
		// The atlas builder azimuthBits must equal the table value at the same pair.
		for (let edgeIndex = 0; edgeIndex < atlas.totalEdges; edgeIndex += 1) {
			const pairIndex = atlas.edgePairIndexes[edgeIndex] ?? 0;
			const tableValue = tableBits.get(pairIndex);
			expect(tableValue).toBeDefined();
			const builderBits = atlas.records[edgeIndex * 3 + 1] ?? 0;
			expect(Math.abs(builderBits - (tableValue ?? 0))).toBeLessThanOrEqual(1);
		}
	});

	it('derives azimuth radians from 0.01 degree cells within the expected range', () => {
		const { merged, timeline, prepared } = buildFixtureContext();
		const atlas = buildEdgeAlphaAtlas(merged, prepared, timeline);
		for (let edgeIndex = 0; edgeIndex < atlas.totalEdges; edgeIndex += 1) {
			const bits = atlas.records[edgeIndex * 3 + 1] ?? 0;
			expect(bits).toBeGreaterThanOrEqual(0);
			expect(bits).toBeLessThan(AZIMUTH_CELL_COUNT);
			const radians = (bits * 0.01 * Math.PI) / 180;
			const recomposedBits = azimuthToBits((radians * 180) / Math.PI);
			expect(Math.abs(recomposedBits - bits)).toBeLessThanOrEqual(1);
		}
	});
});

function simulateAzimuthBitsF32(
	originLonRadians: number,
	originLatRadians: number,
	destinationLonRadians: number,
	destinationLatRadians: number,
): number {
	const TWO_PI = Math.fround(6.283185307179586);
	const RAD_TO_DEG = Math.fround(57.29577951308232);
	const originLon = Math.fround(originLonRadians);
	const originLat = Math.fround(originLatRadians);
	const destinationLon = Math.fround(destinationLonRadians);
	const destinationLat = Math.fround(destinationLatRadians);
	const deltaLongitude = Math.fround(destinationLon - originLon);
	const y = Math.fround(Math.fround(Math.sin(deltaLongitude)) * Math.fround(Math.cos(destinationLat)));
	const x = Math.fround(
		Math.fround(Math.fround(Math.cos(originLat)) * Math.fround(Math.sin(destinationLat))) -
			Math.fround(Math.fround(Math.fround(Math.sin(originLat)) * Math.fround(Math.cos(destinationLat))) * Math.fround(Math.cos(deltaLongitude))),
	);
	const raw = Math.atan2(y, x);
	const positive = raw >= 0 ? raw : raw + TWO_PI;
	return Math.round(positive * RAD_TO_DEG * 100);
}