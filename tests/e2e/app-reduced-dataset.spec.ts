import { expect, test } from '@playwright/test';

test('loads the reduced dataset and renders Babylon city artifacts', async ({ page }) => {
	await page.goto('/app');

	await expect(page.getByTestId('load-reduced-dataset')).toBeVisible();
	await expect(page.getByTestId('dataset-loading-modal')).toHaveCount(0);
	await expect(page.getByTestId('dataset-summary-modal')).toHaveCount(0);
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 15_000,
	});
	await expect(page.getByTestId('babylon-viewport')).toContainText('No dataset loaded yet.');

	await page.getByTestId('load-reduced-dataset').click();

	const viewport = page.getByTestId('babylon-viewport');
	await expect(viewport).toContainText('Dataset: demo-reduced', { timeout: 15_000 });
	await expect(viewport).toContainText('Scene ready: yes', { timeout: 15_000 });
	await expect(viewport).toContainText('Cities injected: 2', { timeout: 15_000 });
	await expect(page.getByRole('region', { name: 'Loaded dataset status' })).toContainText('Countries');
	await expect(page.getByRole('region', { name: 'Loaded dataset status' })).toContainText('2');
	await expect(viewport).toContainText('Countries layer: yes', { timeout: 15_000 });
	await expect(viewport).toContainText('Globe 3D → Globe 3D at 100%');
	await expect(page.getByLabel('City preview')).toContainText('Amsterdam');
	await expect(page.getByLabel('City preview')).toContainText('Brussels');
	await expect(page.getByTestId('babylon-canvas')).toBeVisible();
});
