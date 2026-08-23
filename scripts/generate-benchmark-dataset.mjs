#!/usr/bin/env node

import { existsSync, readdirSync, renameSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const mode = process.argv[2];

if (!['parity', 'performance'].includes(mode)) {
	console.error('Usage: npm run benchmark:generate <parity|performance>');
	process.exit(1);
}

const SYNTHETIC_DATASET_DIR = resolve(process.cwd(), 'static', 'synthetic-dataset');
const prefix = mode === 'performance' ? 'perf-' : '';

console.log(`Generating synthetic dataset for [${mode.toUpperCase()}]...\n`);

const scriptUrl = pathToFileURL(resolve(process.cwd(), 'scripts', 'generate-synthetic-dataset.mjs')).href;
const { generateSyntheticDataset, exportDatasetToFiles } = await import(scriptUrl);

let cityCountPerCountry, minEdges, maxEdges, airRatio, seed;

if (mode === 'parity') {
	cityCountPerCountry = 50;
	minEdges = 20;
	maxEdges = 50;
	airRatio = 0.4;
	seed = 42;
} else {
	cityCountPerCountry = 1250; // 1250 × 4 = 5000 villes
	minEdges = 40; // exactement 20 terrestres + 20 aériens
	maxEdges = 40;
	airRatio = 0.5;
	seed = 42;
}

const dataset = generateSyntheticDataset(cityCountPerCountry, minEdges, maxEdges, airRatio, seed);

// Validate edge counts
const edgeCounts = new Map();
for (const edge of dataset.edges) {
	edgeCounts.set(edge.originIndex, (edgeCounts.get(edge.originIndex) ?? 0) + 1);
}
for (let i = 0; i < dataset.cities.length; i++) {
	const count = edgeCounts.get(i) ?? 0;
	if (count < minEdges) {
		throw new Error(`City ${i} has only ${count} edges (min: ${minEdges})`);
	}
}

await exportDatasetToFiles(dataset, SYNTHETIC_DATASET_DIR);

// Rename files with mode prefix
const files = readdirSync(SYNTHETIC_DATASET_DIR);
for (const file of files) {
	if (file.startsWith(prefix)) continue;
	renameSync(join(SYNTHETIC_DATASET_DIR, file), join(SYNTHETIC_DATASET_DIR, `${prefix}${file}`));
}

const totalCities = cityCountPerCountry * 4;
console.log(`\nDataset generated: ${totalCities} cities, ${dataset.edges.length} edges → ${SYNTHETIC_DATASET_DIR}/`);
