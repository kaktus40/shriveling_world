import { expect, test } from '@playwright/test';

test('probe WebGL2 EXT_disjoint_timer_query and WebGPU timestamp-query', async ({ page }) => {
	await page.goto('/app');
	const result = await page.evaluate(async () => {
		const canvas = document.createElement('canvas');
		const gl = canvas.getContext('webgl2', { antialias: false });
		const ext = gl ? gl.getExtension('EXT_disjoint_timer_query') : null;
		const ext2 = gl ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
		const debugRenderer = gl?.getParameter(gl.RENDERER);
		const debugVendor = gl?.getParameter(gl.VENDOR);
		const allExts = gl?.getSupportedExtensions() ?? [];

		let webgpuTimestamp = 'unsupported';
		try {
			const adapter = await navigator.gpu?.requestAdapter();
			const device = adapter ? await adapter.requestDevice({ requiredFeatures: ['timestamp-query'] }) : null;
			webgpuTimestamp = device ? 'supported' : 'unsupported';
		} catch (e) {
			webgpuTimestamp = `error: ${(e as Error).message}`;
		}

		return {
			webgl2: !!gl,
			timerExt: !!ext,
			timerExt2: !!ext2,
			renderer: debugRenderer ?? null,
			vendor: debugVendor ?? null,
			hasTimerExtensions: allExts.filter((e) => e.includes('timer')),
			webgpuAdapter: !!((await navigator.gpu?.requestAdapter?.())),
			webgpuTimestamp,
		};
	});
	console.log('PROBE_RESULT ' + JSON.stringify(result));
	expect(result.webgl2).toBe(true);
});
