#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { platform } from 'node:os';

const mode = process.argv[2];

if (!['parity', 'performance'].includes(mode)) {
	console.error('Usage: npm run benchmark:<mode>  (parity | performance)');
	process.exit(1);
}

const SYNTHETIC_DATASET_DIR = resolve(process.cwd(), 'benchmark', 'synthetic-dataset');
const prefix = mode === 'performance' ? 'perf-' : '';
const citiesFile = resolve(SYNTHETIC_DATASET_DIR, `${prefix}cities.csv`);

// Generate dataset if missing
if (!existsSync(citiesFile)) {
	console.log(`Dataset not found (${prefix}cities.csv), generating...\n`);
	execSync(`node scripts/generate-benchmark-dataset.mjs ${mode}`, { stdio: 'inherit' });
	console.log();
}

console.log(`\nLaunching benchmark [${mode.toUpperCase()}]...\n`);

// Start Vite dev server in background
const viteProcess = spawn('npx', ['vite', 'dev', '--port', '5173'], {
	stdio: 'inherit',
	shell: true,
});

// Wait for Vite to be ready, then open the browser
setTimeout(async () => {
	const url = `http://localhost:5173/benchmarks/${mode}`;
	console.log(`Opening ${url}\n`);
	
	const cmd = platform() === 'darwin' ? 'open' : platform() === 'win32' ? 'start' : 'xdg-open';
	execSync(`${cmd} "${url}"`, { stdio: 'ignore' });
}, 3000);

process.on('SIGINT', () => {
	viteProcess.kill();
	process.exit(0);
});
