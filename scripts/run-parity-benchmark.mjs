#!/usr/bin/env node
import { exec } from 'child_process';
import { promisify } from 'util';
const execAsync = promisify(exec);

try {
  console.log('Running parity benchmark for 200 cities...');
  const { stdout, stderr } = await execAsync(
    'PLAYWRIGHT_BROWSER_PATH=/usr/bin/brave-beta playwright test --config ./playwright.benchmark.config.ts tests/e2e/benchmarks/parity-benchmark-200-cities.spec.ts',
    { cwd: process.cwd() }
  );
  console.log(stdout);
  if (stderr) console.error(stderr);
} catch (error) {
  console.error('Benchmark failed:', error);
  process.exit(1);
}