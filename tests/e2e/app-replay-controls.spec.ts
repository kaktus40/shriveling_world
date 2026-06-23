import { expect, test, type Page } from '@playwright/test';

async function loadReducedDataset(page: Page): Promise<void> {
	await page.goto('/app');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 15_000,
	});
	await page.getByTestId('load-reduced-dataset').click();

	const summaryModal = page.getByTestId('dataset-summary-modal');
	if (await summaryModal.count()) {
		await summaryModal.getByRole('button', { name: 'Continue' }).click();
	}

	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: demo-reduced', {
		timeout: 15_000,
	});
	await expect(page.getByTestId('babylon-viewport')).toContainText('Cities injected: 2', {
		timeout: 15_000,
	});
}

test('changes year without rebuilding the dataset shell', async ({ page }) => {
	await loadReducedDataset(page);

	await page.getByTestId('year-select').selectOption('2025');

	await expect(page.getByTestId('babylon-viewport')).toContainText('Year: 2025');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: demo-reduced');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Cities injected: 2');
	await expect(page.getByTestId('dataset-loading-modal')).toHaveCount(0);
});

test('changes projection without reopening the loading flow', async ({ page }) => {
	await loadReducedDataset(page);

	await page.getByTestId('projection-select').selectOption('cartographic');

	await expect(page.getByTestId('babylon-viewport')).toContainText('Projection: cartographic');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Cities injected: 2');
	await expect(page.getByTestId('dataset-loading-modal')).toHaveCount(0);
});

test('switches compute profile while keeping the scene alive', async ({ page }) => {
	await loadReducedDataset(page);

	await page.getByTestId('profile-webgpu').click();

	await expect(page.getByTestId('profile-webgpu')).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByTestId('profile-webgl2')).toHaveAttribute('aria-pressed', 'false');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Profile: webgpu');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Cities injected: 2');
});
