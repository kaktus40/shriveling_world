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

async function extractCountryMeshCount(page: Page): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute('data-country-mesh-count')) ?? '0');
}

test('country density changes trigger a topology rebuild', async ({ page }) => {
	test.setTimeout(120_000);

	await loadReducedDatasetWithCountryTrace(page);

	const initialMeshCount = await extractCountryMeshCount(page);
	const initialSignature = await extractCountrySignature(page);

	await page.evaluate(() => (window as any).__appEvents?.setCountryInteriorPointSpacingDegrees(4.5));

	await expect
		.poll(async () => extractCountrySignature(page), { timeout: 30_000 })
		.toMatch(/^topology:/);
	await expect
		.poll(async () => extractCountryMeshCount(page), { timeout: 30_000 })
		.toBe(initialMeshCount);

	expect(await extractCountrySignature(page)).not.toBe(initialSignature);
});
