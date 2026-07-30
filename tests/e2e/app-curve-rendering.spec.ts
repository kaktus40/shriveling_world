import { expect, test, type Page } from '@playwright/test';

async function loadReducedDataset(page: Page): Promise<void> {
	page.on('console', (message) => {
		console.log(`[page:${message.type()}] ${message.text()}`);
	});
	page.on('pageerror', (error) => {
		console.log(`[pageerror] ${error.message}`);
	});
	await page.goto('/app');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 15_000,
	});
	await page.evaluate(() => {
		const hooks = (window as any).__appTestHooks;
		hooks?.setLoadedDataset({
			appDatasetKey: 'SmokeWarmup',
			datasetKey: 'SmokeWarmup',
			cities: [
				{ cityIndex: 0, code: '1', name: 'A', latitudeRadians: 0, longitudeRadians: 0 },
				{ cityIndex: 1, code: '2', name: 'B', latitudeRadians: 0.1, longitudeRadians: 0.1 },
				{ cityIndex: 2, code: '3', name: 'C', latitudeRadians: 0.2, longitudeRadians: 0.2 },
			],
			edges: [],
			yearValues: [2000, 2001],
			cityIndexByCode: new Map([['1', 0], ['2', 1], ['3', 2]]),
			cityLonLatRadians: new Float32Array([0, 0, 0.1, 0.1, 0.2, 0.2]),
			countryGeometries: [],
			countryCount: 0,
			countryGeojson: { type: 'FeatureCollection', features: [] },
			countryContourBuffer: new Float32Array(0),
			countryContourNVectorBuffer: new Float32Array(0),
			countryContourOffsets: new Int32Array(0),
			countryContourSizes: new Int32Array(0),
			cityContourIndexes: new Int32Array([0, 0, 0]),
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
	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: SmokeWarmup', { timeout: 15_000 });
}

test('curves replay on tessellation and projection changes, then reset on dataset reload', async ({ page }) => {
	await loadReducedDataset(page);

	await page.locator('button[aria-label="Curves"]').dispatchEvent('click');
	const viewport = page.getByTestId('babylon-viewport');
	const pointsSlider = page.getByTestId('curve-points-slider');
	await expect(pointsSlider).toBeVisible();
	await expect
		.poll(async () => Number((await viewport.getAttribute('data-curve-replay-count')) ?? '0'), { timeout: 60_000 })
		.toBeGreaterThan(0);

	const signatureBefore = (await viewport.getAttribute('data-curve-buffer-signature')) ?? '';
	const replayBefore = Number((await viewport.getAttribute('data-curve-replay-count')) ?? '0');

	await pointsSlider.evaluate((element) => {
		const input = element as HTMLInputElement;
		input.value = '120';
		input.dispatchEvent(new Event('input', { bubbles: true }));
	});

	await expect
		.poll(async () => Number((await viewport.getAttribute('data-curve-replay-count')) ?? '0'), { timeout: 30_000 })
		.toBeGreaterThan(replayBefore);
	await expect
		.poll(async () => (await viewport.getAttribute('data-curve-buffer-signature')) ?? '', { timeout: 30_000 })
		.not.toBe(signatureBefore);

	const projectionSignature = (await viewport.getAttribute('data-curve-buffer-signature')) ?? '';
	await page.getByTestId('projection-start-select').selectOption('Mercator');
	await page.getByTestId('projection-end-select').selectOption('Winkel');

	await expect
		.poll(async () => (await viewport.getAttribute('data-curve-buffer-signature')) ?? '', { timeout: 30_000 })
		.not.toBe(projectionSignature);

	const resetSignature = (await viewport.getAttribute('data-curve-buffer-signature')) ?? '';
	await page.evaluate(() => {
		const hooks = (window as any).__appTestHooks;
		hooks?.setLoadedDataset({
			appDatasetKey: 'SmokeWarmup',
			datasetKey: 'SmokeWarmup',
			cities: [
				{ cityIndex: 0, code: '1', name: 'A', latitudeRadians: 0, longitudeRadians: 0 },
				{ cityIndex: 1, code: '2', name: 'B', latitudeRadians: 0.1, longitudeRadians: 0.1 },
				{ cityIndex: 2, code: '3', name: 'C', latitudeRadians: 0.2, longitudeRadians: 0.2 },
			],
			edges: [],
			yearValues: [2000, 2001],
			cityIndexByCode: new Map([['1', 0], ['2', 1], ['3', 2]]),
			cityLonLatRadians: new Float32Array([0, 0, 0.1, 0.1, 0.2, 0.2]),
			countryGeometries: [],
			countryCount: 0,
			countryGeojson: { type: 'FeatureCollection', features: [] },
			countryContourBuffer: new Float32Array(0),
			countryContourNVectorBuffer: new Float32Array(0),
			countryContourOffsets: new Int32Array(0),
			countryContourSizes: new Int32Array(0),
			cityContourIndexes: new Int32Array([0, 0, 0]),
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

	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: SmokeWarmup', {
		timeout: 15_000,
	});
	await expect
		.poll(async () => (await viewport.getAttribute('data-curve-buffer-signature')) ?? '', { timeout: 30_000 })
		.not.toBe(resetSignature);
});
