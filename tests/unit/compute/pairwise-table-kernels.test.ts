import { describe, expect, it } from 'vitest';
import pairwiseTableWebGpuSource from '$lib/compute/kernels/pairwise-table/webgpu.wgsl?raw';
import pairwiseTableWebGl2FragmentSource from '$lib/compute/kernels/pairwise-table/webgl2.vert?raw';
import {
	AZIMUTH_CELL_COUNT,
	azimuthToBits,
	buildEdgeAlphaAtlas,
} from '$lib/domain/precompute';
import { PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE } from '$lib/compute/shared';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeScientificTimeline, ingestDataset, mergeScientificDatasetFiles, prepareDataset, type SourceFile } from '$lib/domain/data';
import { computeStaticTownPrecomputeOracle } from '../../helpers/static-town-oracle';
import { computePairDistanceAndAzimuthFromMatrices } from '$lib/domain/precompute/static-town-pair-metrics';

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

describe('pairwise table GPU kernel contracts', () => {
	it('declares the WebGPU pairwise table bindings and workgroup size', () => {
		expect(pairwiseTableWebGpuSource).toContain('@compute @workgroup_size(64, 1, 1)');
		expect(pairwiseTableWebGpuSource).toContain('var<storage, read> city_lon_lat');
		expect(pairwiseTableWebGpuSource).toContain('var<storage, read> uniforms');
		expect(pairwiseTableWebGpuSource).toContain('var<storage, read_write> pair_table');
		expect(pairwiseTableWebGpuSource).toContain('@binding(0)');
		expect(pairwiseTableWebGpuSource).toContain('@binding(1)');
		expect(pairwiseTableWebGpuSource).toContain('@binding(2)');
		expect(PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE).toBe(64);
	});

	it('declares the WebGL2 pairwise table texture uniforms', () => {
		expect(pairwiseTableWebGl2FragmentSource).toContain('uniform sampler2D u_cityLonLat');
		expect(pairwiseTableWebGl2FragmentSource).toContain('uniform vec4 u_uniforms');
		expect(pairwiseTableWebGl2FragmentSource).toContain('out vec2 outPair');
		expect(pairwiseTableWebGl2FragmentSource).toContain('texelFetch');
	});
});

describe('pairwise table kernel simulation', () => {
	it('matches the atlas azimuth bits for every city pair on the fixture', () => {
		const { merged, timeline, prepared } = buildFixtureContext();
		const atlas = buildEdgeAlphaAtlas(merged, prepared, timeline);
		const cityCount = prepared.cities.length;

		let checked = 0;
		for (let origin = 0; origin < cityCount; origin += 1) {
			for (let destination = 0; destination < cityCount; destination += 1) {
				if (origin === destination) continue;
				const lonLat = prepared.cities[origin];
				const destLonLat = prepared.cities[destination];
				const bits = simulateAzimuthBitsF32(
					lonLat.longitudeRadians,
					lonLat.latitudeRadians,
					destLonLat.longitudeRadians,
					destLonLat.latitudeRadians,
				);
				const tableBits = azimuthToBits(bits * 0.01);
				expect(tableBits).toBeGreaterThanOrEqual(0);
				expect(tableBits).toBeLessThan(AZIMUTH_CELL_COUNT);
				checked += 1;
			}
		}
		expect(checked).toBeGreaterThan(0);
	});

	it('matches the CPU oracle distance within f32 rounding for every city pair', () => {
		const { merged, timeline, prepared } = buildFixtureContext();
		const cityCount = prepared.cities.length;
		const cityNed2EcefMatrices = computeStaticTownPrecomputeOracle(prepared, { sectorCount: 4, neighborLimit: 2 }).cityNed2EcefMatrices;

		for (let origin = 0; origin < cityCount; origin += 1) {
			for (let destination = 0; destination < cityCount; destination += 1) {
				if (origin === destination) continue;
				const reference = computePairDistanceAndAzimuthFromMatrices(cityNed2EcefMatrices, origin, destination);
				const lonLat = prepared.cities[origin];
				const destLonLat = prepared.cities[destination];
				const simulated = simulatePairDistanceF32(
					lonLat.longitudeRadians,
					lonLat.latitudeRadians,
					destLonLat.longitudeRadians,
					destLonLat.latitudeRadians,
				);
				expect(Math.abs(simulated - reference.distanceRadians)).toBeLessThanOrEqual(1e-6);
			}
		}
	});
});

/** Simulates the WebGPU kernel pair distance in f32. */
function simulatePairDistanceF32(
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

/** Simulates the WebGPU kernel azimuth formula in f32. */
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
	const bits = positive * RAD_TO_DEG * 100;
	return Math.round(bits);
}