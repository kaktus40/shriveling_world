import { expect, test, type Page } from '@playwright/test';

async function loadReducedDatasetWithCountryTrace(page: Page): Promise<void> {
	await page.goto('/app');
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 120_000,
	});
	await expect(page.getByTestId('babylon-viewport')).toContainText('No dataset loaded yet.');
	await page.getByTestId('launch-panel-toggle').click();
	await page.getByRole('button', { name: 'World_1M', exact: true }).click();
	await page.getByTestId('load-dataset-confirm').click();

	await expect(page.getByTestId('babylon-viewport')).toContainText('Dataset: World_1M', {
		timeout: 30_000,
	});
	await expect(page.getByTestId('babylon-viewport')).toContainText('Countries layer: yes', {
		timeout: 30_000,
	});

	const summaryModal = page.getByTestId('dataset-summary-modal');
	await expect(summaryModal).toBeVisible({ timeout: 30_000 });
	await summaryModal.getByRole('button', { name: 'Continue' }).click();
	await expect(summaryModal).toBeHidden();
}

async function extractCountrySignature(page: Page): Promise<string> {
	return (await page.getByTestId('babylon-viewport').getAttribute('data-country-buffer-signature')) ?? '';
}

async function extractCountryReplayCount(page: Page): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute('data-country-replay-count')) ?? '0');
}

async function extractCountryMeshCount(page: Page): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute('data-country-mesh-count')) ?? '0');
}

test('replays country shaders when projection and extrusion change', async ({ page }) => {
	test.setTimeout(120_000);

	await loadReducedDatasetWithCountryTrace(page);

	const viewport = page.getByTestId('babylon-viewport');
	await expect
		.poll(async () => extractCountrySignature(page))
		.not.toBe('');
	const initialSignature = await extractCountrySignature(page);
	const initialReplayCount = await extractCountryReplayCount(page);
	const initialMeshCount = await extractCountryMeshCount(page);

	await page.getByTestId('projection-start-select').selectOption('Mercator');
	await page.getByTestId('projection-end-select').selectOption('Winkel');
	await page.getByTestId('projection-percent-slider').evaluate((element) => {
		const input = element as HTMLInputElement;
		input.value = '60';
		input.dispatchEvent(new Event('input', { bubbles: true }));
	});

	await expect
		.poll(async () => extractCountryReplayCount(page))
		.toBeGreaterThan(initialReplayCount);
	await expect
		.poll(async () => extractCountrySignature(page))
		.not.toBe('');
	await expect(viewport).toContainText('Mercator → Winkel Tripel at 40%');
	const projectionReplayCount = await extractCountryReplayCount(page);
	const projectionSignature = await extractCountrySignature(page);
	const projectionMeshCount = await extractCountryMeshCount(page);
	expect(projectionSignature).not.toBe('');
	expect(projectionSignature).not.toBe(initialSignature);
	expect(projectionMeshCount).toBe(initialMeshCount);

	await page.getByRole('button', { name: 'Countries', exact: true }).click();
	await expect(page.locator('section[aria-label="Country controls"]')).toBeVisible();
	await page.getByTestId('country-extrusion-slider').evaluate((element) => {
		const input = element as HTMLInputElement;
		input.value = '20';
		input.dispatchEvent(new Event('input', { bubbles: true }));
	});

	await expect
		.poll(async () => extractCountryReplayCount(page))
		.toBeGreaterThan(projectionReplayCount);
	const updatedSignature = await extractCountrySignature(page);
	expect(updatedSignature).not.toBe('');
	expect(updatedSignature).not.toBe(projectionSignature);
});
