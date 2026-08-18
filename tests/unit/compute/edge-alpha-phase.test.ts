import { describe, expect, it } from 'vitest';
import edgeAlphaPhaseWebGpuSource from '$lib/compute/kernels/edge-alpha-phase/webgpu.wgsl?raw';
import edgeAlphaPhaseWebGl2Source from '$lib/compute/kernels/edge-alpha-phase/webgl2.vert?raw';
import {
	buildEdgeAlphaAtlas,
	buildModeAlphaTable,
	buildAnnualConeSamplesFromPhase,
	computeEdgeAlphaPhase,
} from '$lib/domain/precompute';
import {
	collectAnnualTransportEdgeSamples,
} from '$lib/domain/precompute/annual-transport-edge-scan';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeScientificTimeline, ingestDataset, mergeScientificDatasetFiles, prepareDataset, type SourceFile } from '$lib/domain/data';

const fixtureDir = join(process.cwd(), 'tests/fixtures/scientific-historical');
const CELL_RADIANS = (0.01 * Math.PI) / 180;

function loadHistoricalFixture(): SourceFile[] {
	return readdirSync(fixtureDir).map((name) => ({ name, text: readFileSync(join(fixtureDir, name), 'utf8') }));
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

function forwardAzimuthDegreesF64(
	originLonRadians: number,
	originLatRadians: number,
	destinationLonRadians: number,
	destinationLatRadians: number,
): number {
	const angle = Math.atan2(
		Math.sin(destinationLonRadians - originLonRadians) * Math.cos(destinationLatRadians),
		Math.cos(originLatRadians) * Math.sin(destinationLatRadians) -
			Math.sin(originLatRadians) * Math.cos(destinationLatRadians) * Math.cos(destinationLonRadians - originLonRadians),
	);
	const positive = angle >= 0 ? angle : angle + 2 * Math.PI;
	return (positive * 180) / Math.PI;
}

describe('edge alpha phase GPU kernel contracts', () => {
	it('declares the WebGPU edge alpha phase bindings', () => {
		expect(edgeAlphaPhaseWebGpuSource).toContain('@compute @workgroup_size(64, 1, 1)');
		expect(edgeAlphaPhaseWebGpuSource).toContain('var<storage, read> records');
		expect(edgeAlphaPhaseWebGpuSource).toContain('var<storage, read> mode_dense_indexes');
		expect(edgeAlphaPhaseWebGpuSource).toContain('var<storage, read> edge_pair_indexes');
		expect(edgeAlphaPhaseWebGpuSource).toContain('var<storage, read> mode_alpha_table');
		expect(edgeAlphaPhaseWebGpuSource).toContain('var<storage, read> years');
		expect(edgeAlphaPhaseWebGpuSource).toContain('var<storage, read_write> phase_values');
		expect(edgeAlphaPhaseWebGpuSource).toContain('@binding(6)');
	});

	it('declares the WebGL2 edge alpha phase texture uniforms', () => {
		expect(edgeAlphaPhaseWebGl2Source).toContain('uniform usampler2D u_records');
		expect(edgeAlphaPhaseWebGl2Source).toContain('uniform usampler2D u_edgePairIndexes');
		expect(edgeAlphaPhaseWebGl2Source).toContain('uniform sampler2D u_modeAlphaTable');
		expect(edgeAlphaPhaseWebGl2Source).toContain('out vec2 outPhase');
		expect(edgeAlphaPhaseWebGl2Source).toContain('texelFetch');
	});
});

describe('edge alpha phase parity with the existing annual reference', () => {
	it('produces azimuth + alpha per year matching the reference edges', () => {
		const { merged, timeline, prepared } = buildFixtureContext();
		const atlas = buildEdgeAlphaAtlas(merged, prepared, timeline);
		const modeAlphaTable = buildModeAlphaTable(timeline, atlas.modes);
		const phase = computeEdgeAlphaPhase(atlas, modeAlphaTable, timeline);

		for (let yearIndex = 0; yearIndex < timeline.years.length; yearIndex += 1) {
			const year = timeline.years[yearIndex] ?? 0;
			const reference = collectAnnualTransportEdgeSamples(merged, prepared, timeline, year).filter((edge) => edge.isTerrestrial);
			const cones = buildAnnualConeSamplesFromPhase(atlas, phase, yearIndex, prepared.cities.length);

			for (const edge of reference) {
				const origin = edge.originCityIndex;
				const offset = cones.cityEdgeOffsets[origin] ?? 0;
				const count = cones.cityEdgeCounts[origin] ?? 0;
				const originCity = prepared.cities[origin];
				const destCity = prepared.cities[edge.destinationCityIndex];
				const oracleAzimuth = forwardAzimuthDegreesF64(
					originCity.longitudeRadians,
					originCity.latitudeRadians,
					destCity.longitudeRadians,
					destCity.latitudeRadians,
				);
				const oracleAzimuthRadians = (oracleAzimuth * Math.PI) / 180;

				let matched = false;
				for (let linkIndex = 0; linkIndex < count; linkIndex += 1) {
					const azimuth = cones.edgeAzimuthRadians[offset + linkIndex] ?? 0;
					const alpha = cones.edgeAlphaRadians[offset + linkIndex] ?? 0;
					if (Math.abs(alpha - edge.alphaRadians) < 1e-5 && Math.abs(azimuth - oracleAzimuthRadians) <= CELL_RADIANS + 1e-6) {
						matched = true;
						break;
					}
				}
				expect(matched).toBe(true);
			}
		}
	});
});

describe('edge alpha phase CPU vs WGSL kernel simulation', () => {
	it('matches a JS simulation of the WebGPU kernel logic', () => {
		const { merged, timeline, prepared } = buildFixtureContext();
		const atlas = buildEdgeAlphaAtlas(merged, prepared, timeline);
		const modeAlphaTable = buildModeAlphaTable(timeline, atlas.modes);
		const phase = computeEdgeAlphaPhase(atlas, modeAlphaTable, timeline);

		const { records, modeDenseIndexes, totalEdges, edgePairIndexes } = atlas;
		const yearCount = timeline.years.length;
		const terrestrialModeBits = atlas.modes.terrestrialModeBits;
		const isTerrestrial = (edgeIndex: number): boolean => ((terrestrialModeBits >>> (modeDenseIndexes[edgeIndex] ?? 0)) & 1) === 1;
		const simulated = new Float32Array(yearCount * totalEdges * 2);
		for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
			const year = timeline.years[yearIndex] ?? 0;
			for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
				const yearsPacked = records[edgeIndex * 3 + 2] ?? 0;
				const yearBegin = yearsPacked & 0xffff;
				const yearEnd = (yearsPacked >>> 16) & 0xffff;
				const base = (yearIndex * totalEdges + edgeIndex) * 2;
				if (year < yearBegin || year > yearEnd || !isTerrestrial(edgeIndex)) {
					simulated[base + 1] = -1;
					continue;
				}
				const azimuthBits = records[edgeIndex * 3 + 1] ?? 0;
				const azimuthRadians = ((azimuthBits / 36000) * 360 * Math.PI) / 180;
				const denseModeIndex = modeDenseIndexes[edgeIndex] ?? 0;
				simulated[base] = azimuthRadians;
				simulated[base + 1] = modeAlphaTable.table[yearIndex * modeAlphaTable.denseModeCount + denseModeIndex] ?? Math.PI / 2;
			}
		}

		// Reconstruct per-year active alpha/azimuth multisets from both and compare.
		const cityCount = prepared.cities.length;
		for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
			const year = timeline.years[yearIndex] ?? 0;
			let refCount = 0;
			for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
				const yearsPacked = records[edgeIndex * 3 + 2] ?? 0;
				if ((yearsPacked & 0xffff) <= year && year <= ((yearsPacked >>> 16) & 0xffff) && isTerrestrial(edgeIndex)) refCount += 1;
			}
			const phaseCount = (phase.yearOffsets[yearIndex + 1] ?? 0) - (phase.yearOffsets[yearIndex] ?? 0);
			expect(phaseCount).toBe(refCount);

			const localByOrigin = new Uint32Array(cityCount);
			for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
				const yearsPacked = records[edgeIndex * 3 + 2] ?? 0;
				if ((yearsPacked & 0xffff) <= year && year <= ((yearsPacked >>> 16) & 0xffff) && isTerrestrial(edgeIndex)) {
					const base = (yearIndex * totalEdges + edgeIndex) * 2;
					const origin = Math.floor((edgePairIndexes[edgeIndex] ?? 0) / cityCount);
					const slot = (phase.cityRanges[yearIndex * cityCount * 2 + origin * 2] ?? 0) + localByOrigin[origin];
					localByOrigin[origin] += 1;
					expect(phase.edgeAzimuthRadians[slot]).toBeCloseTo(simulated[base], 5);
					expect(phase.edgeAlphaRadians[slot]).toBeCloseTo(simulated[base + 1], 5);
				}
			}
		}
	});
});