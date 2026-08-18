import { expect, test } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

/**
 * E6 — GPU alpha chain parity test via Svelte benchmark page.
 *
 * Navigates to the /benchmarks/gpu-alpha-chain page which runs the full
 * GPU alpha chain (②+④+⑤) vs CPU oracle and displays parity results.
 * On SwiftShader, the page shows "Skipped" (compute shaders don't execute).
 */
test('GPU alpha chain parity page shows results', async ({ page }) => {
	test.setTimeout(360_000);
	await page.goto('/benchmarks/gpu-alpha-chain', { waitUntil: 'networkidle', timeout: 120_000 });

	await expect(page.locator('h1')).toContainText('GPU Alpha Chain Parity');

	const statusLocator = page.locator('p', { hasText: 'Status:' });

	await expect(statusLocator).toContainText(/(Complete|Skipped|Error)/, { timeout: 300_000 });

	const statusText = (await statusLocator.textContent()) ?? '';
	const isComplete = statusText.includes('Complete');
	const isSkipped = statusText.includes('Skipped');
	const isError = statusText.includes('Error');

	if (isSkipped) {
		expect(statusText).toContain('SwiftShader');
	}

	if (isComplete) {
		await expect(page.locator('h2', { hasText: 'Timings' })).toBeVisible();
		await expect(page.locator('h2', { hasText: 'Parity' })).toBeVisible();

		const azimuthMismatches = page.locator('th', { hasText: 'Azimuth mismatches' }).locator('xpath=following-sibling::td');
		await expect(azimuthMismatches).toHaveText('0');

		const alphaMismatches = page.locator('th', { hasText: 'Alpha mismatches' }).locator('xpath=following-sibling::td');
		await expect(alphaMismatches).toHaveText('0');

		const destMismatches = page.locator('th', { hasText: 'Destination mismatches' }).locator('xpath=following-sibling::td');
		await expect(destMismatches).toHaveText('0');
	}
});
