import { expect, test } from '@playwright/test';
import { runPhase2SyntheticConeBenchmark } from './helpers/phase2-synthetic-cone-benchmark';

test.describe.configure({ mode: 'serial' });

test.skip(process.env.RUN_PHASE2_SYNTHETIC_DEBUG !== '1', 'Set RUN_PHASE2_SYNTHETIC_DEBUG=1 to run the debug synthetic phase 2 benchmark.');

test('phase 2 synthetic cone debug (20 cities)', async ({ page }) => {
	test.setTimeout(600_000);
	process.env.DEBUG_PHASE2_CITY_LIMIT = '20';
	const report = await runPhase2SyntheticConeBenchmark(page, 'parity');
	expect(report.runs.length).toBeGreaterThan(0);
	expect(report.cityCount).toBe(20);
	console.log(`✓ Generated ${report.runs.length} runs with ${report.cityCount} cities`);
});
