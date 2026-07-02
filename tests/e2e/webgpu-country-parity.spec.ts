import { expect, test, type Page } from '@playwright/test';

async function ensureGpu(page: Page, timeoutMs = 30_000): Promise<boolean> {
	const intervals = Math.ceil(timeoutMs / 500);
	const result = await page.evaluate(async (intervals) => {
		for (let i = 0; i < intervals; i++) {
			try {
				const a = await navigator.gpu?.requestAdapter();
				if (a) return true;
			} catch { /* ignore */ }
			await new Promise(r => setTimeout(r, 500));
		}
		return false;
	}, intervals);
	return result;
}

async function initGpuContext(page: Page): Promise<boolean> {
	await page.goto('https://webgpu.github.io/webgpu-samples/', {
		waitUntil: 'domcontentloaded',
		timeout: 30000,
	}).catch(() => {});
	await page.waitForTimeout(5000);
	await page.goto('/', { waitUntil: 'load', timeout: 60000 });
	await page.waitForTimeout(3000);
	return ensureGpu(page, 30_000);
}

async function runParityProof(page: Page): Promise<Record<string, unknown>> {
	return page.evaluate(async () => {
		try {
			const { runWebGpuCountryParityProof } = await import(
				'/src/lib/compute/backends/webgpu-country-parity-proof.ts'
			);
			for (let i = 0; i < 30; i++) {
				const a = await navigator.gpu.requestAdapter();
				if (a) break;
				await new Promise(r => setTimeout(r, 500));
			}
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 64;
			document.body.appendChild(canvas);
			try {
				const result = await Promise.race([
					runWebGpuCountryParityProof(canvas),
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

test('WebGPU final-countries output matches CPU oracle (zero missed vertex)', async ({ page }) => {
	test.setTimeout(120_000);

	await page.goto('/', { waitUntil: 'load', timeout: 60000 });
	let gpuOk = await ensureGpu(page, 30_000);

	if (!gpuOk) {
		gpuOk = await initGpuContext(page);
	}

	if (!gpuOk) {
		test.skip(true, 'WebGPU not available');
		return;
	}

	let result = await runParityProof(page);

	if (!result.success) {
		await page.reload({ waitUntil: 'load' });
		await new Promise(r => setTimeout(r, 3000));
		result = await runParityProof(page);
	}

	expect(result.success, `WebGPU-CPU parity failed: ${result.error}\nphases: ${JSON.stringify(result.phases)}`).toBe(true);
	expect(result.mismatchedVertices).toBe(0);
	expect(result.maxDelta).toBeLessThan(0.001);
	expect(result.totalGpuVertices).toBe(result.totalCpuVertices);
});
