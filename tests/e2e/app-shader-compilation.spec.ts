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

async function ensureGpu(page: Page, timeoutMs = 30_000): Promise<boolean> {
	const intervals = Math.ceil(timeoutMs / 500);
	return page.evaluate(async (intervals) => {
		for (let i = 0; i < intervals; i++) {
			try {
				const a = await navigator.gpu?.requestAdapter();
				if (a) return true;
			} catch {
				// ignore
			}
			await new Promise((r) => setTimeout(r, 500));
		}
		return false;
	}, intervals);
}

test.describe('Shader compilation and readback', () => {
	test('compiles and runs cone shaders on WebGL2 without errors', async ({ page }) => {
		test.setTimeout(180_000);

		const pageErrors: string[] = [];
		page.on('pageerror', (error) => {
			pageErrors.push(error.message);
			console.log(`[pageerror] ${error.message}`);
		});

		await loadReducedDataset(page);

		const viewport = page.getByTestId('babylon-viewport');
		await expect(viewport).toContainText('Profile: webgl2', { timeout: 30_000 });
		await expect(viewport).toContainText('Cones layer: yes', { timeout: 30_000 });

		const descriptorCount = Number(await viewport.getAttribute('data-cone-descriptor-count') ?? '0');
		expect(descriptorCount).toBeGreaterThan(0);
		expect(pageErrors).toEqual([]);
	});

	test('compiles and runs cone shaders on WebGPU without errors', async ({ page }) => {
		test.setTimeout(180_000);

		const pageErrors: string[] = [];
		page.on('pageerror', (error) => {
			pageErrors.push(error.message);
			console.log(`[pageerror] ${error.message}`);
		});

		await loadReducedDataset(page);

		const gpuAvailable = await ensureGpu(page, 30_000);
		if (!gpuAvailable) {
			test.skip(true, 'WebGPU not available');
			return;
		}

		await page.getByTestId('profile-webgpu').click();
		await expect(page.getByTestId('profile-webgpu')).toHaveAttribute('aria-pressed', 'true');

		const viewport = page.getByTestId('babylon-viewport');
		await expect(viewport).toContainText('Profile: webgpu', { timeout: 60_000 });
		await expect(viewport).toContainText('Dataset: World_1M', { timeout: 30_000 });
		await expect(viewport).toContainText('Cones layer: yes', { timeout: 60_000 });

		const descriptorCount = Number(await viewport.getAttribute('data-cone-descriptor-count') ?? '0');
		expect(descriptorCount).toBeGreaterThan(0);
		expect(pageErrors).toEqual([]);
	});

	test('readback returns valid cone data on both profiles', async ({ page }) => {
		test.setTimeout(180_000);

		const pageErrors: string[] = [];
		page.on('pageerror', (error) => {
			pageErrors.push(error.message);
			console.log(`[pageerror] ${error.message}`);
		});

		await loadReducedDataset(page);

		const viewport = page.getByTestId('babylon-viewport');
		await expect(viewport).toContainText('Cones layer: yes', { timeout: 30_000 });

		const webgl2Signature = await viewport.getAttribute('data-cone-buffer-signature');
		expect(webgl2Signature).not.toBe('');

		const gpuAvailable = await ensureGpu(page, 30_000);
		if (!gpuAvailable) {
			test.skip(true, 'WebGPU not available');
			return;
		}

		await page.getByTestId('profile-webgpu').click();
		await expect(page.getByTestId('profile-webgpu')).toHaveAttribute('aria-pressed', 'true');
		await expect(viewport).toContainText('Profile: webgpu', { timeout: 60_000 });

		const webgpuSignature = await viewport.getAttribute('data-cone-buffer-signature');
		expect(webgpuSignature).not.toBe('');
		expect(pageErrors).toEqual([]);
	});
});
