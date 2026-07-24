import { expect, test, type Page } from '@playwright/test';

async function loadDataset(page: Page, datasetName: string): Promise<void> {
	await page.getByTestId('launch-panel-toggle').click();
	await page.getByRole('button', { name: datasetName, exact: true }).click();
	await page.getByTestId('load-dataset-confirm').click();

	const loadingModal = page.getByTestId('dataset-loading-modal');
	await expect(loadingModal).toBeVisible({ timeout: 30_000 });
	await expect(loadingModal).toBeHidden({ timeout: 120_000 });

	const summaryModal = page.getByTestId('dataset-summary-modal');
	await expect(summaryModal).toBeVisible({ timeout: 30_000 });
	await summaryModal.getByRole('button', { name: 'Continue' }).click();
	await expect(summaryModal).toBeHidden();

	await expect(page.getByTestId('babylon-viewport')).toContainText(`Dataset: ${datasetName}`, {
		timeout: 30_000,
	});
}

async function readCount(page: Page, name: string): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute(name)) ?? '0');
}

test('dataset switch resets persistent layer runtimes', async ({ page }) => {
	await page.goto('/app');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 15_000,
	});

	await loadDataset(page, 'Japan');

	const viewport = page.getByTestId('babylon-viewport');
	await page.getByRole('button', { name: 'Curves' }).click();
	await page.getByRole('button', { name: 'Cones' }).click();
	await expect(viewport).toContainText('Cones layer: yes', { timeout: 15_000 });

	const coneDescriptorBefore = Number((await viewport.getAttribute('data-cone-descriptor-count')) ?? '0');
	const curveSignatureBefore = (await viewport.getAttribute('data-curve-buffer-signature')) ?? '';

	await page.getByTestId('projection-start-select').selectOption('Mercator');
	await page.getByTestId('projection-end-select').selectOption('Winkel');

	await expect
		.poll(async () => readCount(page, 'data-cone-replay-count'), { timeout: 30_000 })
		.toBeGreaterThan(0);
	await expect
		.poll(async () => readCount(page, 'data-curve-replay-count'), { timeout: 30_000 })
		.toBeGreaterThan(0);

	await loadDataset(page, 'World_1M');

	await expect(viewport).toContainText('Dataset: World_1M', { timeout: 30_000 });
	await expect((await viewport.getAttribute('data-cone-descriptor-count')) ?? '').not.toBe(String(coneDescriptorBefore));
	await expect((await viewport.getAttribute('data-curve-buffer-signature')) ?? '').not.toBe(curveSignatureBefore);

	expect(Number((await viewport.getAttribute('data-cone-descriptor-count')) ?? '0')).toBeGreaterThan(0);
	expect(Number((await viewport.getAttribute('data-cone-replay-count')) ?? '0')).toBeGreaterThan(0);
	expect(Number((await viewport.getAttribute('data-curve-replay-count')) ?? '0')).toBeGreaterThan(0);
});
