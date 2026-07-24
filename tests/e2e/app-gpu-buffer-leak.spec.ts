import { expect, test, type Page } from '@playwright/test';

async function installBufferSpy(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const counts = { createBuffer: 0, deleteBuffer: 0 };
		const patch = (proto: unknown): void => {
			if (!proto || typeof proto !== 'object') {
				return;
			}
			const target = proto as Record<string, unknown> & { __bufferSpyPatched?: boolean };
			if (target.__bufferSpyPatched) {
				return;
			}
			const originalCreateBuffer = target.createBuffer as ((...args: unknown[]) => unknown) | undefined;
			const originalDeleteBuffer = target.deleteBuffer as ((...args: unknown[]) => unknown) | undefined;
			if (typeof originalCreateBuffer === 'function') {
				target.createBuffer = function createBufferPatched(this: unknown, ...args: unknown[]) {
					counts.createBuffer += 1;
					return originalCreateBuffer.apply(this, args);
				};
			}
			if (typeof originalDeleteBuffer === 'function') {
				target.deleteBuffer = function deleteBufferPatched(this: unknown, ...args: unknown[]) {
					counts.deleteBuffer += 1;
					return originalDeleteBuffer.apply(this, args);
				};
			}
			target.__bufferSpyPatched = true;
		};

		patch((window as typeof window & { WebGLRenderingContext?: unknown }).WebGLRenderingContext?.prototype);
		patch((window as typeof window & { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext?.prototype);
		(window as typeof window & { __bufferCounts?: typeof counts }).__bufferCounts = counts;
	});
}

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

async function bufferCounts(page: Page): Promise<{ createBuffer: number; deleteBuffer: number }> {
	return await page.evaluate(() => {
		const counts = (window as typeof window & { __bufferCounts?: { createBuffer: number; deleteBuffer: number } }).__bufferCounts;
		return counts ? { ...counts } : { createBuffer: 0, deleteBuffer: 0 };
	});
}

async function projectionReplayCount(page: Page): Promise<number> {
	return Number((await page.getByTestId('babylon-viewport').getAttribute('data-country-replay-count')) ?? '0');
}

test('projection replays do not leak WebGL buffers', async ({ page }) => {
	test.setTimeout(120_000);

	await installBufferSpy(page);
	await loadReducedDataset(page);

	const initialCounts = await bufferCounts(page);
	let replayCount = await projectionReplayCount(page);
	const slider = page.getByTestId('projection-percent-slider');

	for (const value of ['40', '60', '30', '70', '20', '80', '10', '90', '25', '75']) {
		await slider.evaluate((element, nextValue) => {
			const input = element as HTMLInputElement;
			input.value = String(nextValue);
			input.dispatchEvent(new Event('input', { bubbles: true }));
		}, value);
		await expect.poll(async () => projectionReplayCount(page), { timeout: 30_000 }).toBeGreaterThan(replayCount);
		replayCount = await projectionReplayCount(page);
	}

	const finalCounts = await bufferCounts(page);
	const initialNet = initialCounts.createBuffer - initialCounts.deleteBuffer;
	const finalNet = finalCounts.createBuffer - finalCounts.deleteBuffer;
	expect(finalNet).toBe(initialNet);
	expect(finalCounts.createBuffer - initialCounts.createBuffer).toBe(finalCounts.deleteBuffer - initialCounts.deleteBuffer);
});
