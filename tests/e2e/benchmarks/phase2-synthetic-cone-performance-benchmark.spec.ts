import { expect, test } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { ensureSynthetic5000Dataset } from './helpers/phase2-synthetic-cone.node';

test.describe.configure({ mode: 'serial' });

const SYNTHETIC_DATASET_DIR = resolve(process.cwd(), 'benchmark', 'synthetic-dataset');

test.skip(process.env.RUN_PHASE2_SYNTHETIC_BENCHMARK !== '1', 'Set RUN_PHASE2_SYNTHETIC_BENCHMARK=1 to run the synthetic phase 2 benchmark.');

test('phase 2 synthetic cone performance benchmark', async ({ page }) => {
	test.setTimeout(3_600_000);
	
	// Generate large dataset (1250 cities/country * 4 countries = 5000)
	await ensureSynthetic5000Dataset(SYNTHETIC_DATASET_DIR, 1250, 20, 50, 0.4, 42);
	
	// Forward browser console logs to Node.js terminal
	page.on('console', (msg) => {
		const text = msg.text();
		if (msg.type() === 'error') {
			console.error(`[Browser Error] ${text}`);
		} else {
			console.log(`[Browser Log] ${text}`);
		}
	});

	await page.goto('/benchmarks/performance');
	
	// Wait for report
	await page.waitForFunction(() => (window as any).__benchmarkReport !== undefined);
	const report = await page.evaluate(() => (window as any).__benchmarkReport);
	
	if (report.status === 'error') throw new Error(report.error);
	
	expect(report.runs.length).toBeGreaterThan(0);
	expect(report.cityCount).toBe(5000);

    // Save report
    const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');
    mkdirSync(REPORT_ROOT, { recursive: true });
    writeFileSync(resolve(REPORT_ROOT, 'phase2-synthetic-cone-performance.latest.json'), JSON.stringify(report, null, 2));
});
