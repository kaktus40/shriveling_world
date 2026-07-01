import { expect, test, type Page } from '@playwright/test';

async function loadReducedDatasetWithCountryTrace(page: Page): Promise<void> {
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
	await expect(page.getByTestId('babylon-viewport')).toContainText('Countries layer: yes', {
		timeout: 15_000,
	});
}

async function extractCountrySignature(page: Page): Promise<string> {
	return (await page.getByTestId('babylon-viewport').getAttribute('data-country-buffer-signature')) ?? '';
}

async function extractCountryReplayCount(page: Page): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute('data-country-replay-count')) ?? '0');
}

test('replays country shaders when projection and extrusion change', async ({ page }) => {
	await loadReducedDatasetWithCountryTrace(page);

	const viewport = page.getByTestId('babylon-viewport');
	const initialSignature = await extractCountrySignature(page);
	const initialReplayCount = await extractCountryReplayCount(page);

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
	await expect(viewport).toContainText('Mercator → Winkel Tripel at 40%');
	const projectionReplayCount = await extractCountryReplayCount(page);
	const projectionSignature = await extractCountrySignature(page);
	expect(projectionSignature).not.toBe('');
	expect(projectionSignature).not.toBe(initialSignature);

	await page.getByLabel('Countries').click();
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
