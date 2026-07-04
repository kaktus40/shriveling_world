import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const reportRoot = resolve(process.cwd(), 'benchmark', 'reports');
const jsonPath = resolve(reportRoot, 'cone-intersection-scaling-benchmark.latest.json');
const mdPath = resolve(reportRoot, 'cone-intersection-scaling-benchmark.latest.md');

const BENCHMARK_DATASET_KEY = 'World_1M';
const BENCHMARK_CONE_LENGTH_METERS = 400_000;
const BENCHMARK_SECTOR_COUNT = 4;
const BENCHMARK_SHAPE = 'road';
const CISELED_RIM_TOLERANCE_METERS = 150;

interface ScalingRunParams {
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly neighborLimit: number;
}

interface ScalingRunResult {
	readonly params: ScalingRunParams;
	readonly oracleDurationMs: number;
	readonly blockPrunedDurationMs: number;
	readonly maxCiseledRimError: number;
	readonly blockPrunedFaster: boolean;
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
	readonly crossoverPoints: readonly {
		readonly cityCount: number;
		readonly neighborLimit: number;
		readonly oracleFasterSamples: number;
		readonly blockPrunedFasterSamples: number;
	}[];
}

function formatDuration(value: number): string {
	return `${value.toLocaleString('en-US')} ms`;
}

function renderMarkdownReport(report: ScalingBenchmarkReport): string {
	const lines: string[] = ['# Cone Intersection Scaling Benchmark', ''];
	lines.push('Scans city count, sample count (angular resolution) and neighbor limit to find the', '');
	lines.push('crossover point where the block-pruned algorithm becomes faster than the oracle.', '');
	lines.push('', '## Inputs', '');
	lines.push(`| Dataset | Cities tested | Edges | Year | Cone length (m) | Sector count | Shape |`);
	lines.push('| --- | ---: | ---: | ---: | ---: | ---: | --- |');
	lines.push(`| ${report.datasetKey} | ${report.parameterGrid.cityCounts.join(', ')} | ${report.edgeCount} | ${report.year} | ${report.coneLengthMeters} | ${report.sectorCount} | ${report.shape} |`);
	lines.push('', '## Parameter Grid', '');
	lines.push(`| Neighborhood | Samples (angular precision) |	|	`, '');
	lines.push(`| --- | ---: |`, '');
	lines.push(`| City counts | ${report.parameterGrid.cityCounts.join(', ')} |`, '');
	lines.push(`| Sample counts | ${report.parameterGrid.sampleCounts.join(', ')} |`, '');
	lines.push(`| Neighbor limits | ${report.parameterGrid.neighborLimits.join(', ')} |`, '');
	lines.push('', '## Results', '');
	lines.push('', '| Cities | Samples | Neighbor limit | Oracle (ms) | Block-pruned (ms) | Error (m) | Winner |');
	lines.push('| ---: | ---: | ---: | ---: | ---: | ---: | --- |');
	for (const run of report.runs) {
		const winner = run.blockPrunedFaster ? 'block-pruned' : 'oracle';
		const fastest = run.blockPrunedFaster ? run.blockPrunedDurationMs : run.oracleDurationMs;
		const oracleStr = run.oracleDurationMs === fastest ? `**${run.oracleDurationMs}**` : String(run.oracleDurationMs);
		const bpStr = run.blockPrunedDurationMs === fastest ? `**${run.blockPrunedDurationMs}**` : String(run.blockPrunedDurationMs);
		lines.push(`| ${run.params.cityCount} | ${run.params.azimuthSampleCount} | ${run.params.neighborLimit} | ${oracleStr} | ${bpStr} | ${run.maxCiseledRimError.toFixed(3)} | ${winner} |`);
	}

	if (report.crossoverPoints.length > 0) {
		lines.push('', '## Crossover Points', '');
		lines.push('Cities / neighbor limit combinations where block-pruned overtakes oracle at high sample counts:', '');
		lines.push('| Cities | Neighbor limit | Oracle faster at ≤ samples | Block-pruned faster at ≥ samples |');
		lines.push('| ---: | ---: | ---: | ---: |');
		for (const cp of report.crossoverPoints) {
			lines.push(`| ${cp.cityCount} | ${cp.neighborLimit} | ${cp.oracleFasterSamples} | ${cp.blockPrunedFasterSamples} |`);
		}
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
			computeDynamicTownPrecomputeForYearCpu,
			computeRawConePrecomputeCpu,
		} = await im('/src/lib/domain/precompute/index.ts');
		const { runCpuConeIntersectionStage } = await im('/src/lib/compute/cpu/cone.ts');

		const maxAbsDiff = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
			const len = Math.min(a.length, b.length);
			let max = 0;
			for (let i = 0; i < len; i += 1) {
				const diff = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
				if (diff > max) max = diff;
			}
			return max;
		};

		const fullDataset = await loadAppDataset(datasetKey);
		const targetYear = year;

		const cityCounts = [250];
		const sampleCounts = [36, 72, 180, 360];
		const neighborLimits = [32, 100];

		const runs: ScalingRunResult[] = [];
		const crossoverPoints: {
			cityCount: number;
			neighborLimit: number;
			oracleFasterSamples: number;
			blockPrunedFasterSamples: number;
		}[] = [];

		const startedAt = performance.now();
		const maxTotalMs = 300_000;
		let comboIndex = 0;
		const totalCombos = cityCounts.length * neighborLimits.length * sampleCounts.length;
		let timeBudgetExceeded = false;
		for (const cityCount of cityCounts) {
			if (timeBudgetExceeded) break;
			for (const neighborLimit of neighborLimits) {
				if (timeBudgetExceeded) break;
				let oracleFasterSamples: number | null = null;
				let blockPrunedFasterSamples: number | null = null;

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
					const dynamicTown = computeDynamicTownPrecomputeForYearCpu(subsetDataset, staticTown, targetYear);
					const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
						shape,
						azimuthSampleCount,
						coneLengthMeters,
					});

					// Oracle
					const oracleStart = performance.now();
					const oracleOutput = runCpuConeIntersectionStage(
						staticTown, rawCones, dynamicTown, 'oracle',
						{ includeDebugMetadata: false },
					);
					const oracleDurationMs = Math.round(performance.now() - oracleStart);

					// Block-pruned
					const bpStart = performance.now();
					const bpOutput = runCpuConeIntersectionStage(
						staticTown, rawCones, dynamicTown, 'alpha-aware-block-pruned',
						{ includeDebugMetadata: false },
					);
					const blockPrunedDurationMs = Math.round(performance.now() - bpStart);

					const maxCiseledRimError = maxAbsDiff(oracleOutput.ciseledConeRimEcef, bpOutput.ciseledConeRimEcef);
					const blockPrunedFaster = blockPrunedDurationMs < oracleDurationMs;

					runs.push({
						params: { cityCount, azimuthSampleCount, neighborLimit },
						oracleDurationMs,
						blockPrunedDurationMs,
						maxCiseledRimError,
						blockPrunedFaster,
					});

					if (blockPrunedFaster && oracleFasterSamples === null) {
						oracleFasterSamples = sampleCounts.find((s) => s < azimuthSampleCount) ?? sampleCounts[0] ?? 36;
						blockPrunedFasterSamples = azimuthSampleCount;
					}
				}

				if (oracleFasterSamples !== null && blockPrunedFasterSamples !== null) {
					crossoverPoints.push({
						cityCount,
						neighborLimit,
						oracleFasterSamples,
						blockPrunedFasterSamples,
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
			crossoverPoints,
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

test('benchmarks cone intersection scaling', async ({ page }) => {
	test.setTimeout(600_000);
	const report = await runScalingBenchmark(page);

	mkdirSync(reportRoot, { recursive: true });
	writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
	writeFileSync(mdPath, `${renderMarkdownReport(report)}\n`, 'utf8');

	expect(report.runs.length).toBeGreaterThan(0);
	for (const run of report.runs) {
		expect(run.maxCiseledRimError).toBeLessThan(CISELED_RIM_TOLERANCE_METERS);
	}
});
