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
		timeout: 30_000,
	});
}

async function extractRenderedCityCount(page: Page): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute('data-rendered-city-count')) ?? '0');
}

async function extractConeDescriptorCount(page: Page): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute('data-cone-descriptor-count')) ?? '0');
}

test('city artifacts stay visible when cones are hidden', async ({ page }) => {
	await loadReducedDataset(page);

	await expect(page.getByTestId('babylon-viewport')).toContainText('Cones layer: yes', { timeout: 15_000 });
	await page.getByRole('button', { name: 'Cones' }).click();
	await expect(page.locator('section[aria-label="Cone settings"]')).toBeVisible();
	await expect
		.poll(async () => extractRenderedCityCount(page), { timeout: 30_000 })
		.toBeGreaterThan(0);
	await expect
		.poll(async () => extractConeDescriptorCount(page), { timeout: 30_000 })
		.toBeGreaterThan(0);

	await page.getByTestId('cone-visibility-toggle').click();
	await expect(page.getByTestId('cone-visibility-toggle')).toHaveAttribute('aria-pressed', 'false');

	await expect
		.poll(async () => extractConeDescriptorCount(page), { timeout: 30_000 })
		.toBeGreaterThan(0);
	await expect
		.poll(async () => extractRenderedCityCount(page), { timeout: 30_000 })
		.toBeGreaterThan(0);
});
