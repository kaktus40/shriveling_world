import { expect, test } from '@playwright/test';

test('year warmup indicator follows year changes', async ({ page }) => {
	page.on('console', (message) => {
		console.log(`[page:${message.type()}] ${message.text()}`);
	});
	await page.goto('/app');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', { timeout: 15_000 });

	await page.evaluate(() => {
		const hooks = (window as any).__appTestHooks;
		hooks?.setLoadedDataset({
			appDatasetKey: 'SmokeWarmup',
			datasetKey: 'SmokeWarmup',
			cities: [
				{ cityIndex: 0, code: '1', name: 'A', latitudeRadians: 0, longitudeRadians: 0 },
				{ cityIndex: 1, code: '2', name: 'B', latitudeRadians: 0.1, longitudeRadians: 0.1 },
			],
			edges: [],
			yearValues: [2000, 2001],
			cityIndexByCode: new Map([['1', 0], ['2', 1]]),
			cityLonLatRadians: new Float32Array([0, 0, 0.1, 0.1]),
			countryGeometries: [],
			countryCount: 0,
			countryGeojson: { type: 'FeatureCollection', features: [] },
			countryContourBuffer: new Float32Array(0),
			countryContourNVectorBuffer: new Float32Array(0),
			countryContourOffsets: new Int32Array(0),
			countryContourSizes: new Int32Array(0),
			cityContourIndexes: new Int32Array([0, 0]),
			scientificTimeline: {
				span: { begin: 2000, end: 2001 },
				years: [2000, 2001],
				yearlyData: new Map([
					[2000, { year: 2000, maxSpeed: 1, modeSpeeds: new Map(), modeAlphas: new Map(), terrestrialMinAlpha: 0.1, roadAlpha: 0.2 }],
					[2001, { year: 2001, maxSpeed: 1, modeSpeeds: new Map(), modeAlphas: new Map(), terrestrialMinAlpha: 0.1, roadAlpha: 0.3 }],
				]),
				diagnostics: [],
			},
		});
	});

	await expect(page.getByTestId('year-slider')).toBeVisible();
	await page.evaluate(() => {
		const hooks = (window as any).__appTestHooks;
		hooks?.setWarmingYear(2001);
	});

	await expect(page.getByTestId('year-warming')).toBeVisible({ timeout: 15_000 });
	await page.evaluate(() => {
		const hooks = (window as any).__appTestHooks;
		hooks?.setWarmingYear(null);
	});
	await expect(page.getByTestId('year-warming')).toBeHidden({ timeout: 15_000 });
});
