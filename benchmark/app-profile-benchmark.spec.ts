import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { expect, test, type Page } from '@playwright/test';
import {
	type BenchmarkStep,
	type ProfileBenchmarkInputs,
	type ProfileBenchmarkReport,
	type ProfileName,
	renderHtmlReport,
	renderMarkdownReport,
} from './reporting';

const reportRoot = resolve(process.cwd(), 'benchmark', 'reports');
const latestJsonPath = resolve(reportRoot, 'app-profile-benchmark.latest.json');
const latestMarkdownPath = resolve(reportRoot, 'app-profile-benchmark.latest.md');
const latestHtmlPath = resolve(reportRoot, 'app-profile-benchmark.latest.html');
const benchmarkDatasetKey = 'World_1M';
const benchmarkYearReplayCount = 5;

async function readBenchmarkInputs(
	page: Page,
	datasetKey: string,
	testedYears: readonly number[],
): Promise<ProfileBenchmarkInputs> {
	const baseUrl = page.url();
	return page.evaluate(async ({ baseUrl, datasetKey, testedYears }) => {
		const importModule = (path: string): Promise<any> => import(new URL(path, baseUrl).href);
		const { loadAppDataset } = await importModule('/src/lib/application/app/load-reduced-dataset.ts');
		const dataset = await loadAppDataset(datasetKey);
		return {
			datasetKey: dataset.appDatasetKey,
			cityCount: dataset.cities.length,
			edgeCount: dataset.edges.length,
			countryCount: dataset.countryGeometries.length,
			datasetYearCount: dataset.yearValues.length,
			testedYearCount: testedYears.length,
			testedYears,
			angularPrecisionDeg: null,
		};
	}, { baseUrl, datasetKey, testedYears: [...testedYears] });
}

async function ensureSceneReady(page: Page): Promise<void> {
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 20_000,
	});
}

async function dismissSummaryModalIfPresent(page: Page): Promise<void> {
	const summaryModal = page.getByTestId('dataset-summary-modal');
	if ((await summaryModal.count()) === 0) {
		return;
	}
	await summaryModal.getByRole('button', { name: 'Continue' }).click();
	await expect(summaryModal).toBeHidden();
}

async function openLaunchPanel(page: Page): Promise<void> {
	const launchRegion = page.locator('section[aria-label="Dataset launch"]');
	if (await launchRegion.isVisible().catch(() => false)) {
		return;
	}
	const toggle = page.getByTestId('launch-panel-toggle');
	await expect(toggle).toBeVisible({ timeout: 40_000 });
	await toggle.click();
	await expect(launchRegion).toBeVisible();
}

async function readSelectedYear(page: Page): Promise<number | null> {
	const selectedLabel = await page.locator('section[aria-label="Year control"] .summary > span').first().textContent();
	const parsed = Number.parseInt(selectedLabel?.trim() ?? '', 10);
	return Number.isFinite(parsed) ? parsed : null;
}

async function selectProfile(page: Page, profile: ProfileName): Promise<void> {
	await openLaunchPanel(page);
	const profileButton = page.getByRole('button', { name: profile === 'webgpu' ? 'WebGPU' : 'WebGL2', exact: true });
	await profileButton.click();
	await expect(profileButton).toHaveClass(/active/);
}

async function loadBenchmarkDataset(page: Page, datasetKey: string): Promise<void> {
	const viewport = page.getByTestId('babylon-viewport');
	await openLaunchPanel(page);
	await page.getByRole('button', { name: datasetKey, exact: true }).click();
	await page.getByTestId('load-dataset-confirm').click();
	await expect(viewport).toContainText(`Dataset: ${datasetKey}`, { timeout: 40_000 });
	await expect(viewport).toContainText('Cities injected:', { timeout: 40_000 });
	await dismissSummaryModalIfPresent(page);
}

async function measureStep(page: Page, name: string, action: () => Promise<void>): Promise<BenchmarkStep> {
	const startedAt = performance.now();
	await action();
	return {
		name,
		durationMs: Math.round(performance.now() - startedAt),
	};
}

async function benchmarkProfile(page: Page, profile: ProfileName): Promise<ProfileBenchmarkReport> {
	await page.goto('/app');
	await ensureSceneReady(page);

	if (profile !== 'webgl2') {
		await selectProfile(page, profile);
	}

	const steps: BenchmarkStep[] = [];
	steps.push(
		await measureStep(page, 'dataset-load', async () => {
			await loadBenchmarkDataset(page, benchmarkDatasetKey);
		}),
	);

	const viewport = page.getByTestId('babylon-viewport');
	const yearRail = page.locator('section[aria-label="Year control"] input[type="range"]');
	const testedYears: number[] = [];
	steps.push(
		await measureStep(page, 'year-replay', async () => {
			for (let replayIndex = 0; replayIndex < benchmarkYearReplayCount; replayIndex += 1) {
				const replayBeforeYear = Number((await viewport.getAttribute('data-country-replay-count')) ?? '0');
				const currentValue = Number(await yearRail.inputValue());
				const maxValue = Number((await yearRail.getAttribute('max')) ?? '0');
				const minValue = Number((await yearRail.getAttribute('min')) ?? '0');
				const nextValue = currentValue >= maxValue ? minValue : currentValue + 1;
				await yearRail.evaluate((element, nextValueValue) => {
					const input = element as HTMLInputElement;
					input.value = String(nextValueValue);
					input.dispatchEvent(new Event('input', { bubbles: true }));
				}, nextValue);
				await expect(viewport).toContainText('Year:', { timeout: 40_000 });
				await expect
					.poll(async () => Number((await viewport.getAttribute('data-country-replay-count')) ?? '0'))
					.toBeGreaterThan(replayBeforeYear);
				const selectedYear = await readSelectedYear(page);
				if (selectedYear !== null) testedYears.push(selectedYear);
			}
		}),
	);
	const targetYear = await readSelectedYear(page);

	const replayBeforeProjection = Number((await viewport.getAttribute('data-country-replay-count')) ?? '0');
	steps.push(
		await measureStep(page, 'projection-replay', async () => {
			const projectionStart = page.getByTestId('projection-start-select');
			const projectionEnd = page.getByTestId('projection-end-select');
			const projectionPercent = page.getByTestId('projection-percent-slider');
			const currentStart = await projectionStart.inputValue();
			const currentEnd = await projectionEnd.inputValue();
			const currentPercent = Number(await projectionPercent.inputValue());
			const nextStart = currentStart === 'equirectangular' ? 'Mercator' : 'equirectangular';
			const nextEnd = currentEnd === 'Winkel' ? 'Eckert' : 'Winkel';
			const nextPercent = currentPercent === 25 ? 75 : 25;
			await projectionStart.selectOption(nextStart);
			await projectionEnd.selectOption(nextEnd);
			await projectionPercent.evaluate((element, value) => {
				const input = element as HTMLInputElement;
				input.value = String(value);
				input.dispatchEvent(new Event('input', { bubbles: true }));
			}, nextPercent);
			await expect
				.poll(async () => Number((await viewport.getAttribute('data-country-replay-count')) ?? '0'))
				.toBeGreaterThan(replayBeforeProjection);
		}),
	);

	const inputs = await readBenchmarkInputs(page, benchmarkDatasetKey, testedYears);

	return {
		profile,
		steps,
		datasetKey: benchmarkDatasetKey,
		inputs,
		year: targetYear,
		projection: 'Mercator → Winkel Tripel at 40%',
		countryReplayCount: Number((await viewport.getAttribute('data-country-replay-count')) ?? '0'),
	};
}

async function benchmarkCpuOracle(page: Page): Promise<ProfileBenchmarkReport> {
	await page.goto('/app');
	const baseUrl = page.url();
	const result = await page.evaluate(async ({ baseUrl }) => {
		const importModule = (path: string): Promise<any> => import(new URL(path, baseUrl).href);

		const { loadAppDataset } = await importModule('/src/lib/application/app/load-reduced-dataset.ts');
		const { APP_DEFAULT_PROJECTION_SETTINGS } = await importModule('/src/lib/application/app/projection.ts');
		const { computeFinalCountriesCpu } = await importModule('/src/lib/domain/precompute/cpu/final-countries-cpu.ts');

		const steps: BenchmarkStep[] = [];

		const loadStartedAt = performance.now();
		const dataset = await loadAppDataset('World_1M');
		steps.push({
			name: 'dataset-load',
			durationMs: Math.round(performance.now() - loadStartedAt),
		});

		const finalStartedAt = performance.now();
		const finalCountries = computeFinalCountriesCpu(
			dataset.countryGeometries,
			'none',
			'none',
			100,
			APP_DEFAULT_PROJECTION_SETTINGS,
			APP_DEFAULT_PROJECTION_SETTINGS,
			5,
			dataset.appDatasetKey,
		);
		steps.push({
			name: 'country-finalization',
			durationMs: Math.round(performance.now() - finalStartedAt),
		});

		return {
			datasetKey: dataset.appDatasetKey,
			inputs: {
				datasetKey: dataset.appDatasetKey,
				cityCount: dataset.cities.length,
				edgeCount: dataset.edges.length,
				countryCount: dataset.countryGeometries.length,
				datasetYearCount: dataset.yearValues.length,
				testedYearCount: 0,
				testedYears: [],
				angularPrecisionDeg: null,
			},
			steps,
		};
	}, { baseUrl });

	return {
		profile: 'cpu',
		steps: result.steps,
		datasetKey: result.datasetKey,
		inputs: result.inputs,
		year: null,
		projection: 'CPU oracle',
		countryReplayCount: null,
		notes: 'Browser-side CPU oracle benchmark, not a UI profile.',
	};
}

test.describe.configure({ mode: 'serial' });

test('benchmarks app profile replay timings and writes a report', async ({ page }) => {
	test.setTimeout(180_000);
	const results: ProfileBenchmarkReport[] = [];
	results.push(await benchmarkCpuOracle(page));
	results.push(await benchmarkProfile(page, 'webgl2'));
	results.push(await benchmarkProfile(page, 'webgpu'));

	mkdirSync(reportRoot, { recursive: true });
	writeFileSync(latestJsonPath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
	const generatedAtIso = new Date().toISOString();
	writeFileSync(latestMarkdownPath, `${renderMarkdownReport(results, generatedAtIso)}\n`, 'utf8');
	writeFileSync(latestHtmlPath, `${renderHtmlReport(results, generatedAtIso)}\n`, 'utf8');

	expect(results).toHaveLength(3);
	for (const result of results) {
		expect(result.steps.length).toBeGreaterThanOrEqual(2);
		expect(result.countryReplayCount ?? 0).toBeGreaterThanOrEqual(0);
	}
});
