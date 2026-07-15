import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/precompute';
import { renderGenericHtmlReport, type GenericBenchmarkEntry } from './reporting';

const DATASET_KEY = 'synthetic-5000';
const RAW_DATASET_DIR = resolve(process.cwd(), 'datasets', DATASET_KEY);
const STATIC_DATASET_DIR = resolve(process.cwd(), 'static', 'datasets');
const STATIC_DATASET_BUNDLE = resolve(STATIC_DATASET_DIR, DATASET_KEY);
const STATIC_DATASETS_JSON = resolve(STATIC_DATASET_DIR, 'datasets.json');
const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');
const JSON_REPORT_PATH = resolve(REPORT_ROOT, 'phase2-synthetic-app-pipeline-benchmark.latest.json');
const MD_REPORT_PATH = resolve(REPORT_ROOT, 'phase2-synthetic-app-pipeline-benchmark.latest.md');
const HTML_REPORT_PATH = resolve(REPORT_ROOT, 'phase2-synthetic-app-pipeline-benchmark.latest.html');

const CITYS_PER_COUNTRY = 1250;
const CITY_COUNT = CITYS_PER_COUNTRY * 4;
const YEAR = 2019;
const AZIMUTH_SAMPLE_COUNT = 360;
const SECTOR_COUNT = 4;
const NEIGHBOR_LIMIT = 100;
const CONE_LENGTH_METERS = 4_000_000;
const STABILITY_LIMIT = 180;
const ATTENUATION_RADIANS = 0.2617993878;

interface BenchmarkRun {
	readonly profile: 'webgl2' | 'webgpu';
	readonly datasetLoadMs: number;
	readonly staticPrecomputeMs: number;
	readonly dynamicPrecomputeMs: number;
	readonly rawConesMs: number;
	readonly countryMs: number;
	readonly intersectionsBidirectionalMs: number;
	readonly intersectionsExhaustiveMs: number;
	readonly coneFinalMs: number;
	readonly totalMs: number;
	readonly skipped?: boolean;
	readonly note?: string;
}

interface BenchmarkReport {
	readonly datasetKey: string;
	readonly cityCount: number;
	readonly edgeCount: number;
	readonly year: number;
	readonly yearCount: number;
	readonly azimuthSampleCount: number;
	readonly sectorCount: number;
	readonly neighborLimit: number;
	readonly coneLengthMeters: number;
	readonly stabilityLimit: number;
	readonly runs: readonly BenchmarkRun[];
	readonly generatedAtIso: string;
}

async function ensureSynthetic5000Bundle(): Promise<void> {
	const scriptUrl = pathToFileURL(resolve(process.cwd(), 'scripts', 'generate-synthetic-dataset.mjs')).href;
	const { generateSyntheticDataset, exportDatasetToFiles } = await import(scriptUrl);
	const dataset = generateSyntheticDataset(CITYS_PER_COUNTRY, 20, 50, 0.4, 42);

	await exportDatasetToFiles(dataset, RAW_DATASET_DIR);

	const entries = readdirSync(RAW_DATASET_DIR, { withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => ({
			name: entry.name,
			text: readFileSync(resolve(RAW_DATASET_DIR, entry.name), 'utf8'),
		}))
		.sort((left, right) => left.name.localeCompare(right.name));

	mkdirSync(STATIC_DATASET_DIR, { recursive: true });
	writeFileSync(STATIC_DATASET_BUNDLE, deflateSync(Buffer.from(JSON.stringify(entries), 'utf8')));

	const datasets = existsSync(STATIC_DATASETS_JSON)
		? (JSON.parse(readFileSync(STATIC_DATASETS_JSON, 'utf8')) as string[])
		: [];
	if (!datasets.includes(DATASET_KEY)) {
		datasets.push(DATASET_KEY);
		datasets.sort();
		writeFileSync(STATIC_DATASETS_JSON, `${JSON.stringify(datasets, null, 2)}\n`, 'utf8');
	}
}

function formatDuration(value: number): string {
	return `${value.toLocaleString('en-US')} ms`;
}

function renderMarkdownReport(report: BenchmarkReport): string {
	const lines: string[] = [];
	lines.push('# Phase 2 Synthetic App Pipeline Benchmark', '');
	lines.push(`Dataset: ${report.datasetKey}`);
	lines.push(`Cities: ${report.cityCount}`);
	lines.push(`Edges: ${report.edgeCount}`);
	lines.push(`Years: ${report.yearCount}`);
	lines.push(`Year: ${report.year}`);
	lines.push(`Angular precision: ${report.azimuthSampleCount} rays/city`);
	lines.push(`Cone length: ${report.coneLengthMeters} m`);
	lines.push(`Sector count: ${report.sectorCount}`);
	lines.push(`Neighbor limit: ${report.neighborLimit}`);
	lines.push(`Stability limit: ${report.stabilityLimit}`);
	lines.push('', '| Profile | Dataset load | Static | Dynamic | Raw cones | Country | Intersections SL180 | Intersections exhaustive | Cone final | Total |');
	lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
	for (const run of report.runs) {
		if (run.skipped) {
			lines.push(`| ${run.profile} | skipped | skipped | skipped | skipped | skipped | skipped | skipped | skipped | skipped |`);
			continue;
		}
		lines.push(
			`| ${run.profile} | ${formatDuration(run.datasetLoadMs)} | ${formatDuration(run.staticPrecomputeMs)} | ${formatDuration(run.dynamicPrecomputeMs)} | ${formatDuration(run.rawConesMs)} | ${formatDuration(run.countryMs)} | ${formatDuration(run.intersectionsBidirectionalMs)} | ${formatDuration(run.intersectionsExhaustiveMs)} | ${formatDuration(run.coneFinalMs)} | ${formatDuration(run.totalMs)} |`,
		);
	}
	lines.push('', '## Notes', '');
	lines.push('- Dataset generation uses `scripts/generate-synthetic-dataset.mjs` and the app bundle loader.');
	lines.push('- Country finalization uses the app country kernel for the active profile.');
	lines.push('- Cone finalization uses the app cone backend with exhaustive intersections.');
	lines.push(`- Bidirectional intersections are measured with stabilityLimit=${STABILITY_LIMIT}.`);
	lines.push('- Exhaustive intersections use the same inputs with algorithmMode=1.');
	return lines.join('\n');
}

async function runBenchmark(page: Page): Promise<BenchmarkReport> {
	await page.goto('/app');
	await page.waitForLoadState('networkidle');
	const baseUrl = page.url();
	return page.evaluate(async ({ baseUrl, datasetKey, year, azimuthSampleCount, sectorCount, neighborLimit, coneLengthMeters, stabilityLimit, attenuationRadians }) => {
		const im = (path: string): Promise<any> => import(new URL(path, baseUrl).href);
		const { loadAppDataset } = await im('/src/lib/application/app/dataset-loader.ts');
		const { APP_DEFAULT_PROJECTION_SETTINGS, projectFinalCountries, disposeCountryFinalizationRuntime } = await im('/src/lib/application/app/index.ts');
		const { computeCones } = await im('/src/lib/application/app/cone-finalization.ts');
		const { APP_GLOBE_RADIUS } = await im('/src/lib/application/app/geometry.ts');
		const { EARTH_RADIUS_METERS } = await im('/src/lib/compute/shared/constants.ts');
		const {
			computeStaticTownPrecomputeCpu,
			computeDynamicTownPrecompute,
		} = await im('/src/lib/domain/precompute/index.ts');
		const { packCityMatricesColumns } = await im('/src/lib/compute/shared/final-cone-geometry.ts');
		const { createBabylonEngine } = await im('/src/lib/compute/backends/engine-factory.ts');
		const { WebGl2ComputeBackend } = await im('/src/lib/compute/backends/webgl2-backend.ts');
		const { WebGpuComputeBackend } = await im('/src/lib/compute/backends/webgpu-backend.ts');
		const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
		const { WebGpuConeGpuEngine } = await im('/src/lib/compute/backends/webgpu-cone.ts');
		const { disposeConeFinalizationRuntime } = await im('/src/lib/application/app/cone-finalization.ts');

		const timeStep = async (fn: () => Promise<void>): Promise<number> => {
			const startedAt = performance.now();
			await fn();
			return Math.round(performance.now() - startedAt);
		};

		let appDataset: Awaited<ReturnType<typeof loadAppDataset>> | null = null;
		const datasetLoadMs = await timeStep(async () => {
			appDataset = await loadAppDataset(datasetKey);
		});
		if (!appDataset) throw new Error('Dataset load failed');
		const cityCount = appDataset.cities.length;
		const rawYear = appDataset.yearValues[appDataset.yearValues.length - 1] ?? year;
		let staticTown: StaticTownPrecompute | null = null;
		const staticPrecomputeMs = await timeStep(async () => {
			staticTown = computeStaticTownPrecomputeCpu(appDataset, { sectorCount, neighborLimit });
		});
		if (!staticTown) throw new Error('Static precompute failed');
		let dynamicTown: DynamicTownPrecompute | null = null;
		const dynamicPrecomputeMs = await timeStep(async () => {
			dynamicTown = computeDynamicTownPrecompute(appDataset, staticTown, appDataset.scientificTimeline).get(rawYear) ?? null;
		});
		if (!dynamicTown) {
			throw new Error(`Missing dynamic town for year ${rawYear}`);
		}

		const cityMatrices = packCityMatricesColumns(staticTown, cityCount);
		const rayCount = cityCount * azimuthSampleCount;
		const defaultTPays = new Float32Array(rayCount).fill(Math.PI * EARTH_RADIUS_METERS);
		const compactPairInvariants = new Float32Array(cityCount * neighborLimit * 2);
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			const candidateCount = staticTown.overlapCandidateCounts[cityIndex] ?? 0;
			for (let candidateIndex = 0; candidateIndex < candidateCount; candidateIndex += 1) {
				const neighborIndex = staticTown.overlapCandidates[cityIndex * neighborLimit + candidateIndex] ?? 0;
				if (neighborIndex >= cityCount) continue;
				const sourceOffset = (cityIndex * cityCount + neighborIndex) * 4;
				const targetOffset = (cityIndex * neighborLimit + candidateIndex) * 2;
				compactPairInvariants[targetOffset + 0] = staticTown.cityPairInvariants[sourceOffset + 0] ?? 0;
				compactPairInvariants[targetOffset + 1] = staticTown.cityPairInvariants[sourceOffset + 1] ?? 0;
			}
		}

		const profiles: Array<'webgl2' | 'webgpu'> = ['webgl2', 'webgpu'];
		const runs: BenchmarkRun[] = [];

		for (const profile of profiles) {
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 64;
			document.body.appendChild(canvas);
			let handle: { dispose: () => void; engine: any } | null = null;
			try {
				handle = await createBabylonEngine(profile, canvas);
				const gl = profile === 'webgl2' ? canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true }) : null;
				if (profile === 'webgl2' && !gl) {
					runs.push({ profile, datasetLoadMs, staticPrecomputeMs, dynamicPrecomputeMs, rawConesMs, countryMs: 0, intersectionsBidirectionalMs: 0, intersectionsExhaustiveMs: 0, coneFinalMs: 0, totalMs: 0, skipped: true, note: 'WebGL2 context unavailable' });
					handle.dispose();
					handle = null;
					continue;
				}

				const countryKernel = profile === 'webgl2'
					? new WebGl2ComputeBackend(handle.engine, gl!)
					: new WebGpuComputeBackend(handle.engine as any);
				const coneEngine = profile === 'webgl2'
					? new WebGl2ConeGpuEngine(handle.engine, gl!)
					: new WebGpuConeGpuEngine(handle.engine as any);
				await coneEngine.prepareRawCones(cityCount, azimuthSampleCount);

				// Warm-up: compile/prepare the kernels once before the timed passes.
				await projectFinalCountries({
					countryGeometries: appDataset.countryGeometries,
					profile,
					projectionStart: 'none',
					projectionEnd: 'none',
					projectionPercent: 0,
					projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
					projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
					extrusionPercent: 0,
					kernel: countryKernel,
				});
				await coneEngine.dispatchRawCones(staticTown, dynamicTown, coneLengthMeters, attenuationRadians);
				await coneEngine.prepareConeIntersections(cityCount, azimuthSampleCount, neighborLimit, {
					stabilityLimit,
					algorithmMode: 0,
					includeDebugMetadata: false,
				});
				await coneEngine.dispatchConeIntersections(
					cityMatrices,
					undefined,
					staticTown.overlapCandidates,
					staticTown.overlapCandidateCounts,
					compactPairInvariants,
				);
				await computeCones({
					preparedDataset: appDataset,
					year: rawYear,
					angularPrecisionDeg: 1,
					neighborLimit,
					restrictionMode: 'country-and-cones',
					coneLengthMeters,
					userScale: APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
					projectionStart: 'none',
					projectionEnd: 'none',
					projectionPercent: 0,
					projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
					projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
				}, coneEngine);

				const rawConesMs = await timeStep(async () => {
					await coneEngine.dispatchRawCones(staticTown, dynamicTown, coneLengthMeters, attenuationRadians);
				});

				const countryMs = await timeStep(async () => {
					await projectFinalCountries({
						countryGeometries: appDataset.countryGeometries,
						profile,
						projectionStart: 'none',
						projectionEnd: 'none',
						projectionPercent: 0,
						projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
						projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
						extrusionPercent: 0,
						kernel: countryKernel,
					});
				});

				let bidirectionalIntersections: { tCones: Float32Array; rawConeRimEcef: Float32Array } | null = null;
				const intersectionsBidirectionalMs = await timeStep(async () => {
					await coneEngine.dispatchRawCones(staticTown, dynamicTown, coneLengthMeters, attenuationRadians);
					await coneEngine.prepareConeIntersections(cityCount, azimuthSampleCount, neighborLimit, {
						stabilityLimit,
						algorithmMode: 0,
						includeDebugMetadata: false,
					});
					bidirectionalIntersections = await coneEngine.dispatchConeIntersections(
						cityMatrices,
						undefined,
						staticTown.overlapCandidates,
						staticTown.overlapCandidateCounts,
						compactPairInvariants,
					);
				});

				let exhaustiveIntersections: { tCones: Float32Array; rawConeRimEcef: Float32Array } | null = null;
				const intersectionsExhaustiveMs = await timeStep(async () => {
					await coneEngine.dispatchRawCones(staticTown, dynamicTown, coneLengthMeters, attenuationRadians);
					await coneEngine.prepareConeIntersections(cityCount, azimuthSampleCount, neighborLimit, {
						algorithmMode: 1,
						includeDebugMetadata: false,
					});
					exhaustiveIntersections = await coneEngine.dispatchConeIntersections(
						cityMatrices,
						undefined,
						staticTown.overlapCandidates,
						staticTown.overlapCandidateCounts,
						compactPairInvariants,
					);
				});

				const coneFinalMs = await timeStep(async () => {
					await coneEngine.dispatchRawCones(staticTown, dynamicTown, coneLengthMeters, attenuationRadians);
					await coneEngine.prepareCombinedRawFinal(cityCount, azimuthSampleCount);
					await coneEngine.dispatchCombinedRawFinal(
						undefined,
						defaultTPays,
						exhaustiveIntersections?.tCones ?? bidirectionalIntersections?.tCones ?? new Float32Array(rayCount),
						cityMatrices,
						{
							cityCount,
							azimuthSampleCount,
							restrictionMode: 3,
							coneLengthMeters,
							userScale: APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
							projectionStart: 'none',
							projectionEnd: 'none',
							projectionPercent: 0,
							projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
							projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
						},
					);
				});

				runs.push({
					profile,
					datasetLoadMs,
					staticPrecomputeMs,
					dynamicPrecomputeMs,
					rawConesMs,
					countryMs,
					intersectionsBidirectionalMs,
					intersectionsExhaustiveMs,
					coneFinalMs,
					totalMs: datasetLoadMs + staticPrecomputeMs + dynamicPrecomputeMs + rawConesMs + countryMs + intersectionsBidirectionalMs + intersectionsExhaustiveMs + coneFinalMs,
				});

				disposeCountryFinalizationRuntime();
				disposeConeFinalizationRuntime();
				coneEngine.dispose();
				handle.dispose();
				handle = null;
			} catch (error) {
				runs.push({
					profile,
					datasetLoadMs,
					staticPrecomputeMs,
					dynamicPrecomputeMs,
					rawConesMs,
					countryMs: 0,
					intersectionsBidirectionalMs: 0,
					intersectionsExhaustiveMs: 0,
					coneFinalMs: 0,
					totalMs: 0,
					skipped: true,
					note: error instanceof Error ? error.message : String(error),
				});
			} finally {
				handle?.dispose();
				canvas.remove();
			}
		}

		return {
			datasetKey,
			cityCount,
			edgeCount: appDataset.edges.length,
			year: rawYear,
			yearCount: appDataset.yearValues.length,
			azimuthSampleCount,
			sectorCount,
			neighborLimit,
			coneLengthMeters,
			stabilityLimit,
			runs,
			generatedAtIso: new Date().toISOString(),
		};
	}, {
		baseUrl,
		datasetKey: DATASET_KEY,
		year: YEAR,
		azimuthSampleCount: AZIMUTH_SAMPLE_COUNT,
		sectorCount: SECTOR_COUNT,
		neighborLimit: NEIGHBOR_LIMIT,
		coneLengthMeters: CONE_LENGTH_METERS,
		stabilityLimit: STABILITY_LIMIT,
		attenuationRadians: ATTENUATION_RADIANS,
	});
}

test.describe.configure({ mode: 'serial' });

test.skip(process.env.RUN_PHASE2_SYNTHETIC_BENCHMARK !== '1', 'Set RUN_PHASE2_SYNTHETIC_BENCHMARK=1 to run the synthetic phase 2 benchmark.');

test('benchmarks synthetic app pipeline timings', async ({ page }) => {
	test.setTimeout(900_000);
	await ensureSynthetic5000Bundle();
	const generatedAtIso = new Date().toISOString();
	const report = await runBenchmark(page);

	mkdirSync(REPORT_ROOT, { recursive: true });
	const markdown = renderMarkdownReport(report);
	writeFileSync(JSON_REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
	writeFileSync(MD_REPORT_PATH, `${markdown}\n`, 'utf8');
	const htmlEntries: GenericBenchmarkEntry[] = report.runs.map((run) => ({
		profile: run.profile,
		profileLabel: run.skipped ? `${run.profile} (skipped)` : run.profile,
		accent: run.profile === 'webgl2' ? '#88d6d2' : '#8fa2ff',
		steps: run.skipped
			? [{ name: 'skipped', durationMs: 0 }]
			: [
				{ name: 'dataset-load', durationMs: run.datasetLoadMs },
				{ name: 'static-precompute', durationMs: run.staticPrecomputeMs },
				{ name: 'dynamic-precompute', durationMs: run.dynamicPrecomputeMs },
				{ name: 'raw-cones', durationMs: run.rawConesMs },
				{ name: 'country-finalization', durationMs: run.countryMs },
				{ name: 'intersections-bidirectional', durationMs: run.intersectionsBidirectionalMs },
				{ name: 'intersections-exhaustive', durationMs: run.intersectionsExhaustiveMs },
				{ name: 'cone-finalization', durationMs: run.coneFinalMs },
			],
		datasetKey: report.datasetKey,
		cityCount: report.cityCount,
		edgeCount: report.edgeCount,
		yearCount: report.yearCount,
	}));
	writeFileSync(
		HTML_REPORT_PATH,
		`${renderGenericHtmlReport('Phase 2 Synthetic App Pipeline Benchmark', 'Synthetic 5000-city benchmark using the app country and cone pipelines.', htmlEntries, generatedAtIso)}\n`,
		'utf8',
	);

	expect(report.runs.length).toBeGreaterThan(0);
	expect(report.cityCount).toBe(CITY_COUNT);
});
