import { expect, test } from '@playwright/test';

test('WebGL2 raw-cones output matches CPU oracle', async ({ page }) => {
	await page.goto('/', { waitUntil: 'load', timeout: 60_000 });
	const result = await page.evaluate(async () => {
		const { runRawConesWebGl2ParityProof } = await import('/src/lib/compute/backends/raw-cones-parity-proof.ts');
		const canvas = document.createElement('canvas');
		canvas.width = 64;
		canvas.height = 64;
		document.body.appendChild(canvas);
		try {
			return await runRawConesWebGl2ParityProof(canvas);
		} finally {
			canvas.remove();
		}
	});
	if (result.skipped) test.skip(true, result.error ?? 'WebGL2 unavailable');
	expect(result.success, `WebGL2 raw-cones parity failed: ${result.error}; maxDelta=${result.maxDelta}`).toBe(true);
	expect(result.maxDelta).toBeLessThanOrEqual(0.5);
});

test('WebGPU raw-cones output matches CPU oracle', async ({ page }) => {
	await page.goto('/', { waitUntil: 'load', timeout: 60_000 });
	const result = await page.evaluate(async () => {
		const { runRawConesWebGpuParityProof } = await import('/src/lib/compute/backends/raw-cones-parity-proof.ts');
		return runRawConesWebGpuParityProof();
	});
	if (result.skipped) test.skip(true, result.error ?? 'WebGPU unavailable');
	expect(result.success, `WebGPU raw-cones parity failed: ${result.error}; maxDelta=${result.maxDelta}`).toBe(true);
	expect(result.maxDelta).toBeLessThanOrEqual(0.5);
});
