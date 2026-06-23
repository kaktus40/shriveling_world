import { expect, test } from '@playwright/test';

test('loads the reduced dataset and renders Babylon city artifacts', async ({ page, browserName }) => {
	await page.goto('/app');

	await expect(page.getByTestId('load-reduced-dataset')).toBeVisible();
	await expect(page.getByTestId('dataset-loading-modal')).toHaveCount(0);
	await expect(page.getByTestId('dataset-summary-modal')).toHaveCount(0);
	await expect(page.getByTestId('babylon-viewport')).toContainText('No dataset loaded yet.');

	await page.getByTestId('load-reduced-dataset').click();

	const viewport = page.getByTestId('babylon-viewport');
	await expect(viewport).toContainText('Rendering 2 prepared cities in Babylon.');
	await expect(viewport).toContainText('Scene ready: yes');
	await expect(viewport).toContainText('Cities injected: 2');
	await expect(viewport).toContainText('Countries layer: yes');
	await expect(page.getByLabel('City preview')).toContainText('Amsterdam');
	await expect(page.getByLabel('City preview')).toContainText('Brussels');
	await expect(page.getByTestId('babylon-canvas')).toBeVisible();
});
