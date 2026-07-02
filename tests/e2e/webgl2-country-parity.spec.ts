import { expect, test, type Page } from '@playwright/test';

async function runParityProof(page: Page): Promise<Record<string, unknown>> {
	return page.evaluate(async () => {
		try {
			const { runWebGl2CountryParityProof } = await import(
				'/src/lib/compute/backends/webgl2-country-parity-proof.ts'
			);
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 64;
			document.body.appendChild(canvas);
			try {
				const result = await Promise.race([
					runWebGl2CountryParityProof(canvas),
					new Promise<{ success: false; error: string }>(
						(r) => setTimeout(() => r({ success: false, error: 'parity proof timeout' }), 60_000),
					),
				]);
				return result as Record<string, unknown>;
			} finally {
				canvas.remove();
			}
		} catch (error) {
			return { success: false, error: error instanceof Error ? error.message : String(error) };
		}
	});
}

test('WebGL2 final-countries output matches CPU oracle (zero missed vertex)', async ({ page }) => {
	test.setTimeout(120_000);

	await page.goto('/', { waitUntil: 'load', timeout: 60000 });

	let result = await runParityProof(page);

	if (!result.success) {
		await page.reload({ waitUntil: 'load' });
		await new Promise(r => setTimeout(r, 3000));
		result = await runParityProof(page);
	}

	expect(result.success, `WebGL2-CPU parity failed: ${result.error}\nphases: ${JSON.stringify(result.phases)}`).toBe(true);
	expect(result.mismatchedVertices).toBe(0);
	expect(result.maxDelta).toBeLessThan(0.001);
	expect(result.totalGpuVertices).toBe(result.totalCpuVertices);
});
