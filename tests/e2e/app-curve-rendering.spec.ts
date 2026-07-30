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
	await page.getByTestId('launch-panel-toggle').click();
	await page.evaluate(() => {
		(window as any).__appEvents?.selectDataset('World_1M');
	});
	await page.getByTestId('load-dataset-confirm').click();
	await page.locator('[data-testid="dataset-summary-modal"]').waitFor({ state: 'detached', timeout: 60_000 });
	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: World_1M', {
		timeout: 60_000,
	});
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
	await page.getByTestId('launch-panel-toggle').click();
	await page.getByTestId('load-dataset-confirm').click();

	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: World_1M', {
		timeout: 15_000,
	});
	await expect
		.poll(async () => (await viewport.getAttribute('data-curve-buffer-signature')) ?? '', { timeout: 30_000 })
		.not.toBe(resetSignature);
});
