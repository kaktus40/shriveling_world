import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const BENCHMARK_ROOT = resolve(process.cwd(), 'benchmark');
const DATASET_ROOT = resolve(BENCHMARK_ROOT, 'synthetic-dataset-200');
const JSON_REPORT_PATH = resolve(BENCHMARK_ROOT, 'parity-benchmark-200-cities.latest.json');
const MD_REPORT_PATH = resolve(BENCHMARK_ROOT, 'parity-benchmark-200-cities.latest.md');

const BENCHMARK_CITIES = 200;
const BENCHMARK_YEAR_COUNT = 5;
const AZIMUTH_5DEG = Math.max(3, Math.round(360 / 5));
const BENCHMARK_ANGULAR_PRECISION_DEG = 5;
const BENCHMARK_CONE_LENGTH_METERS = 400_000;
const BENCHMARK_SECTOR_COUNT = 4;
const BENCHMARK_NEIGHBOR_LIMIT = 64;

interface ParityBenchmarkReport {
	profile: string;
	cityCount: number;
	azimuthSampleCount: number;
	steps: { name: string; durationMs: number }[];
	maxUvError: number;
	maxRawRimError: number;
}

function loadDatasetFiles() {
	const citiesCsv = readFileSync(resolve(DATASET_ROOT, 'cities.csv'), 'utf-8');
	const transportNetworkCsv = readFileSync(resolve(DATASET_ROOT, 'transport_network.csv'), 'utf-8');
	const countriesGeojson = readFileSync(resolve(DATASET_ROOT, 'countries.geojson'), 'utf-8');
	return { citiesCsv, transportNetworkCsv, countriesGeojson };
}

function createBenchFn(body: string): string {
	return `async ({ bUrl }) => {
const im = (path) => import(new URL(path, bUrl).href);
const { loadAppDataset } = await im('/src/lib/application/app/dataset-loader.ts');
const { computeCones, invalidateConeIntersectionCache } = await im('/src/lib/application/app/cone-finalization.ts');
 const { computeStaticTownPrecomputeCpu, computeDynamicTownPrecompute } = await im('/src/lib/domain/precompute/index.ts');
 const { buildRawConePrecomputeFixture } = await im('/tests/helpers/raw-cone-fixture.ts');
const { runCpuConeIntersectionStage } = await im('/src/lib/compute/cpu/cone.ts');
const { computeFinalConePrecomputeCpu } = await im('/src/lib/domain/precompute/final-cone-cpu.ts');
const { packCityMatricesColumns } = await im('/src/lib/compute/shared/final-cone-geometry.ts');
const { APP_DEFAULT_PROJECTION, APP_DEFAULT_PROJECTION_SETTINGS } = await im('/src/lib/application/app/projection.ts');
const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
const BENCHMARK_YEAR_COUNT = ${BENCHMARK_YEAR_COUNT};
const BENCHMARK_ANGULAR_PRECISION_DEG = ${BENCHMARK_ANGULAR_PRECISION_DEG};
const BENCHMARK_AZIMUTH_SAMPLE_COUNT = ${AZIMUTH_5DEG};
const BENCHMARK_CONE_LENGTH_METERS = ${BENCHMARK_CONE_LENGTH_METERS};
const BENCHMARK_SECTOR_COUNT = ${BENCHMARK_SECTOR_COUNT};
const BENCHMARK_NEIGHBOR_LIMIT = ${BENCHMARK_NEIGHBOR_LIMIT};
const resolveBenchmarkYears = (dataset) => dataset.yearValues.slice(Math.max(0, dataset.yearValues.length - BENCHMARK_YEAR_COUNT));
const addStepDuration = (steps, name, durationMs) => {
	const existing = steps.find((step) => step.name === name);
	if (existing) existing.durationMs += durationMs;
	else steps.push({ name, durationMs });
};
${body}
}`;
}

async function runBench<T>(page: Page, fnBody: string): Promise<T> {
	await page.goto('/app');
	const baseUrl = page.url();
	const wrapper = new Function('arg',
		`return (${createBenchFn(fnBody)})(arg)`,
	);
	return await page.evaluate(wrapper as any, { bUrl: baseUrl }) as T;
}

const PARITY_BODY = `
const steps = [];
const loadStart = performance.now();
const dataset = await loadAppDataset('synthetic-200');
steps.push({ name: 'dataset-load', durationMs: Math.round(performance.now() - loadStart) });
invalidateConeIntersectionCache();

const testedYears = resolveBenchmarkYears(dataset);
	const input = { preparedDataset: dataset, year: testedYears[0], testedYears, angularPrecisionDeg: BENCHMARK_ANGULAR_PRECISION_DEG, restrictionMode: 'country-and-cones', coneLengthMeters: BENCHMARK_CONE_LENGTH_METERS, projectionStart: APP_DEFAULT_PROJECTION, projectionEnd: APP_DEFAULT_PROJECTION, projectionPercent: 50, projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS, projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS };

console.log('parity:webgl2:start');
const referenceDesc = await computeCones(input);
console.log('parity:webgl2:reference-done');

const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
document.body.appendChild(canvas);
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
if (!gl) { canvas.remove(); return { steps, cityCount: 0, azimuthSampleCount: ${AZIMUTH_5DEG}, maxUvError: 0, maxRawRimError: 0 }; }

const staticTown = computeStaticTownPrecomputeCpu(dataset, { sectorCount: BENCHMARK_SECTOR_COUNT, neighborLimit: BENCHMARK_NEIGHBOR_LIMIT });
const annualDynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline);
const dynamicTown = annualDynamicTown.get(input.year);
if (!dynamicTown) throw new Error(`Missing dynamic town for year ${input.year}`);
const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);

const coneEngine = new WebGl2ConeGpuEngine(null, gl);
let stageStart = performance.now();
await coneEngine.prepareCombinedRawFinal(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
addStepDuration(steps, 'combined-raw-final-prepare', Math.round(performance.now() - stageStart));

const finalUniforms = { cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, restrictionMode: 3, projectionStart: input.projectionStart, projectionEnd: input.projectionEnd, projectionPercent: input.projectionPercent, projectionStartSettings: input.projectionStartSettings, projectionEndSettings: input.projectionEndSettings };

for (const year of input.testedYears) {
	const yearDynamicTown = annualDynamicTown.get(year);
	if (!yearDynamicTown) throw new Error(`Missing dynamic town for year ${year}`);
	stageStart = performance.now();
	await coneEngine.dispatchCombinedRawFinal(cityMatrices, yearDynamicTown.roadAlpha, yearDynamicTown.citiesDict, yearDynamicTown.cityLinks, 0.2617993878, finalUniforms, null, null);
	addStepDuration(steps, 'combined-raw-final-dispatch-readback', Math.round(performance.now() - stageStart));
}

console.log('parity:webgl2:gpu-dispatch-done');
const gpuDesc = await computeCones(input, coneEngine);
console.log('parity:webgl2:gpu-done');

let maxUvError = 0;
const uvComponentError = (cpu, gpu, wrapLongitude) => {
	const d = Math.abs((cpu ?? 0) - (gpu ?? 0));
	return wrapLongitude ? Math.min(d, 1 - d) : d;
};
for (let ci = 0; ci < dataset.cities.length && ci < gpuDesc.length; ci++) {
	const cd = referenceDesc[ci], gd = gpuDesc[ci];
	if (!cd || !gd) continue;
	for (let k = 0; k < (${AZIMUTH_5DEG} + 1) * 2; k++) {
		const e = uvComponentError(cd.uvs[k], gd.uvs[k], k % 2 === 0);
		if (e > maxUvError) maxUvError = e;
	}
}

let maxRawRimError = 0;
  const rawReference = buildRawConePrecomputeFixture(staticTown, dynamicTown, { azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters });
for (let ci = 0; ci < dataset.cities.length; ci++) {
	for (let k = 0; k < ${AZIMUTH_5DEG} * 4; k++) {
		const cpuVal = rawReference.rawConeRimEcef[ci * ${AZIMUTH_5DEG} * 4 + k] ?? 0;
		const gpuVal = gpuDesc.geometry[ci * ${AZIMUTH_5DEG} * 4 + k] ?? 0;
		const d = Math.abs(cpuVal - gpuVal);
		if (d > maxRawRimError) maxRawRimError = d;
	}
}

coneEngine.dispose(); gl.getExtension('WEBGL_lose_context')?.loseContext(); canvas.remove();
return { steps, cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, maxUvError, maxRawRimError };
`;

test.describe.configure({ mode: 'serial' });

test('benchmarks parity reference vs GPU on 200 cities', async ({ page }) => {
	test.setTimeout(300_000);
	const results: ParityBenchmarkReport[] = [];

	console.log('Running parity benchmark on 200 cities...');

	console.log('Running webgl2-combined-raw-final parity benchmark...');
	try {
		const result = await runBench<ParityBenchmarkReport>(page, PARITY_BODY);
		if (result && result.cityCount > 0) {
			results.push(result);
			console.log(`  webgl2-combined-raw-final: maxUVError=${result.maxUvError.toExponential(3)}, maxRawRimError=${result.maxRawRimError.toFixed(3)}m`);
		} else {
			console.log('  webgl2-combined-raw-final: skipped (not available)');
		}
	} catch (err) {
		console.log(`  webgl2-combined-raw-final: error (${(err as Error).message})`);
	}

	mkdirSync(BENCHMARK_ROOT, { recursive: true });
	writeFileSync(JSON_REPORT_PATH, `${JSON.stringify(results, null, 2)}\n`, 'utf8');

	const mdLines: string[] = [];
	mdLines.push('# Parity Benchmark - 200 Cities', '');
	mdLines.push('Dataset: synthetic-200 (200 cities, synthetic data)', '');
	mdLines.push('## Configuration', '');
	mdLines.push(`- Cities: ${BENCHMARK_CITIES}`);
	mdLines.push(`- Years: ${BENCHMARK_YEAR_COUNT}`);
	mdLines.push(`- Azimuth samples: ${AZIMUTH_5DEG} (5° precision)`);
	mdLines.push(`- Cone length: ${BENCHMARK_CONE_LENGTH_METERS}m`);
	mdLines.push('');

	mdLines.push('## Profiles', '');
	mdLines.push('| Profile | UV max error | Raw rim max error (m) |');
	mdLines.push('| --- | ---: | ---: |');
	for (const r of results) {
		mdLines.push(`| webgl2-combined-raw-final | ${r.maxUvError.toExponential(3)} | ${r.maxRawRimError.toFixed(3)} |`);
	}
	mdLines.push('');

	mdLines.push('## Timing', '');
	for (const r of results) {
		mdLines.push('### webgl2-combined-raw-final');
		mdLines.push('```\n' + r.steps.map(s => `  ${s.name}: ${s.durationMs}ms`).join('\n') + '\n```');
		mdLines.push('');
	}

	writeFileSync(MD_REPORT_PATH, mdLines.join('\n'), 'utf8');

	console.log('\nParity results:');
	for (const result of results) {
		console.log(`  webgl2-combined-raw-final:`);
		console.log(`    UV max error: ${result.maxUvError.toExponential(3)}`);
		console.log(`    Raw rim max error: ${result.maxRawRimError.toFixed(3)}m`);
	}

	expect(results.length).toBeGreaterThanOrEqual(1);
	for (const result of results) {
		if (result.cityCount > 0) {
			expect(result.cityCount).toBe(BENCHMARK_CITIES);
			expect(result.maxUvError).toBeLessThan(1e-3);
			expect(result.maxRawRimError).toBeLessThan(10);
		}
	}
});
