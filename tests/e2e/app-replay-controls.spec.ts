import { expect, test, type Page } from '@playwright/test';

async function loadReducedDataset(page: Page): Promise<void> {
	await page.goto('/app');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 15_000,
	});
	await page.getByTestId('launch-panel-toggle').click();
	await page.getByTestId('load-dataset-confirm').click();

	const summaryModal = page.getByTestId('dataset-summary-modal');
	await expect(summaryModal).toBeVisible({ timeout: 15_000 });
	await summaryModal.getByRole('button', { name: 'Continue' }).click();
	await expect(summaryModal).toBeHidden();

	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: demo-reduced', {
		timeout: 15_000,
	});
	await expect(page.getByTestId('babylon-viewport')).toContainText('Cities injected: 2', {
		timeout: 15_000,
	});
}

test('changes year without rebuilding the dataset shell', async ({ page }) => {
	await loadReducedDataset(page);

	await page
		.getByTestId('year-slider')
		.evaluate((element) => {
			const input = element as HTMLInputElement;
			input.value = input.max;
			input.dispatchEvent(new Event('input', { bubbles: true }));
		});

	await expect(page.getByTestId('babylon-viewport')).toContainText('Year: 2025');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: demo-reduced');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Cities injected: 2');
	await expect(page.getByTestId('dataset-loading-modal')).toHaveCount(0);
});

test('changes projection without reopening the loading flow', async ({ page }) => {
	await loadReducedDataset(page);

	await page.getByTestId('projection-start-select').selectOption('Mercator');
	await page.getByTestId('projection-end-select').selectOption('Winkel');
	await page.getByTestId('projection-percent-slider').evaluate((element) => {
		const input = element as HTMLInputElement;
		input.value = '60';
		input.dispatchEvent(new Event('input', { bubbles: true }));
	});

	await expect(page.getByTestId('projection-start-setting-referenceLongitudeRadians')).toBeVisible();
	await expect(page.getByTestId('projection-start-setting-referenceHeightMeters')).toBeVisible();
	await expect(page.getByTestId('projection-start-setting-zCoefficient')).toBeVisible();
	await expect(page.getByTestId('projection-start-setting-standardParallel1Radians')).toHaveCount(0);
	await expect(page.getByTestId('projection-end-setting-referenceLatitudeRadians')).toBeVisible();
	await expect(page.getByTestId('projection-end-setting-standardParallel1Radians')).toHaveCount(0);
	await expect(page.getByTestId('babylon-viewport')).toContainText('Mercator → Winkel Tripel at 40%');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Projection: Mercator → Winkel Tripel at 40%');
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
