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

test('replays curve meshes when points-per-curve changes', async ({ page }) => {
	await loadReducedDataset(page);

	await page.getByRole('button', { name: 'Curves' }).click();
	const pointsSlider = page.getByTestId('curve-points-slider');
	await expect(pointsSlider).toBeVisible();

	const replayBefore = Number((await page.getByTestId('babylon-viewport').getAttribute('data-curve-replay-count')) ?? '0');
	await pointsSlider.evaluate((element) => {
		const input = element as HTMLInputElement;
		input.value = '120';
		input.dispatchEvent(new Event('input', { bubbles: true }));
	});

	await expect
		.poll(async () => Number((await page.getByTestId('babylon-viewport').getAttribute('data-curve-replay-count')) ?? '0'), { timeout: 30_000 })
		.toBeGreaterThan(replayBefore);
	await expect(page.getByTestId('babylon-viewport')).toContainText('Rendering');
});
