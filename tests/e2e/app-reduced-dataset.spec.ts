import { expect, test } from '@playwright/test';

test('loads the reduced dataset and renders Babylon city artifacts', async ({ page }) => {
	await page.goto('/app');

	await expect(page.getByTestId('launch-panel-toggle')).toBeVisible();
	await expect(page.getByTestId('dataset-loading-modal')).toHaveCount(0);
	await expect(page.getByTestId('dataset-summary-modal')).toHaveCount(0);
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 15_000,
	});
	await expect(page.getByTestId('babylon-viewport')).toContainText('No dataset loaded yet.');

	await page.getByTestId('launch-panel-toggle').click();
	await page.getByTestId('load-dataset-confirm').click();

	const viewport = page.getByTestId('babylon-viewport');
	await expect(viewport).toContainText('Dataset: demo-reduced', { timeout: 15_000 });
	await expect(viewport).toContainText('Scene ready: yes', { timeout: 15_000 });
	await expect(viewport).toContainText('Cities injected: 2', { timeout: 15_000 });

	const summaryModal = page.getByTestId('dataset-summary-modal');
	await expect(summaryModal).toBeVisible({ timeout: 15_000 });
	await summaryModal.getByRole('button', { name: 'Continue' }).click();
	await expect(summaryModal).toBeHidden();

	await page.getByLabel('Dataset status').click();
	await expect(page.getByRole('region', { name: 'Loaded dataset status' })).toContainText('Countries');
	await expect(page.getByRole('region', { name: 'Loaded dataset status' })).toContainText('2');
	await expect(viewport).toContainText('Countries layer: yes', { timeout: 15_000 });
	await expect(viewport).toContainText('Globe 3D → Globe 3D at 100%');

	await page.getByLabel('Prepared cities').click();
	await expect(page.getByRole('region', { name: 'City preview' })).toContainText('Amsterdam');
	await expect(page.getByRole('region', { name: 'City preview' })).toContainText('Brussels');
	await expect(page.getByTestId('babylon-canvas')).toBeVisible();
});
