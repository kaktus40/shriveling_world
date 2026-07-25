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
		timeout: 15_000,
	});
}

async function coneReplayCount(page: Page): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute('data-cone-replay-count')) ?? '0');
}

test('cone app exposes replay controls through __appEvents', async ({ page }) => {
	await loadReducedDataset(page);

	const viewport = page.getByTestId('babylon-viewport');
	await expect(viewport).toContainText('Cones layer: yes', { timeout: 15_000 });

	const exposed = await page.evaluate(() => {
		const events = (window as any).__appEvents;
		return {
			hasEvents: Boolean(events),
			hasSetConeStabilityLimit: typeof events?.setConeStabilityLimit === 'function',
			hasSetConeNeighborLimit: typeof events?.setConeNeighborLimit === 'function',
		};
	});

	expect(exposed).toEqual({
		hasEvents: true,
		hasSetConeStabilityLimit: true,
		hasSetConeNeighborLimit: true,
	});

	const replayBeforeStability = await coneReplayCount(page);
	await page.evaluate(() => (window as any).__appEvents?.setConeStabilityLimit(64));
	await expect
		.poll(async () => coneReplayCount(page), { timeout: 15_000 })
		.toBeGreaterThan(replayBeforeStability);

	const replayBeforeNeighbor = await coneReplayCount(page);
	await page.evaluate(() => (window as any).__appEvents?.setConeNeighborLimit(12));
	await expect
		.poll(async () => coneReplayCount(page), { timeout: 15_000 })
		.toBeGreaterThan(replayBeforeNeighbor);

	await page.getByRole('button', { name: 'Cones' }).click();
	await expect(page.locator('section[aria-label="Cone settings"]')).toBeVisible();

	const replayBeforeRestriction = await coneReplayCount(page);
	const restrictionSelect = page.getByTestId('cone-restriction-mode');
	const currentRestrictionMode = await restrictionSelect.inputValue();
	const nextRestrictionMode = currentRestrictionMode === 'country-and-cones' ? 'cones-only' : 'country-and-cones';
	await restrictionSelect.selectOption(nextRestrictionMode);
	await expect
		.poll(async () => coneReplayCount(page), { timeout: 15_000 })
		.toBeGreaterThan(replayBeforeRestriction);

	await expect
		.poll(async () => Number((await viewport.getAttribute('data-cone-descriptor-count')) ?? '0'), { timeout: 15_000 })
		.toBeGreaterThan(0);
});
