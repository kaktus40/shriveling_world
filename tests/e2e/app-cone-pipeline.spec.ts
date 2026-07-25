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

async function coneReplayCount(page: Page): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute('data-cone-replay-count')) ?? '0');
}

async function coneDescriptorCount(page: Page): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute('data-cone-descriptor-count')) ?? '0');
}

async function coneSignature(page: Page): Promise<string> {
	return (await page.getByTestId('babylon-viewport').getAttribute('data-cone-buffer-signature')) ?? '';
}

test('cone pipeline runs and responds to year and projection changes', async ({ page }) => {
	await loadReducedDataset(page);

	const viewport = page.getByTestId('babylon-viewport');

	await expect(viewport).toContainText('Cones layer: yes', { timeout: 15_000 });

	await expect
		.poll(async () => coneDescriptorCount(page), { timeout: 30_000 })
		.toBeGreaterThan(0);

	const initialConeReplayCount = await coneReplayCount(page);

	const yearRail = page.locator('section[aria-label="Year control"] input[type="range"]');
	const currentYearValue = Number(await yearRail.inputValue());
	const maxYear = Number((await yearRail.getAttribute('max')) ?? '0');
	const minYear = Number((await yearRail.getAttribute('min')) ?? '0');
	const nextYear = currentYearValue >= maxYear ? minYear : currentYearValue + 1;
	await yearRail.evaluate((element, nextValue) => {
		const input = element as HTMLInputElement;
		input.value = String(nextValue);
		input.dispatchEvent(new Event('input', { bubbles: true }));
	}, nextYear);

	await expect
		.poll(async () => coneReplayCount(page), { timeout: 30_000 })
		.toBeGreaterThan(initialConeReplayCount);

	const projectionBeforeReplay = await coneReplayCount(page);

	await page.getByTestId('projection-start-select').selectOption('Mercator');
	await page.getByTestId('projection-end-select').selectOption('Winkel');
	await page.getByTestId('projection-percent-slider').evaluate((element) => {
		const input = element as HTMLInputElement;
		input.value = '60';
		input.dispatchEvent(new Event('input', { bubbles: true }));
	});

	await expect
		.poll(async () => coneReplayCount(page), { timeout: 30_000 })
		.toBeGreaterThan(projectionBeforeReplay);

	const afterProjectionCount = await coneDescriptorCount(page);
	expect(afterProjectionCount).toBeGreaterThan(0);
	expect(await coneSignature(page)).not.toBe('');

	await page.getByRole('button', { name: 'Cones' }).click();
	await expect(page.locator('section[aria-label="Cone settings"]')).toBeVisible();

	const replayBeforeAngularPrecision = await coneReplayCount(page);
	const signatureBeforeAngularPrecision = await coneSignature(page);
	await page.getByTestId('cone-angular-precision').selectOption('5');
	await expect
		.poll(async () => coneReplayCount(page), { timeout: 30_000 })
		.toBeGreaterThan(replayBeforeAngularPrecision);
	await expect
		.poll(async () => coneSignature(page), { timeout: 30_000 })
		.not.toBe(signatureBeforeAngularPrecision);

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
});

test('returns to a cached year without showing the raw-cones pending overlay', async ({ page }) => {
	await loadReducedDataset(page);

	const viewport = page.getByTestId('babylon-viewport');
	const yearRail = page.locator('section[aria-label="Year control"] input[type="range"]');
	const selectedYear = page.locator('section[aria-label="Year control"] .summary span').first();
	const rawConesPendingOverlay = page.getByTestId('raw-cones-pending-overlay');
	const initialIndex = Number(await yearRail.inputValue());
	const maxIndex = Number((await yearRail.getAttribute('max')) ?? '0');
	const nextIndex = initialIndex >= maxIndex ? Math.max(0, initialIndex - 1) : initialIndex + 1;
	const initialYearLabel = (await selectedYear.textContent()) ?? '';
	const initialReplayCount = await coneReplayCount(page);

	await yearRail.evaluate((element, nextValue) => {
		const input = element as HTMLInputElement;
		input.value = String(nextValue);
		input.dispatchEvent(new Event('input', { bubbles: true }));
	}, nextIndex);

	await expect
		.poll(async () => coneReplayCount(page), { timeout: 30_000 })
		.toBeGreaterThan(initialReplayCount);
	await expect(rawConesPendingOverlay).toHaveCount(0);

	await yearRail.evaluate((element, nextValue) => {
		const input = element as HTMLInputElement;
		input.value = String(nextValue);
		input.dispatchEvent(new Event('input', { bubbles: true }));
	}, initialIndex);

	await expect(rawConesPendingOverlay).toHaveCount(0);
	await expect(selectedYear).toHaveText(initialYearLabel);
	await expect(viewport).toContainText(`Year: ${initialYearLabel}`);
});
