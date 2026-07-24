import { expect, test } from '@playwright/test';

test.describe('WebGL2 country rendering', () => {
	test('renders countries on WebGL2 profile', async ({ page }) => {
		test.setTimeout(120_000);

		await page.goto('/app');
		await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
			timeout: 30_000,
		});

		// Load dataset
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

		// Default profile is WebGL2 — verify countries render
		await expect(page.getByTestId('babylon-viewport')).toContainText('Countries layer: yes', {
			timeout: 30_000,
		});

		const bufferSignature = await page
			.getByTestId('babylon-viewport')
			.getAttribute('data-country-buffer-signature');
		expect(bufferSignature).not.toBe('');
	});

	test('rebuilds from the loaded dataset when switching profiles', async ({ page }) => {
		test.setTimeout(120_000);

		await page.goto('/app');
		await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
			timeout: 30_000,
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

		// Default profile is WebGL2
		await expect(page.getByTestId('babylon-viewport')).toContainText('Profile: webgl2', {
			timeout: 30_000,
		});

		await page.getByTestId('profile-webgpu').click();
		await expect(page.getByTestId('profile-webgpu')).toHaveAttribute('aria-pressed', 'true');
		await expect(page.getByTestId('babylon-viewport')).toContainText('Profile: webgpu', {
			timeout: 30_000,
		});
		await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: World_1M');
		await expect(page.getByTestId('babylon-viewport')).toContainText('Countries layer: yes', {
			timeout: 30_000,
		});

		// Switch back to WebGL2
		await page.getByTestId('profile-webgl2').click();
		await expect(page.getByTestId('profile-webgl2')).toHaveAttribute('aria-pressed', 'true');
		await expect(page.getByTestId('babylon-viewport')).toContainText('Profile: webgl2', {
			timeout: 30_000,
		});
		await expect(page.getByTestId('babylon-viewport')).toContainText('Countries layer: yes', {
			timeout: 30_000,
		});
		await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: World_1M');
	});
});
