import { expect, test } from '@playwright/test';

test('loads the world dataset and renders Babylon city artifacts', async ({ page }) => {
	await page.goto('/app');

	await expect(page.getByTestId('launch-panel-toggle')).toBeVisible();
	await expect(page.getByTestId('dataset-loading-modal')).toHaveCount(0);
	await expect(page.getByTestId('dataset-summary-modal')).toHaveCount(0);
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 15_000,
	});
	await expect(page.getByTestId('babylon-viewport')).toContainText('No dataset loaded yet.');

	await page.getByTestId('launch-panel-toggle').click();
	await page.getByRole('button', { name: 'World_1M', exact: true }).click();
	await page.getByTestId('load-dataset-confirm').click();

	const loadingModal = page.getByTestId('dataset-loading-modal');
	await expect(loadingModal).toBeVisible({ timeout: 30_000 });
	await expect(loadingModal).toBeHidden({ timeout: 120_000 });

	const summaryModal = page.getByTestId('dataset-summary-modal');
	await expect(summaryModal).toBeVisible({ timeout: 30_000 });
	const cityCount = Number(await summaryModal.locator('.grid div').nth(1).locator('strong').textContent());
	expect(cityCount).toBeGreaterThan(0);
	await summaryModal.getByRole('button', { name: 'Continue' }).click();
	await expect(summaryModal).toBeHidden();

	const viewport = page.getByTestId('babylon-viewport');
	await expect(viewport).toContainText('Dataset: World_1M', { timeout: 15_000 });
	await expect(viewport).toContainText('Scene ready: yes', { timeout: 15_000 });
	await expect(viewport).toContainText(`Cities injected: ${cityCount}`, { timeout: 15_000 });

	await page.getByLabel('Dataset status').click();
	await expect(page.getByRole('region', { name: 'Loaded dataset status' })).toContainText('Countries');
	await expect(page.getByRole('region', { name: 'Loaded dataset status' })).toContainText(String(cityCount));
	await expect(viewport).toContainText('Countries layer: yes', { timeout: 15_000 });
	await expect(viewport).toContainText('Globe 3D → Globe 3D at 100%');

	await page.getByRole('button', { name: 'Close dataset status', exact: true }).click();
	await page.getByRole('button', { name: 'Prepared cities', exact: true }).click({ force: true });
	const cityPreview = page.getByRole('region', { name: 'Prepared cities' });
	await expect(cityPreview).toBeVisible();
	await expect(cityPreview).toContainText('Amsterdam');
	await expect(cityPreview).toContainText('Bruxelles-Brussel');
	await expect(page.getByTestId('babylon-canvas')).toBeVisible();
});
