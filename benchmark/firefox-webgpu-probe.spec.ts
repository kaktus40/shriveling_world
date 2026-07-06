import { expect, test } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

test('Firefox WebGPU probe', async ({ page }) => {
	test.setTimeout(180_000);

	await page.goto('https://webgpu.github.io/webgpu-samples/?sample=computeBoids', {
		waitUntil: 'domcontentloaded',
		timeout: 60_000,
	}).catch(() => {});

	const sampleResult = await page.evaluate(async () => {
		const status: Record<string, unknown> = {};
		status.hasNavigatorGpu = Boolean(navigator.gpu);
		try {
			const adapter = await navigator.gpu?.requestAdapter();
			status.hasAdapter = Boolean(adapter);
			if (adapter) {
				const device = await adapter.requestDevice();
				status.hasDevice = Boolean(device);
				device.destroy();
			}
		} catch (error) {
			status.error = error instanceof Error ? error.message : String(error);
		}
		return status;
	});

	expect(sampleResult.hasNavigatorGpu, JSON.stringify(sampleResult)).toBe(true);
	expect(sampleResult.hasAdapter, JSON.stringify(sampleResult)).toBe(true);
	if (sampleResult.error) {
		throw new Error(`WebGPU sample probe failed: ${sampleResult.error}`);
	}

	await page.goto('/', { waitUntil: 'load', timeout: 60_000 });

	const localProbe = await page.evaluate(async () => {
		const status: Record<string, unknown> = {};
		try {
			const { createBabylonEngine } = await import('/src/lib/compute/backends/engine-factory.ts');
			const { WebGpuConeGpuEngine } = await import('/src/lib/compute/backends/webgpu-cone.ts');
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 64;
			document.body.appendChild(canvas);
			try {
				const handle = await createBabylonEngine('webgpu', canvas);
				status.handleProfile = handle.profile;
				status.engineClass = handle.engine.getClassName?.() ?? 'unknown';
				const coneEngine = new WebGpuConeGpuEngine(handle.engine as any);
				status.coneEngineProfile = coneEngine.profile;
				coneEngine.dispose();
				handle.dispose();
				status.success = true;
			} finally {
				canvas.remove();
			}
		} catch (error) {
			status.success = false;
			status.error = error instanceof Error ? error.message : String(error);
		}
		return status;
	});

	expect(localProbe.success, JSON.stringify(localProbe)).toBe(true);
	expect(localProbe.handleProfile, JSON.stringify(localProbe)).toBe('webgpu');
	expect(localProbe.coneEngineProfile, JSON.stringify(localProbe)).toBe('webgpu');
});
