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

async function runProof(page: Page): Promise<{ success: boolean; positions?: number[]; totalVertices?: number; error?: string; phases?: Record<string, unknown> }> {
	try {
	return await page.evaluate(async () => {
			try {
				const proofPath = '/src/lib/compute/backends/webgpu-compute-backend-proof.ts';
				const { runWebGpuComputeBackendProof } = await import(proofPath);
				for (let i = 0; i < 30; i++) {
					const a = await navigator.gpu.requestAdapter();
					if (a) break;
					await new Promise(r => setTimeout(r, 500));
				}
				const canvas = document.createElement('canvas');
				canvas.width = 64;
				canvas.height = 64;
				const result = await Promise.race([
					runWebGpuComputeBackendProof(canvas),
					new Promise<{ success: false; error: string }>(
						(r) => setTimeout(() => r({ success: false, error: 'proof timeout' }), 60_000),
					),
				]);
				return result;
			} catch (error) {
				return { success: false, error: error instanceof Error ? error.message : String(error) };
			}
		});
	} catch (error) {
		return { success: false, error: error instanceof Error ? error.message : String(error) };
	}
}

test('WebGPU compute backend: ComputeShader writes into StorageBuffer bound as vertex buffer', async ({ page }) => {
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

	let result = await runProof(page);

	if (!result.success) {
		await page.reload({ waitUntil: 'load' });
		await new Promise(r => setTimeout(r, 3000));
		result = await runProof(page);
	}

	if (!result.success && result.phases?.adapterFound === 'no') {
		if (await initGpuContext(page)) {
			result = await runProof(page);
		}
	}

	for (let attempt = 0; attempt < 2 && !result.success; attempt += 1) {
		await page.reload({ waitUntil: 'load' });
		await page.waitForTimeout(3000);
		result = await runProof(page);
	}

	expect(result.success, `proof failed: ${result.error}\nphases: ${JSON.stringify(result.phases)}`).toBe(true);
	if (result.success) {
		expect(result.positions).toEqual([0, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0]);
		expect(result.totalVertices).toBe(3);
	}
});
