import { expect, test, type Page } from '@playwright/test';

async function loadReducedDataset(page: Page): Promise<void> {
	await page.goto('/app');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 15_000,
	});
	await page.getByTestId('launch-panel-toggle').click();
	await page.getByRole('button', { name: 'World_1M', exact: true }).click();
	await page.getByTestId('load-dataset-confirm').click();

	const loadingModal = page.getByTestId('dataset-loading-modal');
	await expect(loadingModal).toBeVisible({ timeout: 30_000 });
	await expect(loadingModal).toBeHidden({ timeout: 120_000 });

	const summaryModal = page.getByTestId('dataset-summary-modal');
	await expect(summaryModal).toBeVisible({ timeout: 30_000 });
	await summaryModal.getByRole('button', { name: 'Continue' }).click();
	await expect(summaryModal).toBeHidden();

	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: World_1M', {
		timeout: 15_000,
	});
}

test('curves replay on tessellation and projection changes, then reset on dataset reload', async ({ page }) => {
	await loadReducedDataset(page);

	await page.getByRole('button', { name: 'Curves' }).click();
	const viewport = page.getByTestId('babylon-viewport');
	const pointsSlider = page.getByTestId('curve-points-slider');
	await expect(pointsSlider).toBeVisible();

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

	const summaryModal = page.getByTestId('dataset-summary-modal');
	await expect(summaryModal).toBeVisible({ timeout: 30_000 });
	await summaryModal.getByRole('button', { name: 'Continue' }).click();
	await expect(summaryModal).toBeHidden();

	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: World_1M', {
		timeout: 15_000,
	});
	await expect
		.poll(async () => (await viewport.getAttribute('data-curve-buffer-signature')) ?? '', { timeout: 30_000 })
		.not.toBe(resetSignature);
});
