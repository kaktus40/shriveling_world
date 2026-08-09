#!/usr/bin/env -S deno run --allow-all
/**
 * Deno-based phase-2 synthetic cone performance benchmark (WebGPU only).
 *
 * Uses raw WebGPU API (no Babylon.js) via WebGpuRawConeEngine.
 * Run: deno run --allow-all tests/e2e/benchmarks/phase2-synthetic-cone-deno-bench.ts
 * (The --unstable-webgpu flag is configured in deno.json)
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

import {
	buildAnnualEdgeSamples,
	computeDynamicTownPrecompute,
} from '$lib/domain/precompute';
import {
	mergeScientificDatasetFiles,
	computeScientificTimeline,
	ingestDataset,
	prepareDataset,
} from '$lib/domain/data';
import { packCityMatricesColumns } from '$lib/compute/shared/final-cone-geometry';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import { APP_GLOBE_RADIUS } from '$lib/application/app/geometry';
import { APP_DEFAULT_PROJECTION_SETTINGS } from '$lib/application/app/projection';
import { encodeFinalConeRestrictionMode } from '$lib/compute/shared/final-cone-restriction';
import {
	RawGpuDevice,
	WebGpuRawConeEngine,
	type WebGpuRawConeEngineShaders,
} from '$lib/compute/backends/webgpu-raw-cone';
import {
	flattenDurations,
	groupComparisons,
	groupDurations,
	groupProfileDurationDeltas,
	renderHtmlReport,
	renderMarkdownReport,
	type BenchmarkReport,
	type RunSample,
} from '../../helpers/phase2-synthetic-cone';

// ── Constants ──────────────────────────────────────────────────────────────
const BASE = resolve(process.cwd());
const SYNTHETIC_DATASET_DIR = resolve(BASE, 'benchmark', 'synthetic-dataset');
const REPORT_DIR = resolve(BASE, 'benchmark', 'reports');

const MIN_EDGES_PER_CITY = 20;
const MAX_EDGES_PER_CITY = 50;
const AIR_EDGE_RATIO = 0.4;
const DATASET_SEED = 42;
const SYNTHETIC_CITY_COUNT_PER_COUNTRY = 1250;

const BENCHMARK_AZIMUTH_SAMPLE_COUNT = 360;
const BENCHMARK_SECTOR_COUNT = 36;
const BENCHMARK_NEIGHBOR_LIMIT = 100;
const BENCHMARK_ATTENUATION_RADIANS = Math.PI / 12;

// ── Shader loading ────────────────────────────────────────────────────────
function loadShaders(): WebGpuRawConeEngineShaders {
	const read = (rel: string): string => readFileSync(resolve(BASE, rel), 'utf-8');
	return {
		rawCones: read('src/lib/compute/kernels/raw-cones/webgpu.wgsl'),
		tPays: read('src/lib/compute/kernels/country-ray-cast/webgpu.wgsl'),
		coneIntersections: read('src/lib/compute/kernels/cone-intersections/webgpu.wgsl'),
		finalCones: read('src/lib/compute/kernels/final-cones/webgpu.wgsl'),
		projection: read('src/lib/compute/kernels/shared/projection/webgpu.wgsl'),
		staticTown: read('src/lib/compute/kernels/static-town/webgpu.wgsl'),
	};
}

// ── Dataset utilities ──────────────────────────────────────────────────────
function readSyntheticDatasetFiles(targetDir: string): { name: string; text: string }[] {
	return ['cities.csv', 'transport_modes.csv', 'transport_mode_speed.csv', 'transport_network.csv', 'population.csv', 'countries.geojson']
		.map((name) => ({ name, text: readFileSync(resolve(targetDir, name), 'utf8') }));
}

async function ensureSynthetic5000Dataset(targetDir: string): Promise<void> {
	const requiredFiles = ['cities.csv', 'transport_modes.csv', 'transport_mode_speed.csv', 'transport_network.csv', 'population.csv', 'countries.geojson'];
	const missing = requiredFiles.some((name) => !existsSync(resolve(targetDir, name)));
	if (!missing) return;

	// Run the Node.js dataset generation script as a subprocess
	const scriptPath = resolve(BASE, 'scripts', 'generate-synthetic-dataset.mjs');
	const child = new Deno.Command('node', {
		args: [scriptPath],
		stdout: 'piped',
		stderr: 'piped',
	});
	const result = await child.output();
	if (!result.success) {
		const stderr = new TextDecoder().decode(result.stderr);
		throw new Error(`Dataset generation failed: ${stderr}`);
	}
	const stillMissing = requiredFiles.some((name) => !existsSync(resolve(targetDir, name)));
	if (stillMissing) {
		throw new Error('Dataset generation did not produce expected files');
	}
}

// ── Benchmark configuration ───────────────────────────────────────────────
const BENCHMARK_YEARS: readonly number[] = [2000, 2004, 2008];
const BENCHMARK_CONE_LENGTHS: readonly number[] = [2_000_000, 4_000_000, 7_000_000];
const BENCHMARK_RESTRICTION_MODES: readonly string[] = ['raw', 'country-only', 'cones-only', 'country-and-cones'];
const BENCHMARK_ALGORITHM_NAMES: readonly ('bidirectional' | 'exhaustive')[] = ['bidirectional', 'exhaustive'];
const BENCHMARK_STABILITY_LIMITS: readonly number[] = [32, 50, 180];

// ── Memory measurement ─────────────────────────────────────────────────────
function memoryNow(): number {
	return 0;
}

// ── Main benchmark ────────────────────────────────────────────────────────
async function main(): Promise<void> {
	console.log('Deno WebGPU Phase-2 Cone Benchmark');
	console.log('==================================');

	const adapter = await (globalThis as any).navigator?.gpu?.requestAdapter({ powerPreference: 'high-performance' });
	if (!adapter) {
		console.error('No WebGPU adapter found. Is GPU passthrough enabled?');
		Deno.exit(1);
	}
	const device = await adapter.requestDevice({ requiredFeatures: ['timestamp-query'] });
	console.log('GPU adapter obtained');
	console.log('maxComputeWorkgroupsPerDimension:', adapter.limits!.maxComputeWorkgroupsPerDimension);

	const rawDevice = new RawGpuDevice(device);
	const shaders = loadShaders();
	const engine = new WebGpuRawConeEngine(rawDevice, shaders);

	console.log('Ensuring synthetic dataset...');
	await ensureSynthetic5000Dataset(SYNTHETIC_DATASET_DIR);
	const syntheticFiles = readSyntheticDatasetFiles(SYNTHETIC_DATASET_DIR);
	const generatedAtIso = new Date().toISOString();
	console.log('Dataset loaded');

	// Prepare dataset (same as browser benchmark)
	const merged = mergeScientificDatasetFiles('synthetic-5000', syntheticFiles);
	const timeline = computeScientificTimeline(merged);
	const sourceDataset = {
		datasetKey: 'synthetic-5000',
		cities: merged.cities.map((city) => ({
			code: String(city.cityCode),
			name: city.cityName,
			latitudeDegrees: city.latitude,
			longitudeDegrees: city.longitude,
			yearlyRoadAlphaDegrees: Object.fromEntries(
				timeline.years.map((year) => [
					year,
					((timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180) / Math.PI,
				]),
			),
		})),
		edges: merged.transportNetwork.map((edge) => ({
			originCode: String(edge.cityCodeOri),
			destinationCode: String(edge.cityCodeDes),
		})),
	};
	const preparedDataset = prepareDataset(ingestDataset(sourceDataset));
	const cityCount = preparedDataset.cities.length;
	const edgeCount = preparedDataset.edges.length;
	const selectedYears = BENCHMARK_YEARS.filter((year) => preparedDataset.yearValues.includes(year));
	console.log(`Dataset prepared: ${cityCount} cities, ${edgeCount} edges, ${selectedYears.length} years`);

	// Static town precompute (GPU, one-time)
	const staticTownStart = performance.now();
	const staticTown = await engine.computeStaticTown(
		preparedDataset,
		BENCHMARK_SECTOR_COUNT,
		BENCHMARK_NEIGHBOR_LIMIT,
	);
	console.log(`Static town precompute: ${(performance.now() - staticTownStart).toFixed(1)}ms`);

	// Dynamic town precompute (CPU, annualized)
	const dynamicTownStart = performance.now();
	const dynamicTowns = computeDynamicTownPrecompute(preparedDataset, staticTown, timeline);
	console.log(`Dynamic town precompute: ${(performance.now() - dynamicTownStart).toFixed(1)}ms`);

	// City matrices for final cones
	const cityMatrices = packCityMatricesColumns(staticTown, cityCount);

	const runs: RunSample[] = [];
	const skippedErrors: string[] = [];

	for (const restrictionMode of BENCHMARK_RESTRICTION_MODES) {
		const encodedRestrictionMode = encodeFinalConeRestrictionMode(restrictionMode as any);
		for (const algorithm of BENCHMARK_ALGORITHM_NAMES) {
			const stabilityLimits =
				algorithm === 'bidirectional' ? BENCHMARK_STABILITY_LIMITS : [360];
			for (const stabilityLimit of stabilityLimits) {
				const pipelinePrepareStartedAt = performance.now();
				await engine.prepareFusedCones(
					cityCount,
					BENCHMARK_AZIMUTH_SAMPLE_COUNT,
					BENCHMARK_NEIGHBOR_LIMIT,
					{
						includeDebugMetadata: true,
						stabilityLimit,
						algorithmMode: algorithm === 'exhaustive' ? 1 : 0,
					},
				);
				await engine.prepareFinalCones(cityCount, BENCHMARK_AZIMUTH_SAMPLE_COUNT);
				const pipelinePrepareMs = Math.round(performance.now() - pipelinePrepareStartedAt);
				console.log(
					`  Prepared: ${restrictionMode}/webgpu/${algorithm}/SL${stabilityLimit} (${pipelinePrepareMs}ms)`,
				);

				for (const year of selectedYears) {
					const dynamicTown = dynamicTowns.get(year);
					if (!dynamicTown) continue;

					const alphaStartedAt = performance.now();
					const annualSamples = buildAnnualEdgeSamples({
						preparedDataset,
						mergedDataset: merged,
						staticTown,
						timeline,
						year,
					});
					const alphaMs = Math.round(performance.now() - alphaStartedAt);

					const tPays = new Float32Array(
						cityCount * BENCHMARK_AZIMUTH_SAMPLE_COUNT,
					).fill(Math.PI * EARTH_RADIUS_METERS);

					for (const coneLengthMeters of BENCHMARK_CONE_LENGTHS) {
						const fusedStartedAt = performance.now();
						const fusedOutput = await engine.dispatchFusedCones(
							staticTown,
							dynamicTown,
							coneLengthMeters,
							annualSamples?.cones,
							BENCHMARK_ATTENUATION_RADIANS,
							{ mode: 'readback' },
						);
						const fusedConesMs = Math.round(performance.now() - fusedStartedAt);

						const fusedConesData =
							fusedOutput.kind === 'readback'
								? fusedOutput.fusedCones
								: undefined;

						const finalStartedAt = performance.now();
						const finalOutput = await engine.dispatchFinalCones(
							fusedOutput.kind === 'native'
								? fusedOutput
								: fusedConesData
									? new Float32Array(fusedConesData)
									: undefined,
							tPays,
							cityMatrices,
							{
								cityCount,
								azimuthSampleCount: BENCHMARK_AZIMUTH_SAMPLE_COUNT,
								restrictionMode: encodedRestrictionMode,
								coneLengthMeters,
								userScale: APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
								projectionStart: 'none',
								projectionEnd: 'none',
								projectionPercent: 0,
								projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
								projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
							},
							{ mode: 'readback' },
						);
						const finalConesMs = Math.round(performance.now() - finalStartedAt);

						const totalMs =
							pipelinePrepareMs + alphaMs + fusedConesMs + finalConesMs;

						runs.push({
							year,
							coneLengthMeters,
							restrictionMode: restrictionMode as any,
							profile: 'webgpu',
							algorithm,
							stabilityLimit,
							stageDurations: {
								pipelinePrepareMs,
								alphaPrecomputeMs: alphaMs,
								fusedConesMs,
								finalConesMs,
								totalMs,
							},
							fusedConesCount: fusedConesData ? fusedConesData.length : 0,
							finalGeometryCount:
								finalOutput.kind === 'float32'
									? finalOutput.finalConeGeometry.length
									: finalOutput.finalConeGeometry.vertexCount,
							descriptorBuildFloat32Ms: -1,
							descriptorBuildNativeMs: -1,
							finalConesNativeMs: -1,
							gpuTimings: {
								fusedConesGpuMs: fusedOutput.gpuTimingsMs ?? -1,
								finalConesGpuMs: finalOutput.gpuTimingsMs ?? -1,
							},
							memory: {
								startBytes: memoryNow(),
								peakBytes: memoryNow(),
								endBytes: memoryNow(),
								deltaBytes: 0,
							},
						});

						console.log(
							`  ${restrictionMode}/webgpu/${algorithm}/SL${stabilityLimit} y${year} cone=${coneLengthMeters}:` +
								` alpha=${alphaMs}ms fused=${fusedConesMs}ms final=${finalConesMs}ms total=${totalMs}ms`,
						);
					}
				}
			}
		}
	}

	// Build report (matching the structure used by the Chromium benchmark)
	const baseReport = {
		cityCount,
		edgeCount,
		yearCount: preparedDataset.yearValues.length,
		years: [...selectedYears],
		azimuthSampleCount: BENCHMARK_AZIMUTH_SAMPLE_COUNT,
		sectorCount: BENCHMARK_SECTOR_COUNT,
		neighborLimit: BENCHMARK_NEIGHBOR_LIMIT,
		coneLengths: [...BENCHMARK_CONE_LENGTHS],
		attenuationRadians: BENCHMARK_ATTENUATION_RADIANS,
		restrictionModes: [...BENCHMARK_RESTRICTION_MODES],
		generatedAtIso,
		runs,
		skippedErrors,
		durationMeasurements: flattenDurations(runs),
		comparisons: [] as const,
		durationSummary: groupDurations(runs),
		comparisonSummary: groupComparisons([]),
	};

	const enrichedReport: BenchmarkReport = {
		...baseReport,
		profileDeltaSummary: groupProfileDurationDeltas(runs),
	};

	// Write reports
	mkdirSync(REPORT_DIR, { recursive: true });
	const markdown = renderMarkdownReport(enrichedReport);

	const { durationSummary, comparisonSummary, profileDeltaSummary, ...jsonReport } =
		enrichedReport;
	writeFileSync(
		resolve(REPORT_DIR, 'phase2-synthetic-cone-deno.latest.json'),
		`${JSON.stringify(jsonReport, null, 2)}\n`,
		'utf8',
	);
	writeFileSync(
		resolve(REPORT_DIR, 'phase2-synthetic-cone-deno.latest.md'),
		`${markdown}\n`,
		'utf8',
	);
	writeFileSync(
		resolve(REPORT_DIR, 'phase2-synthetic-cone-deno.latest.html'),
		`${renderHtmlReport(enrichedReport, markdown)}\n`,
		'utf8',
	);

	console.log(`\nResults: ${runs.length} runs`);
	console.log(`Reports: ${REPORT_DIR}/phase2-synthetic-cone-deno.latest.{json,md,html}`);
	engine.dispose();
	Deno.exit(0);
}

main().catch((err) => {
	console.error('Benchmark failed:', err);
	console.error(err.stack);
	Deno.exit(1);
});
