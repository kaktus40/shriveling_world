import { describe, expect, it } from 'vitest';
import neighborExtractionWebGpuSource from '$lib/compute/kernels/neighbor-extraction/webgpu.wgsl?raw';
import neighborExtractionWebGl2Source from '$lib/compute/kernels/neighbor-extraction/webgl2.vert?raw';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeScientificTimeline, ingestDataset, mergeScientificDatasetFiles, prepareDataset, type SourceFile } from '$lib/domain/dataset';
import { AZIMUTH_CELL_COUNT } from '$lib/domain/topology';
import { selectOverlapCandidateIndexes } from '../../helpers/static-town-selection';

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

describe('neighbor extraction GPU kernel contracts', () => {
	it('declares the WebGPU neighbor extraction bindings', () => {
		expect(neighborExtractionWebGpuSource).toContain('var<storage, read> pair_table');
		expect(neighborExtractionWebGpuSource).toContain('var<storage, read_write> sector_overlap_candidates');
		expect(neighborExtractionWebGpuSource).toContain('var<storage, read_write> sector_overlap_candidate_counts');
		expect(neighborExtractionWebGpuSource).toContain('var<storage, read_write> max_distance_bits');
		expect(neighborExtractionWebGpuSource).toContain('@compute @workgroup_size(64, 1, 1)');
		expect(neighborExtractionWebGpuSource).not.toContain('readLatitudeLongitude');
		expect(neighborExtractionWebGpuSource).not.toContain('city_matrices');
	});

	it('declares the WebGL2 neighbor extraction texture uniforms', () => {
		expect(neighborExtractionWebGl2Source).toContain('uniform sampler2D u_pairTable');
		expect(neighborExtractionWebGl2Source).toContain('texelFetch(u_pairTable');
		expect(neighborExtractionWebGl2Source).not.toContain('readLatitudeLongitude');
	});
});

describe('neighbor extraction sector consistency', () => {
	it('maps azimuth bits to the same sectors as the raw azimuth formula', () => {
		const { prepared } = buildFixtureContext();
		const cityCount = prepared.cities.length;
		const sectorCount = 4;
		const TWO_PI = Math.PI * 2;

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
				const bitsSector = Math.min(sectorCount - 1, Math.floor((bits * sectorCount) / AZIMUTH_CELL_COUNT));
				const rawAzimuth = forwardAzimuthRadians(
					originCity.longitudeRadians,
					originCity.latitudeRadians,
					destCity.longitudeRadians,
					destCity.latitudeRadians,
				);
				const rawSector = Math.min(sectorCount - 1, Math.floor((rawAzimuth * sectorCount) / TWO_PI));
				expect(bitsSector).toBe(rawSector);
			}
		}
	});

	it('selects the same round-robin overlap candidates from table sectors as from azimuth sectors', () => {
		const { prepared } = buildFixtureContext();
		const cityCount = prepared.cities.length;
		const sectorCount = 4;
		const neighborLimit = 2;

		const tableSelected = new Map<number, number[]>();
		const azimuthSelected = new Map<number, number[]>();

		for (let origin = 0; origin < cityCount; origin += 1) {
			const tableCandidates: { dest: number; azimuth: number; distance: number; sector: number }[] = [];
			const azimuthCandidates: { dest: number; azimuth: number; distance: number; sector: number }[] = [];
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
				const rawAzimuth = forwardAzimuthRadians(
					originCity.longitudeRadians,
					originCity.latitudeRadians,
					destCity.longitudeRadians,
					destCity.latitudeRadians,
				);
				const distance = pairDistanceF32(
					originCity.longitudeRadians,
					originCity.latitudeRadians,
					destCity.longitudeRadians,
					destCity.latitudeRadians,
				);
				tableCandidates.push({
					dest: destination,
					azimuth: (bits * 0.01 * Math.PI) / 180,
					distance,
					sector: Math.min(sectorCount - 1, Math.floor((bits * sectorCount) / AZIMUTH_CELL_COUNT)),
				});
				azimuthCandidates.push({
					dest: destination,
					azimuth: rawAzimuth,
					distance,
					sector: Math.min(sectorCount - 1, Math.floor((rawAzimuth * sectorCount) / (Math.PI * 2))),
				});
			}
			tableSelected.set(origin, selectFromSectors(tableCandidates, sectorCount, neighborLimit));
			azimuthSelected.set(origin, selectFromSectors(azimuthCandidates, sectorCount, neighborLimit));
		}

		expect(tableSelected).toEqual(azimuthSelected);
	});
});

function selectFromSectors(
	candidates: { dest: number; azimuth: number; distance: number; sector: number }[],
	sectorCount: number,
	neighborLimit: number,
): number[] {
	const destinationIndexes = candidates.map((c) => c.dest);
	const azimuths = candidates.map((c) => c.azimuth);
	const distances = candidates.map((c) => c.distance);
	const sectorIndexes = candidates.map((c) => c.sector);
	return selectOverlapCandidateIndexes({ destinationIndexes, azimuths, distances, sectorIndexes }, sectorCount, neighborLimit).map((i) => destinationIndexes[i] ?? -1);
}

/** GPU azimuth formula in f32 → quantized bits. */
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

/** GPU distance formula in f32. */
function pairDistanceF32(
	originLonRadians: number,
	originLatRadians: number,
	destinationLonRadians: number,
	destinationLatRadians: number,
): number {
	const originLon = Math.fround(originLonRadians);
	const originLat = Math.fround(originLatRadians);
	const destinationLon = Math.fround(destinationLonRadians);
	const destinationLat = Math.fround(destinationLatRadians);
	const deltaLongitude = Math.fround(destinationLon - originLon);
	const centralAngle = Math.fround(
		Math.fround(Math.fround(Math.sin(originLat)) * Math.fround(Math.sin(destinationLat))) +
			Math.fround(Math.fround(Math.fround(Math.cos(originLat)) * Math.fround(Math.cos(destinationLat))) * Math.fround(Math.cos(deltaLongitude))),
	);
	return Math.acos(Math.min(1, Math.max(-1, centralAngle)));
}

/** Reference f64 forward azimuth in radians (family (a)). */
function forwardAzimuthRadians(
	originLonRadians: number,
	originLatRadians: number,
	destinationLonRadians: number,
	destinationLatRadians: number,
): number {
	const deltaLongitude = destinationLonRadians - originLonRadians;
	const y = Math.sin(deltaLongitude) * Math.cos(destinationLatRadians);
	const x =
		Math.cos(originLatRadians) * Math.sin(destinationLatRadians) -
		Math.sin(originLatRadians) * Math.cos(destinationLatRadians) * Math.cos(deltaLongitude);
	const angle = Math.atan2(y, x);
	return angle >= 0 ? angle : angle + Math.PI * 2;
}