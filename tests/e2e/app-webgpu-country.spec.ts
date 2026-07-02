import { expect, test, type Page } from '@playwright/test';

test.describe('WebGPU country rendering', () => {
	async function ensureGpu(page: Page, timeoutMs = 30_000): Promise<boolean> {
		const intervals = Math.ceil(timeoutMs / 500);
		return page.evaluate(async (intervals) => {
			for (let i = 0; i < intervals; i++) {
				try {
					const a = await navigator.gpu?.requestAdapter();
					if (a) return true;
				} catch { /* ignore */ }
				await new Promise(r => setTimeout(r, 500));
			}
			return false;
		}, intervals);
	}

	test('renders countries on WebGPU profile', async ({ page }) => {
		test.setTimeout(120_000);

		await page.goto('/app');
		await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
			timeout: 30_000,
		});

		const gpuOk = await ensureGpu(page, 30_000);
		if (!gpuOk) {
			test.skip(true, 'WebGPU not available');
			return;
		}

		// Switch to WebGPU profile
		await page.getByTestId('profile-webgpu').click();
		await expect(page.getByTestId('babylon-viewport')).toContainText('Profile: webgpu', {
			timeout: 30_000,
		});

		// Load dataset
		await page.getByTestId('launch-panel-toggle').click();
		await page.getByTestId('load-dataset-confirm').click();

		const summaryModal = page.getByTestId('dataset-summary-modal');
		await expect(summaryModal).toBeVisible({ timeout: 30_000 });
		await summaryModal.getByRole('button', { name: 'Continue' }).click();
		await expect(summaryModal).toBeHidden();

		await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: demo-reduced', {
			timeout: 30_000,
		});

		// Verifies the country layer has output by checking the buffer signature attribute
		await expect(page.getByTestId('babylon-viewport')).toContainText('Profile: webgpu');
		await expect(page.getByTestId('babylon-viewport')).toContainText('Countries layer: yes', {
			timeout: 30_000,
		});

		const bufferSignature = await page
			.getByTestId('babylon-viewport')
			.getAttribute('data-country-buffer-signature');
		expect(bufferSignature).not.toBe('');
	});

	test('switches from WebGL2 to WebGPU without reloading', async ({ page }) => {
		test.setTimeout(120_000);

		await page.goto('/app');
		await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
			timeout: 30_000,
		});

		await page.getByTestId('launch-panel-toggle').click();
		await page.getByTestId('load-dataset-confirm').click();

		const summaryModal = page.getByTestId('dataset-summary-modal');
		await expect(summaryModal).toBeVisible({ timeout: 30_000 });
		await summaryModal.getByRole('button', { name: 'Continue' }).click();
		await expect(summaryModal).toBeHidden();

		await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: demo-reduced', {
			timeout: 30_000,
		});

		const gpuOk = await ensureGpu(page, 30_000);
		if (!gpuOk) {
			test.skip(true, 'WebGPU not available');
			return;
		}

		await page.getByTestId('profile-webgpu').click();

		await expect(page.getByTestId('profile-webgpu')).toHaveAttribute('aria-pressed', 'true');
		await expect(page.getByTestId('babylon-viewport')).toContainText('Profile: webgpu', {
			timeout: 30_000,
		});
		await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: demo-reduced');
		await expect(page.getByTestId('babylon-viewport')).toContainText('Countries layer: yes', {
			timeout: 30_000,
		});
		await expect(page.getByTestId('dataset-loading-modal')).toHaveCount(0);
	});
});
