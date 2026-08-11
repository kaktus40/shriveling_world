import { expect, test } from '@playwright/test';
import { runPhase2SyntheticConeBenchmark } from './helpers/phase2-synthetic-cone-benchmark';

test.describe.configure({ mode: 'serial' });

test.skip(process.env.RUN_PHASE2_SYNTHETIC_BENCHMARK !== '1', 'Set RUN_PHASE2_SYNTHETIC_BENCHMARK=1 to run the synthetic phase 2 benchmark.');

test('phase 2 synthetic cone parity benchmark', async ({ page }) => {
	test.setTimeout(3_600_000);
	process.env.DEBUG_PHASE2_WEBGPU = '1';
	const report = await runPhase2SyntheticConeBenchmark(page, 'parity');
	expect(report.runs.length).toBeGreaterThan(0);
	// Use 20 for debug, 200 for full run
	const expectedCityCount = process.env.DEBUG_PHASE2_CITY_LIMIT ? 20 : 200;
	expect(report.cityCount).toBe(expectedCityCount);
});
