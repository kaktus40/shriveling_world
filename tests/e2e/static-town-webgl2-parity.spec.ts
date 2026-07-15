import { expect, test } from '@playwright/test';

test('WebGL2 static-town output matches reference path', async ({ page }) => {
	test.setTimeout(120_000);
	await page.goto('/', { waitUntil: 'load', timeout: 60_000 });

	const result = await page.evaluate(async () => {
		const { runStaticTownWebGl2ParityProof } = await import('/src/lib/compute/backends/static-town-webgl2-parity-proof.ts');
		return runStaticTownWebGl2ParityProof();
	});

	if (result.skipped) {
		test.skip(true, result.error ?? 'WebGL2 unavailable');
		return;
	}

	expect(result.success, `static-town WebGL2 parity failed: ${result.error}
phases: ${JSON.stringify(result.phases)}
matrix: ${result.maxMatrixDelta}, invariant: ${result.maxPairInvariantDelta}, curve: ${result.maxCurveControlDelta}, sectors: ${result.mismatchedSectorIndexes}`).toBe(true);
	expect(result.maxMatrixDelta).toBeLessThanOrEqual(1.25);
	expect(result.maxPairInvariantDelta).toBeLessThanOrEqual(1e-4);
	expect(result.maxCurveControlDelta).toBeLessThanOrEqual(1.25);
	expect(result.mismatchedSectorIndexes).toBe(0);
});
