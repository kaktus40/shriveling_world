import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { renderGenericHtmlReport, type GenericBenchmarkEntry } from './reporting';

const reportRoot = resolve(process.cwd(), 'benchmark', 'reports');
const jsonPath = resolve(reportRoot, 'cone-intersection-scaling-benchmark.latest.json');
const mdPath = resolve(reportRoot, 'cone-intersection-scaling-benchmark.latest.md');

const BENCHMARK_DATASET_KEY = 'World_1M';
const BENCHMARK_CONE_LENGTH_METERS = 400_000;
const BENCHMARK_SECTOR_COUNT = 4;
const BENCHMARK_SHAPE = 'road';

interface ScalingRunResult {
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly neighborLimit: number;
	readonly oracleDurationMs: number;
}

interface ScalingBenchmarkReport {
	readonly datasetKey: string;
	readonly edgeCount: number;
	readonly year: number;
	readonly coneLengthMeters: number;
	readonly sectorCount: number;
	readonly shape: string;
	readonly runs: readonly ScalingRunResult[];
	readonly parameterGrid: {
		readonly cityCounts: readonly number[];
		readonly sampleCounts: readonly number[];
		readonly neighborLimits: readonly number[];
	};
}

function formatDuration(value: number): string {
	return `${value.toLocaleString('en-US')} ms`;
}

function renderMarkdownReport(report: ScalingBenchmarkReport): string {
	const lines: string[] = ['# Cone Intersection Scaling Benchmark (Oracle)', ''];
	lines.push('Measures oracle CPU intersection time across city count, sample count (angular resolution), and neighbor limit.', '');
	lines.push('', '## Inputs', '');
	lines.push('| Dataset | Year | Cone length (m) | Sector count | Shape |');
	lines.push('| --- | ---: | ---: | ---: | --- |');
	lines.push(`| ${report.datasetKey} | ${report.year} | ${report.coneLengthMeters} | ${report.sectorCount} | ${report.shape} |`);
	lines.push('', '## Parameter Grid', '');
	lines.push(`| City counts | ${report.parameterGrid.cityCounts.join(', ')} |`);
	lines.push(`| Sample counts | ${report.parameterGrid.sampleCounts.join(', ')} |`);
	lines.push(`| Neighbor limits | ${report.parameterGrid.neighborLimits.join(', ')} |`);
	lines.push('', '## Results', '');
	lines.push('| Cities | Samples | Neighbor limit | Oracle (ms) |');
	lines.push('| ---: | ---: | ---: | ---: |');
	for (const run of report.runs) {
		lines.push(`| ${run.cityCount} | ${run.azimuthSampleCount} | ${run.neighborLimit} | ${formatDuration(run.oracleDurationMs)} |`);
	}

	return lines.join('\n');
}

async function runScalingBenchmark(page: Page): Promise<ScalingBenchmarkReport> {
	await page.goto('/app');
	await page.waitForLoadState('networkidle');
	const baseUrl = page.url();
	return page.evaluate(async ({ baseUrl, datasetKey, year, coneLengthMeters, sectorCount, shape }) => {
		const im = (path: string): Promise<any> => import(new URL(path, baseUrl).href);
		const { loadAppDataset } = await im('/src/lib/application/app/load-reduced-dataset.ts');
		const {
			computeStaticTownPrecomputeCpu,
			computeDynamicTownPrecompute,
			computeRawConePrecomputeCpu,
		} = await im('/src/lib/domain/precompute/index.ts');
		const { runCpuConeIntersectionStage } = await im('/src/lib/compute/cpu/cone.ts');

		const fullDataset = await loadAppDataset(datasetKey);
		const targetYear = year;

		const cityCounts = [250];
		const sampleCounts = [36, 72, 180, 360];
		const neighborLimits = [32, 100];

		const runs: ScalingRunResult[] = [];

		const startedAt = performance.now();
		const maxTotalMs = 300_000;
		let comboIndex = 0;
		const totalCombos = cityCounts.length * neighborLimits.length * sampleCounts.length;
		let timeBudgetExceeded = false;
		for (const cityCount of cityCounts) {
			if (timeBudgetExceeded) break;
			for (const neighborLimit of neighborLimits) {
				if (timeBudgetExceeded) break;

				for (const azimuthSampleCount of sampleCounts) {
					if (performance.now() - startedAt > maxTotalMs) {
						console.log('Scaling bench: time budget exceeded, stopping.');
						timeBudgetExceeded = true;
						break;
					}
					comboIndex += 1;
					console.log(`Scaling bench: combo ${comboIndex}/${totalCombos}: cities=${cityCount} samples=${azimuthSampleCount} neighborLimit=${neighborLimit}`);
					const subsetCities = fullDataset.cities.slice(0, cityCount);
					const subsetEdges = fullDataset.edges.filter(
						(e) => subsetCities.some((c: any) => c.code === e.originCode) && subsetCities.some((c: any) => c.code === e.destinationCode),
					);
				const subsetDataset = { ...fullDataset, cities: subsetCities, edges: subsetEdges };

				const staticTown = computeStaticTownPrecomputeCpu(subsetDataset, { sectorCount, neighborLimit });
				const dynamicTown = computeDynamicTownPrecompute(subsetDataset, staticTown, fullDataset.scientificTimeline).get(targetYear)!;
				const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
						shape,
						azimuthSampleCount,
						coneLengthMeters,
					});

					const oracleStart = performance.now();
					runCpuConeIntersectionStage(
						staticTown, rawCones, dynamicTown, 'oracle',
						{ includeDebugMetadata: false },
					);
					const oracleDurationMs = Math.round(performance.now() - oracleStart);

					runs.push({
						cityCount,
						azimuthSampleCount,
						neighborLimit,
						oracleDurationMs,
					});
				}
			}
		}

		return {
			datasetKey: fullDataset.appDatasetKey,
			edgeCount: fullDataset.edges.length,
			year: targetYear,
			coneLengthMeters,
			sectorCount,
			shape,
			runs,
			parameterGrid: { cityCounts, sampleCounts, neighborLimits },
		};
	}, {
		baseUrl,
		datasetKey: BENCHMARK_DATASET_KEY,
		year: 2020,
		coneLengthMeters: BENCHMARK_CONE_LENGTH_METERS,
		sectorCount: BENCHMARK_SECTOR_COUNT,
		shape: BENCHMARK_SHAPE,
	});
}

test.describe.configure({ mode: 'serial' });

test('benchmarks cone intersection scaling (oracle)', async ({ page }) => {
	test.setTimeout(600_000);
	const report = await runScalingBenchmark(page);

	mkdirSync(reportRoot, { recursive: true });
	writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
	writeFileSync(mdPath, `${renderMarkdownReport(report)}\n`, 'utf8');

	const htmlPath = resolve(reportRoot, 'cone-intersection-scaling-benchmark.latest.html');
	const htmlEntries: GenericBenchmarkEntry[] = report.runs.map((run) => ({
		profile: `oracle-${run.cityCount}c-${run.azimuthSampleCount}s-${run.neighborLimit}nl`,
		profileLabel: `Oracle ${run.cityCount}c × ${run.azimuthSampleCount}s × ${run.neighborLimit}nl`,
		accent: '#f2c97d',
		steps: [{ name: 'intersection', durationMs: run.oracleDurationMs }],
		datasetKey: report.datasetKey,
		cityCount: run.cityCount,
		edgeCount: report.edgeCount,
		yearCount: 1,
	}));
	writeFileSync(htmlPath, `${renderGenericHtmlReport('Cone Intersection Scaling Benchmark (Oracle)', 'Oracle CPU intersection scaling with city count, sample count, and neighbor limit.', htmlEntries, new Date().toISOString())}\n`, 'utf8');

	expect(report.runs.length).toBeGreaterThan(0);
});
