import { expect, test, type Page } from '@playwright/test';

async function runWebGl2ParityProof(page: Page): Promise<Record<string, unknown>> {
	return page.evaluate(async () => {
		try {
			const { runWebGl2CountryRayCastParityProof } = await import(
				'/src/lib/compute/backends/webgl2-country-ray-cast-proof.ts'
			);
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 64;
			document.body.appendChild(canvas);
			try {
				return await runWebGl2CountryRayCastParityProof(canvas);
			} finally {
				canvas.remove();
			}
		} catch (error) {
			return { success: false, error: error instanceof Error ? error.message : String(error) };
		}
	});
}

async function ensureGpu(page: Page, timeoutMs = 30_000): Promise<boolean> {
	const intervals = Math.ceil(timeoutMs / 500);
	return page.evaluate(async (attempts) => {
		for (let index = 0; index < attempts; index += 1) {
			try {
				const adapter = await navigator.gpu?.requestAdapter();
				if (adapter) return true;
			} catch {
				// ignore
			}
			await new Promise((resolve) => setTimeout(resolve, 500));
		}
		return false;
	}, intervals);
}

async function runWebGpuParityProof(page: Page): Promise<Record<string, unknown>> {
	return page.evaluate(async () => {
		try {
			const { runWebGpuCountryRayCastParityProof } = await import(
				'/src/lib/compute/backends/webgpu-country-ray-cast-proof.ts'
			);
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 64;
			document.body.appendChild(canvas);
			try {
				return await runWebGpuCountryRayCastParityProof(canvas);
			} finally {
				canvas.remove();
			}
		} catch (error) {
			return { success: false, error: error instanceof Error ? error.message : String(error) };
		}
	});
}

test('WebGL2 country ray cast matches the CPU oracle', async ({ page }) => {
	test.setTimeout(120_000);
	await page.goto('/', { waitUntil: 'load', timeout: 60_000 });
	const result = await runWebGl2ParityProof(page);
	expect(result.success, `WebGL2 country-ray-cast parity failed: ${result.error}`).toBe(true);
	expect(result.mismatchedValues).toBe(0);
	expect(result.maxDelta).toBeLessThan(5);
});

test('WebGPU country ray cast matches the CPU oracle', async ({ page }) => {
	test.setTimeout(120_000);
	await page.goto('/', { waitUntil: 'load', timeout: 60_000 });
	if (!(await ensureGpu(page))) {
		test.skip(true, 'WebGPU not available');
		return;
	}
	const result = await runWebGpuParityProof(page);
	expect(result.success, `WebGPU country-ray-cast parity failed: ${result.error}`).toBe(true);
	expect(result.mismatchedValues).toBe(0);
	expect(result.maxDelta).toBeLessThan(5);
});
