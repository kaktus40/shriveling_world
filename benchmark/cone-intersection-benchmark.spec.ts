import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { renderGenericHtmlReport, type GenericBenchmarkEntry } from './reporting';

const reportRoot = resolve(process.cwd(), 'benchmark', 'reports');
const jsonPath = resolve(reportRoot, 'cone-intersection-benchmark.latest.json');
const mdPath = resolve(reportRoot, 'cone-intersection-benchmark.latest.md');

const BENCHMARK_DATASET_KEY = 'World_1M';
const BENCHMARK_YEAR_COUNT = 5;
const BENCHMARK_ANGULAR_PRECISION_DEG = 5;
const BENCHMARK_AZIMUTH_SAMPLE_COUNT = Math.max(3, Math.round(360 / BENCHMARK_ANGULAR_PRECISION_DEG));
const BENCHMARK_CONE_LENGTH_METERS = 400_000;
const BENCHMARK_SECTOR_COUNT = 4;
const BENCHMARK_NEIGHBOR_LIMIT = 64;
const CISELED_RIM_TOLERANCE_METERS = 150;

interface IntersectionBenchmarkInputs {
	readonly datasetKey: string;
	readonly cityCount: number;
	readonly edgeCount: number;
	readonly datasetYearCount: number;
	readonly testedYearCount: number;
	readonly testedYears: readonly number[];
	readonly angularPrecisionDeg: number;
	readonly azimuthSampleCount: number;
	readonly coneLengthMeters: number;
	readonly sectorCount: number;
	readonly neighborLimit: number;
	readonly shape: string;
}

interface IntersectionBenchmarkReport {
	readonly algorithm: string;
	readonly inputs: IntersectionBenchmarkInputs;
	readonly steps: readonly { name: string; durationMs: number }[];
	readonly perYear: readonly { year: number; durationMs: number }[];
	readonly maxCiseledRimError?: number;
	readonly averageYearDurationMs: number;
}

function uniqueStepNames(results: readonly IntersectionBenchmarkReport[]): string[] {
	const names: string[] = [];
	for (const result of results) {
		for (const step of result.steps) {
			if (!names.includes(step.name)) names.push(step.name);
		}
	}
	return names;
}

function formatDuration(value: number, fastest: number | null): string {
	const formatted = String(value);
	return fastest !== null && value === fastest ? `**${formatted}**` : formatted;
}

	function renderMarkdownReport(results: readonly IntersectionBenchmarkReport[]): string {
	const lines: string[] = ['# Cone Intersection Algorithm Benchmark', ''];
	lines.push('Neighbor limit range: 36 (1 neighbor per 10°) to 100+ (dense urban cluster). '
		+ 'Current benchmark uses 64 (neighbor per ~5.6°).', '');
	const first = results[0]?.inputs;
	if (first) {
		lines.push('## Inputs', '');
		lines.push('| Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape |');
		lines.push('| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |');
		lines.push(`| ${first.datasetKey} | ${first.cityCount} | ${first.edgeCount} | ${first.datasetYearCount} | ${first.testedYears.join(', ')} (${first.testedYearCount}) | ${first.angularPrecisionDeg}° | ${first.azimuthSampleCount} | ${first.coneLengthMeters} | ${first.sectorCount} | ${first.neighborLimit} | ${first.shape} |`);
	}

	lines.push('', '## Step Matrix', '');
	lines.push(`| Step | ${results.map((result) => result.algorithm).join(' | ')} |`);
	lines.push(`| --- | ${results.map(() => '---:').join(' | ')} |`);
	for (const stepName of uniqueStepNames(results)) {
		const values = results
			.map((result) => result.steps.find((step) => step.name === stepName)?.durationMs ?? null)
			.filter((value): value is number => value !== null);
		const fastest = values.length > 0 ? Math.min(...values) : null;
		lines.push(`| ${stepName} | ${results.map((result) => {
			const value = result.steps.find((step) => step.name === stepName)?.durationMs ?? null;
			return value === null ? 'n/a' : formatDuration(value, fastest);
		}).join(' | ')} |`);
	}
	lines.push('', 'Smallest duration per row is bold.', '');

	lines.push('## Summary', '');
	lines.push('| Algorithm | Total intersections (ms) | Avg/year (ms) | Max ciseled rim error (m) |');
	lines.push('| --- | ---: | ---: | ---: |');
	for (const result of results) {
		const total = result.steps.find((step) => step.name === 'intersections')?.durationMs ?? 0;
		lines.push(`| ${result.algorithm} | ${total} | ${result.averageYearDurationMs.toFixed(1)} | ${(result.maxCiseledRimError ?? 0).toFixed(3)} |`);
	}

	lines.push('', '## Per Year', '');
	lines.push(`| Year | ${results.map((result) => result.algorithm).join(' | ')} |`);
	lines.push(`| ---: | ${results.map(() => '---:').join(' | ')} |`);
	const years = first?.testedYears ?? [];
	for (const year of years) {
		const values = results
			.map((result) => result.perYear.find((entry) => entry.year === year)?.durationMs ?? null)
			.filter((value): value is number => value !== null);
		const fastest = values.length > 0 ? Math.min(...values) : null;
		lines.push(`| ${year} | ${results.map((result) => {
			const value = result.perYear.find((entry) => entry.year === year)?.durationMs ?? null;
			return value === null ? 'n/a' : formatDuration(value, fastest);
		}).join(' | ')} |`);
	}

	return lines.join('\n');
}

async function runIntersectionBenchmark(page: Page): Promise<IntersectionBenchmarkReport[]> {
	await page.goto('/app');
	const baseUrl = page.url();
	return page.evaluate(async ({ baseUrl, datasetKey, yearCount, azimuthSampleCount, coneLengthMeters, sectorCount, neighborLimit, angularPrecisionDeg }) => {
		const im = (path: string): Promise<any> => import(new URL(path, baseUrl).href);
		const { loadAppDataset } = await im('/src/lib/application/app/load-reduced-dataset.ts');
		const {
			computeStaticTownPrecomputeCpu,
			computeDynamicTownPrecomputeForYearCpu,
			computeRawConePrecomputeCpu,
		} = await im('/src/lib/domain/precompute/index.ts');
		const { runCpuConeIntersectionStage } = await im('/src/lib/compute/cpu/cone.ts');

		const addStepDuration = (steps: { name: string; durationMs: number }[], name: string, durationMs: number) => {
			const existing = steps.find((step) => step.name === name);
			if (existing) existing.durationMs += durationMs;
			else steps.push({ name, durationMs });
		};
		const maxAbsDiff = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
			const len = Math.min(a.length, b.length);
			let max = 0;
			for (let i = 0; i < len; i += 1) {
				const diff = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
				if (diff > max) max = diff;
			}
			return max;
		};

		const dataset = await loadAppDataset(datasetKey);
		const testedYears = dataset.yearValues.slice(Math.max(0, dataset.yearValues.length - yearCount));
		const inputs = {
			datasetKey: dataset.appDatasetKey,
			cityCount: dataset.cities.length,
			edgeCount: dataset.edges.length,
			datasetYearCount: dataset.yearValues.length,
			testedYearCount: testedYears.length,
			testedYears,
			angularPrecisionDeg,
			azimuthSampleCount,
			coneLengthMeters,
			sectorCount,
			neighborLimit,
			shape: 'road',
		};

		const setupSteps: { name: string; durationMs: number }[] = [];
		let startedAt = performance.now();
		const staticTown = computeStaticTownPrecomputeCpu(dataset, { sectorCount, neighborLimit });
		setupSteps.push({ name: 'static-precompute', durationMs: Math.round(performance.now() - startedAt) });

		const yearInputs = [];
		for (const year of testedYears) {
			startedAt = performance.now();
			const dynamicTown = computeDynamicTownPrecomputeForYearCpu(dataset, staticTown, year);
			addStepDuration(setupSteps, 'dynamic-precompute', Math.round(performance.now() - startedAt));
			startedAt = performance.now();
			const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
				shape: 'road',
				azimuthSampleCount,
				coneLengthMeters,
			});
			addStepDuration(setupSteps, 'raw-cones', Math.round(performance.now() - startedAt));
			yearInputs.push({ year, dynamicTown, rawCones });
		}

		const algorithms = ['oracle', 'symmetric-order', 'alpha-aware-order', 'alpha-aware-block-pruned'];
		const oracleByYear = new Map<number, any>();
		const results = [];

		for (const algorithm of algorithms) {
			const steps = setupSteps.map((step) => ({ ...step }));
			const perYear = [];
			let maxCiseledRimError = 0;
			for (const yearInput of yearInputs) {
				startedAt = performance.now();
				const output = runCpuConeIntersectionStage(
					staticTown,
					yearInput.rawCones,
					yearInput.dynamicTown,
					algorithm,
					{ includeDebugMetadata: algorithm === 'oracle' },
				);
				const durationMs = Math.round(performance.now() - startedAt);
				addStepDuration(steps, 'intersections', durationMs);
				perYear.push({ year: yearInput.year, durationMs });
				if (algorithm === 'oracle') {
					oracleByYear.set(yearInput.year, output);
				} else {
					const oracle = oracleByYear.get(yearInput.year);
					if (!oracle) throw new Error(`Missing oracle output for year ${yearInput.year}`);
					maxCiseledRimError = Math.max(
						maxCiseledRimError,
						maxAbsDiff(oracle.ciseledConeRimEcef, output.ciseledConeRimEcef),
					);
				}
			}
			const totalIntersections = steps.find((step) => step.name === 'intersections')?.durationMs ?? 0;
			results.push({
				algorithm,
				inputs,
				steps,
				perYear,
				maxCiseledRimError,
				averageYearDurationMs: totalIntersections / Math.max(perYear.length, 1),
			});
		}

		return results;
	}, {
		baseUrl,
		datasetKey: BENCHMARK_DATASET_KEY,
		yearCount: BENCHMARK_YEAR_COUNT,
		azimuthSampleCount: BENCHMARK_AZIMUTH_SAMPLE_COUNT,
		coneLengthMeters: BENCHMARK_CONE_LENGTH_METERS,
		sectorCount: BENCHMARK_SECTOR_COUNT,
		neighborLimit: BENCHMARK_NEIGHBOR_LIMIT,
		angularPrecisionDeg: BENCHMARK_ANGULAR_PRECISION_DEG,
	});
}

test.describe.configure({ mode: 'serial' });

test('benchmarks cone intersection algorithms', async ({ page }) => {
	test.setTimeout(240_000);
	const results = await runIntersectionBenchmark(page);

	mkdirSync(reportRoot, { recursive: true });
	writeFileSync(jsonPath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
	writeFileSync(mdPath, `${renderMarkdownReport(results)}\n`, 'utf8');

	const htmlPath = resolve(reportRoot, 'cone-intersection-benchmark.latest.html');
	const algAccent: Record<string, string> = { oracle: '#f2c97d', symmetric: '#88d6d2', alphaAware: '#8fa2ff', blockPruned: '#c084fc' };
	const htmlEntries: GenericBenchmarkEntry[] = results.map((r) => ({
		profile: r.algorithm,
		profileLabel: r.algorithm,
		accent: algAccent[r.algorithm] ?? '#88d6d2',
		steps: r.steps,
		datasetKey: r.inputs.datasetKey,
		cityCount: r.inputs.cityCount,
		edgeCount: r.inputs.edgeCount,
		yearCount: r.inputs.testedYearCount,
	}));
	writeFileSync(htmlPath, `${renderGenericHtmlReport('Cone Intersection Benchmark', 'Comparison of intersection algorithms (oracle, symmetric-order, alpha-aware-order, alpha-aware-block-pruned) on CPU.', htmlEntries, new Date().toISOString())}\n`, 'utf8');

	expect(results).toHaveLength(4);
	for (const result of results) {
		expect(result.inputs.testedYearCount).toBeGreaterThanOrEqual(BENCHMARK_YEAR_COUNT);
		expect(result.steps.find((step) => step.name === 'intersections')?.durationMs ?? 0).toBeGreaterThan(0);
		if (result.algorithm !== 'oracle') {
			expect(result.maxCiseledRimError ?? Number.POSITIVE_INFINITY).toBeLessThan(CISELED_RIM_TOLERANCE_METERS);
		}
	}
});
