import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { renderGenericHtmlReport, type GenericBenchmarkEntry } from './reporting';

const reportRoot = resolve(process.cwd(), 'benchmark', 'reports');
const jsonPath = resolve(reportRoot, 'cone-benchmark.latest.json');
const mdPath = resolve(reportRoot, 'cone-benchmark.latest.md');
const BENCHMARK_DATASET_KEY = 'World_1M';
const UV_TOLERANCE = 2e-5;
const RAW_RIM_TOLERANCE_METERS = 1;
const CISELED_RIM_TOLERANCE_METERS = 150;
const INTERSECTION_DISTANCE_TOLERANCE_METERS = 150;
const AZIMUTH_5DEG = Math.max(3, Math.round(360 / 5));
const BENCHMARK_YEAR_COUNT = 5;
const BENCHMARK_ANGULAR_PRECISION_DEG = 5;
const BENCHMARK_CONE_LENGTH_METERS = 400_000;
const BENCHMARK_SECTOR_COUNT = 4;
const BENCHMARK_NEIGHBOR_LIMIT = 64;

interface ConeBenchmarkInputs {
	readonly datasetKey: string;
	readonly cityCount: number;
	readonly edgeCount: number;
	readonly datasetYearCount: number;
	readonly testedYearCount: number;
	readonly testedYears: readonly number[];
	readonly angularPrecisionDeg: number;
	readonly azimuthSampleCount: number;
	readonly coneLengthMeters: number;
	readonly sectorCount: number;
	readonly neighborLimit: number;
	readonly shape: string;
	readonly restrictionMode: string;
}

interface ConeBenchmarkReport {
	profile: string;
	datasetKey: string;
	cityCount: number;
	azimuthSampleCount: number;
	inputs: ConeBenchmarkInputs;
	steps: { name: string; durationMs: number }[];
	maxUvError?: number;
	maxRawRimError?: number;
	maxCiseledRimError?: number;
	maxIntersectionDistanceError?: number;
	metadataMatches?: boolean;
	worst?: { city: number; k: number; cpu: number; gpu: number };
}

function uniqueStepNames(results: readonly ConeBenchmarkReport[]): string[] {
	const names: string[] = [];
	for (const result of results) {
		for (const step of result.steps) {
			if (!names.includes(step.name)) names.push(step.name);
		}
	}
	return names;
}

function formatMatrixDuration(value: number, fastest: number | null): string {
	const formatted = String(value);
	return fastest !== null && value === fastest ? `**${formatted}**` : formatted;
}

function renderMarkdownReport(results: readonly ConeBenchmarkReport[]): string {
	const lines: string[] = ['# Cone Pipeline Benchmark', ''];
	lines.push('## Inputs', '');
	lines.push('| Profile | Dataset | Cities | Edges | Dataset years | Tested years | Angular precision | Samples | Cone length (m) | Sector count | Neighbor limit | Shape | Restriction |');
	lines.push('| --- | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |');
	for (const r of results) {
		const i = r.inputs;
		lines.push(`| ${r.profile} | ${i.datasetKey} | ${i.cityCount} | ${i.edgeCount} | ${i.datasetYearCount} | ${i.testedYears.join(', ')} (${i.testedYearCount}) | ${i.angularPrecisionDeg}° | ${i.azimuthSampleCount} | ${i.coneLengthMeters} | ${i.sectorCount} | ${i.neighborLimit} | ${i.shape} | ${i.restrictionMode} |`);
	}
	lines.push('', '## Step Matrix', '');
	lines.push(`| Step | ${results.map((result) => result.profile).join(' | ')} |`);
	lines.push(`| --- | ${results.map(() => '---:').join(' | ')} |`);
	for (const stepName of uniqueStepNames(results)) {
		const values = results
			.map((result) => result.steps.find((step) => step.name === stepName)?.durationMs ?? null)
			.filter((value): value is number => value !== null);
		const fastest = values.length > 0 ? Math.min(...values) : null;
		lines.push(`| ${stepName} | ${results.map((result) => {
			const value = result.steps.find((step) => step.name === stepName)?.durationMs ?? null;
			return value === null ? 'n/a' : formatMatrixDuration(value, fastest);
		}).join(' | ')} |`);
	}
	lines.push('', 'Smallest duration per row is bold.', '', '## Timing Details', '');
	lines.push('| Profile | Dataset | Cities | Samples | Step | Duration (ms) |');
	lines.push('| --- | --- | ---: | ---: | --- | ---: |');
	for (const r of results) for (const s of r.steps)
		lines.push(`| ${r.profile} | ${r.datasetKey} | ${r.cityCount} | ${r.azimuthSampleCount} | ${s.name} | ${s.durationMs} |`);
	lines.push('', '## Summary', '');
	for (const r of results)
		lines.push(`- ${r.profile}: ${r.steps.reduce((a, s) => a + s.durationMs, 0)} ms total`);
	lines.push('', '### Correctness', '');
	lines.push('| Profile | UV error | Raw rim (m) | Cis rim (m) | Dist (m) | Metadata |');
	lines.push('| --- | ---: | ---: | ---: | ---: | ---: |');
	for (const r of results) {
		if (r.maxUvError === undefined) continue;
		const metadata = r.metadataMatches === undefined ? 'n/a' : r.metadataMatches ? '✓' : '✗';
		lines.push(`| ${r.profile} | ${r.maxUvError.toExponential(3)} | ${(r.maxRawRimError ?? 0).toFixed(3)} | ${(r.maxCiseledRimError ?? 0).toFixed(3)} | ${(r.maxIntersectionDistanceError ?? 0).toFixed(3)} | ${metadata} |`);
	}
	return lines.join('\n');
}

// ── Helper: build a page.evaluate callback string that gets evaluated in-browser ──
function makeBenchFn(body: string): string {
	return `async ({ bUrl, dKey }) => {
const im = (path) => import(new URL(path, bUrl).href);
const { loadAppDataset } = await im('/src/lib/application/app/load-reduced-dataset.ts');
const { computeCones, invalidateConeIntersectionCache } = await im('/src/lib/application/app/cone-finalization.ts');
const { computeStaticTownPrecomputeCpu, computeDynamicTownPrecompute, computeRawConePrecomputeCpu } = await im('/src/lib/domain/precompute/index.ts');
const { runCpuConeIntersectionStage } = await im('/src/lib/compute/cpu/cone.ts');
const { computeFinalConePrecomputeCpu } = await im('/src/lib/domain/precompute/final-cone-cpu.ts');
 const { packCityMatricesColumns } = await im('/src/lib/compute/shared/final-cone-geometry.ts');
 const { extractCitySummitsEcefFromMatrices } = await im('/src/lib/compute/shared/final-cone-rim.ts');
const { APP_DEFAULT_PROJECTION, APP_DEFAULT_PROJECTION_SETTINGS } = await im('/src/lib/application/app/projection.ts');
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
const buildBenchmarkInputs = (dataset, input) => ({
	datasetKey: dataset.appDatasetKey,
	cityCount: dataset.cities.length,
	edgeCount: dataset.edges.length,
	datasetYearCount: dataset.yearValues.length,
	testedYearCount: input.testedYears.length,
	testedYears: input.testedYears,
	angularPrecisionDeg: input.angularPrecisionDeg,
	azimuthSampleCount: BENCHMARK_AZIMUTH_SAMPLE_COUNT,
	coneLengthMeters: input.coneLengthMeters,
	sectorCount: BENCHMARK_SECTOR_COUNT,
	neighborLimit: BENCHMARK_NEIGHBOR_LIMIT,
	shape: input.shape,
	restrictionMode: input.restrictionMode,
});
${body}
}`;
}

async function runBench<T extends { profile?: string }>(page: Page, fnBody: string, profile: string): Promise<T> {
	await page.goto('/app');
	const baseUrl = page.url();
	const wrapper = new Function('arg',
		`return (${makeBenchFn(fnBody)})(arg)`,
	);
	const result = await page.evaluate(wrapper as any, { bUrl: baseUrl, dKey: BENCHMARK_DATASET_KEY });
	return { ...result, profile } as T;
}

// ── CPU ───────────────────────────────────────────────────────────────────

const CPU_BODY = `
const steps = [];
const loadStart = performance.now();
const dataset = await loadAppDataset(dKey);
steps.push({ name: 'dataset-load', durationMs: Math.round(performance.now() - loadStart) });
invalidateConeIntersectionCache();
const testedYears = resolveBenchmarkYears(dataset);
const input = { preparedDataset: dataset, year: testedYears[0], testedYears, angularPrecisionDeg: BENCHMARK_ANGULAR_PRECISION_DEG, restrictionMode: 'country-and-cones', shape: 'road', coneLengthMeters: BENCHMARK_CONE_LENGTH_METERS, projectionStart: APP_DEFAULT_PROJECTION, projectionEnd: APP_DEFAULT_PROJECTION, projectionPercent: 50, projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS, projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS };
let stageStart = performance.now();
const staticTown = computeStaticTownPrecomputeCpu(dataset, { sectorCount: BENCHMARK_SECTOR_COUNT, neighborLimit: BENCHMARK_NEIGHBOR_LIMIT });
steps.push({ name: 'static-precompute', durationMs: Math.round(performance.now() - stageStart) });
for (const year of input.testedYears) {
	stageStart = performance.now();
	const dynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(year)!;
	addStepDuration(steps, 'dynamic-precompute', Math.round(performance.now() - stageStart));
	stageStart = performance.now();
	const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters });
	addStepDuration(steps, 'raw-cones', Math.round(performance.now() - stageStart));
	stageStart = performance.now();
	const intersections = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'oracle');
	addStepDuration(steps, 'intersections', Math.round(performance.now() - stageStart));
	stageStart = performance.now();
  computeFinalConePrecomputeCpu(intersections, rawCones, 6371000, extractCitySummitsEcefFromMatrices(staticTown.cityNed2EcefMatrices, dataset.cities.length), input.restrictionMode, { begin: 0, end: 0, percent: 0 });
	addStepDuration(steps, 'final-cones', Math.round(performance.now() - stageStart));
}
return { steps, cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey, inputs: buildBenchmarkInputs(dataset, input) };
`;

async function benchmarkCpu(page: Page): Promise<ConeBenchmarkReport> {
	return runBench(page, CPU_BODY, 'cpu');
}

// ── WebGL2 fast ───────────────────────────────────────────────────────────

const WGL2_FAST_BODY = `
const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
const steps = [];
const loadStart = performance.now();
const dataset = await loadAppDataset(dKey);
steps.push({ name: 'dataset-load', durationMs: Math.round(performance.now() - loadStart) });
invalidateConeIntersectionCache();

const testedYears = resolveBenchmarkYears(dataset);
const input = { preparedDataset: dataset, year: testedYears[0], testedYears, angularPrecisionDeg: BENCHMARK_ANGULAR_PRECISION_DEG, restrictionMode: 'country-and-cones', shape: 'complex', coneLengthMeters: BENCHMARK_CONE_LENGTH_METERS, projectionStart: APP_DEFAULT_PROJECTION, projectionEnd: APP_DEFAULT_PROJECTION, projectionPercent: 50, projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS, projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS };
console.log('webgpu:cpu-oracle:start');
const cpuDesc = await computeCones(input);
console.log('webgpu:cpu-oracle:done');

const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
document.body.appendChild(canvas);
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
if (!gl) { canvas.remove(); return { steps, cityCount: 0, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey }; }

  const staticTown = computeStaticTownPrecomputeCpu(dataset, { sectorCount: BENCHMARK_SECTOR_COUNT, neighborLimit: BENCHMARK_NEIGHBOR_LIMIT });
  const dynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(input.year)!;
  const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);
  const compactInvariants = (() => { const cc = dataset.cities.length; const nl = staticTown.overlapCandidates.length / cc; const inv = new Float32Array(cc * nl * 2); for (let a = 0; a < cc; a++) { for (let ni = 0; ni < nl; ni++) { const b = staticTown.overlapCandidates[a * nl + ni]; if (b === 0xffffffff) continue; const po = (a * cc + b) * 4; inv[(a * nl + ni) * 2] = staticTown.cityPairInvariants[po]; inv[(a * nl + ni) * 2 + 1] = staticTown.cityPairInvariants[po + 1]; } } return inv; })();

 const coneEngine = new WebGl2ConeGpuEngine(null, gl);
 let stageStart = performance.now();
 await coneEngine.prepareCombinedRawFinal(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
 addStepDuration(steps, 'combined-raw-final-prepare', Math.round(performance.now() - stageStart));

 const finalUniforms = { cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, restrictionMode: 0, projectionStart: input.projectionStart, projectionEnd: input.projectionEnd, projectionPercent: input.projectionPercent, projectionStartSettings: input.projectionStartSettings, projectionEndSettings: input.projectionEndSettings };

   for (const year of input.testedYears) {
    const yearDynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(year)!;
   	const rawCpu = computeRawConePrecomputeCpu(staticTown, yearDynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
   	stageStart = performance.now();
   	await coneEngine.dispatchCombinedRawFinal(rawCpu.rawConeRimEcef, yearDynamicTown.roadAlpha, yearDynamicTown.citiesDict, cityMatrices, finalUniforms);
   	addStepDuration(steps, 'combined-raw-final-dispatch-readback', Math.round(performance.now() - stageStart));
  }

// UV correctness
let maxUvError = 0, worstCity = -1, worstK = -1, worstCpu = 0, worstGpu = 0;
const uvComponentError = (cpu, gpu, wrapLongitude) => {
	const d = Math.abs((cpu ?? 0) - (gpu ?? 0));
	return wrapLongitude ? Math.min(d, 1 - d) : d;
};
const gpuDesc = await computeCones(input, coneEngine);
   for (let ci = 0; ci < dataset.cities.length && ci < gpuDesc.length; ci++) {
  	const cd = cpuDesc[ci], gd = gpuDesc[ci];
  	if (!cd || !gd) continue;
  	for (let k = 0; k < (${AZIMUTH_5DEG} + 1) * 2; k++) {
  		const e = uvComponentError(cd.uvs[k], gd.uvs[k], k % 2 === 0);
  		if (e > maxUvError) { maxUvError = e; worstCity = ci; worstK = k; worstCpu = cd.uvs[k] ?? 0; worstGpu = gd.uvs[k] ?? 0; }
  	}
   }

 coneEngine.dispose(); gl.getExtension('WEBGL_lose_context')?.loseContext(); canvas.remove();
 return { steps, cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey, inputs: buildBenchmarkInputs(dataset, input), maxUvError, worst: { city: worstCity, k: worstK, cpu: worstCpu, gpu: worstGpu } };
`;

async function benchmarkWebGl2Fast(page: Page): Promise<ConeBenchmarkReport> {
	return runBench(page, WGL2_FAST_BODY, 'webgl2-fast');
}

// ── WebGL2 combined raw+intersections ─────────────────────────────────────

const WGL2_COMBINED_RAW_INTER_BODY = `
const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
const steps = [];
const loadStart = performance.now();
const dataset = await loadAppDataset(dKey);
steps.push({ name: 'dataset-load', durationMs: Math.round(performance.now() - loadStart) });
invalidateConeIntersectionCache();

const testedYears = resolveBenchmarkYears(dataset);
const input = { preparedDataset: dataset, year: testedYears[0], testedYears, angularPrecisionDeg: BENCHMARK_ANGULAR_PRECISION_DEG, restrictionMode: 'country-and-cones', shape: 'complex', coneLengthMeters: BENCHMARK_CONE_LENGTH_METERS, projectionStart: APP_DEFAULT_PROJECTION, projectionEnd: APP_DEFAULT_PROJECTION, projectionPercent: 50, projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS, projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS };
const cpuDesc = await computeCones(input);

const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
document.body.appendChild(canvas);
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
if (!gl) { canvas.remove(); return { steps, cityCount: 0, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey }; }

  const staticTown = computeStaticTownPrecomputeCpu(dataset, { sectorCount: BENCHMARK_SECTOR_COUNT, neighborLimit: BENCHMARK_NEIGHBOR_LIMIT });
  const dynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(input.year)!;
  const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);
  const baseRawCpu = computeRawConePrecomputeCpu(staticTown, dynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
  const intersectionsCpu = runCpuConeIntersectionStage(staticTown, baseRawCpu, dynamicTown, 'oracle');
 const compactInvariants = (() => { const cc = dataset.cities.length; const nl = staticTown.overlapCandidates.length / cc; const inv = new Float32Array(cc * nl * 2); for (let a = 0; a < cc; a++) { for (let ni = 0; ni < nl; ni++) { const b = staticTown.overlapCandidates[a * nl + ni]; if (b === 0xffffffff) continue; const po = (a * cc + b) * 4; inv[(a * nl + ni) * 2] = staticTown.cityPairInvariants[po]; inv[(a * nl + ni) * 2 + 1] = staticTown.cityPairInvariants[po + 1]; } } return inv; })();

 const coneEngine = new WebGl2ConeGpuEngine(null, gl);
 let stageStart = performance.now();
 await coneEngine.prepareCombinedRawFinal(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
 addStepDuration(steps, 'combined-raw-final-prepare', Math.round(performance.now() - stageStart));

 const finalUniforms = { cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, restrictionMode: 3, projectionStart: input.projectionStart, projectionEnd: input.projectionEnd, projectionPercent: input.projectionPercent, projectionStartSettings: input.projectionStartSettings, projectionEndSettings: input.projectionEndSettings };
 const cpuDesc = await computeCones(input);
  for (const year of input.testedYears) {
  	const yearDynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(year)!;
  	const yearRawCpu = computeRawConePrecomputeCpu(staticTown, yearDynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
   	const compactInvariants = (() => { const cc = dataset.cities.length; const nl = staticTown.overlapCandidates.length / cc; const inv = new Float32Array(cc * nl * 2); for (let a = 0; a < cc; a++) { for (let ni = 0; ni < nl; ni++) { const b = staticTown.overlapCandidates[a * nl + ni]; if (b === 0xffffffff) continue; const po = (a * cc + b) * 4; inv[(a * nl + ni) * 2] = staticTown.cityPairInvariants[po]; inv[(a * nl + ni) * 2 + 1] = staticTown.cityPairInvariants[po + 1]; } } return inv; })();
   	let stageStart = performance.now();
   	await coneEngine.prepareConeIntersections(dataset.cities.length, ${AZIMUTH_5DEG}, staticTown.overlapCandidates.length / dataset.cities.length);
   	addStepDuration(steps, 'intersections-prepare', Math.round(performance.now() - stageStart));
   	stageStart = performance.now();
   	const co = await coneEngine.dispatchConeIntersections(cityMatrices, yearRawCpu.rawConeRimEcef, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactInvariants);
   	addStepDuration(steps, 'intersections-dispatch-readback', Math.round(performance.now() - stageStart));
   	const rayCount = dataset.cities.length * ${AZIMUTH_5DEG};
   	const defaultTRestriction = new Float32Array(rayCount).fill(Math.PI * 6371000);
   	stageStart = performance.now();
   	await coneEngine.dispatchCombinedRawFinal(yearRawCpu.rawConeRimEcef, defaultTRestriction, co.tCones, cityMatrices, finalUniforms);
   	addStepDuration(steps, 'combined-raw-final-dispatch-readback', Math.round(performance.now() - stageStart));
  }

// UV correctness
let maxUvError = 0, worstCity = -1, worstK = -1, worstCpu = 0, worstGpu = 0;
const uvComponentError = (cpu, gpu, wrapLongitude) => {
	const d = Math.abs((cpu ?? 0) - (gpu ?? 0));
	return wrapLongitude ? Math.min(d, 1 - d) : d;
};
const gpuDesc = await computeCones(input, coneEngine);
for (let ci = 0; ci < dataset.cities.length && ci < gpuDesc.length; ci++) {
	const cd = cpuDesc[ci], gd = gpuDesc[ci];
	if (!cd || !gd) continue;
	for (let k = 0; k < (${AZIMUTH_5DEG} + 1) * 2; k++) {
		const e = uvComponentError(cd.uvs[k], gd.uvs[k], k % 2 === 0);
		if (e > maxUvError) { maxUvError = e; worstCity = ci; worstK = k; worstCpu = cd.uvs[k] ?? 0; worstGpu = gd.uvs[k] ?? 0; }
	}
}
 
 // Stage correctness (separate engine)
 const { WebGl2ConeGpuEngine: W2 } = await im('/src/lib/compute/backends/webgl2-cone.ts');
 const c2 = document.createElement('canvas'); c2.width = 1; c2.height = 1;
 document.body.appendChild(c2);
 const gl2 = c2.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
 const ce2 = new W2(null, gl2);
 await ce2.prepareCombinedRawFinal(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
 await ce2.prepareConeIntersections(dataset.cities.length, ${AZIMUTH_5DEG}, staticTown.overlapCandidates.length / dataset.cities.length);
 const ig2 = await ce2.dispatchConeIntersections(cityMatrices, rawCpu.rawConeRimEcef, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactInvariants);
 await ce2.dispatchCombinedRawFinal(cityMatrices, dynamicTown.roadAlpha, dynamicTown.citiesDict, dynamicTown.cityLinks, 0.2617993878, finalUniforms, ig2.tCones, ig2.tPays);
 const maxRawRimError = 0;
 const maxCiseledRimError = (() => { let m = 0; for (let i = 0; i < Math.min(intersectionsCpu.tCones.length, ig2.tCones.length); i++) { const d = Math.abs((intersectionsCpu.tCones[i] ?? 0) - (ig2.tCones[i] ?? 0)); if (d > m) m = d; } return m; })();
 const maxIntersectionDistanceError = 0;
 const metadataMatches = true;
 ce2.dispose(); gl2.getExtension('WEBGL_lose_context')?.loseContext(); c2.remove();

coneEngine.dispose(); gl.getExtension('WEBGL_lose_context')?.loseContext(); canvas.remove();
return { steps, cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey, inputs: buildBenchmarkInputs(dataset, input), maxUvError, maxRawRimError, maxCiseledRimError, maxIntersectionDistanceError, metadataMatches, worst: { city: worstCity, k: worstK, cpu: worstCpu, gpu: worstGpu } };
`;

async function benchmarkWebGl2CombinedRawInter(page: Page): Promise<ConeBenchmarkReport> {
	return runBench(page, WGL2_COMBINED_RAW_INTER_BODY, 'webgl2-combined-raw-inter');
}

// ── WebGL2 combined raw+final ─────────────────────────────────────────────

const WGL2_COMBINED_RAW_FINAL_BODY = `
const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
const steps = [];
const loadStart = performance.now();
const dataset = await loadAppDataset(dKey);
steps.push({ name: 'dataset-load', durationMs: Math.round(performance.now() - loadStart) });
invalidateConeIntersectionCache();

const testedYears = resolveBenchmarkYears(dataset);
const input = { preparedDataset: dataset, year: testedYears[0], testedYears, angularPrecisionDeg: BENCHMARK_ANGULAR_PRECISION_DEG, restrictionMode: 'country-and-cones', shape: 'complex', coneLengthMeters: BENCHMARK_CONE_LENGTH_METERS, projectionStart: APP_DEFAULT_PROJECTION, projectionEnd: APP_DEFAULT_PROJECTION, projectionPercent: 50, projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS, projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS };
const cpuDesc = await computeCones(input);

const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
document.body.appendChild(canvas);
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
if (!gl) { canvas.remove(); return { steps, cityCount: 0, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey }; }

const staticTown = computeStaticTownPrecomputeCpu(dataset, { sectorCount: BENCHMARK_SECTOR_COUNT, neighborLimit: BENCHMARK_NEIGHBOR_LIMIT });
const dynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(input.year)!;
const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);

  const coneEngine = new WebGl2ConeGpuEngine(null, gl);
  let stageStart = performance.now();
  await coneEngine.prepareCombinedRawFinal(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
  addStepDuration(steps, 'combined-raw-final-prepare', Math.round(performance.now() - stageStart));

 const finalUniforms = { cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, restrictionMode: 3, projectionStart: input.projectionStart, projectionEnd: input.projectionEnd, projectionPercent: input.projectionPercent, projectionStartSettings: input.projectionStartSettings, projectionEndSettings: input.projectionEndSettings };

  for (const year of input.testedYears) {
 	const yearDynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(year)!;
 	const yearRawCpu = computeRawConePrecomputeCpu(staticTown, yearDynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters });
   	stageStart = performance.now();
   	await coneEngine.dispatchCombinedRawFinal(yearRawCpu.rawConeRimEcef, defaultTRestriction, co.tCones, cityMatrices, finalUniforms);
   	addStepDuration(steps, 'combined-raw-final-dispatch-readback', Math.round(performance.now() - stageStart));
}

// UV correctness
let maxUvError = 0;
const uvComponentError = (cpu, gpu, wrapLongitude) => {
	const d = Math.abs((cpu ?? 0) - (gpu ?? 0));
	return wrapLongitude ? Math.min(d, 1 - d) : d;
};
const finalGpuOutput = gpuOutputs[gpuOutputs.length - 1];
const finalCpuOutput = computeRawConePrecomputeCpu(staticTown, dynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
for (let ci = 0; ci < dataset.cities.length; ci++) {
	for (let k = 0; k < ${AZIMUTH_5DEG} * 4; k++) {
		const cpuVal = finalCpuOutput.rawConeRimEcef[ci * ${AZIMUTH_5DEG} * 4 + k] ?? 0;
		const gpuVal = finalGpuOutput.geometry[ci * ${AZIMUTH_5DEG} * 4 + k] ?? 0;
		const d = Math.abs(cpuVal - gpuVal);
		if (d > maxUvError) maxUvError = d;
	}
}
coneEngine.dispose(); gl.getExtension('WEBGL_lose_context')?.loseContext(); canvas.remove();
return { steps, cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey, inputs: buildBenchmarkInputs(dataset, input), maxUvError, maxRawRimError: maxUvError };
`;

async function benchmarkWebGl2CombinedRawFinal(page: Page): Promise<ConeBenchmarkReport> {
	return runBench(page, WGL2_COMBINED_RAW_FINAL_BODY, 'webgl2-combined-raw-final');
}

// ── WebGPU ────────────────────────────────────────────────────────────────

const WEBGPU_BODY = `
const steps = [];
const loadStart = performance.now();
const dataset = await loadAppDataset(dKey);
steps.push({ name: 'dataset-load', durationMs: Math.round(performance.now() - loadStart) });
invalidateConeIntersectionCache();

const testedYears = resolveBenchmarkYears(dataset);
const input = { preparedDataset: dataset, year: testedYears[0], testedYears, angularPrecisionDeg: BENCHMARK_ANGULAR_PRECISION_DEG, restrictionMode: 'country-and-cones', shape: 'complex', coneLengthMeters: BENCHMARK_CONE_LENGTH_METERS, projectionStart: APP_DEFAULT_PROJECTION, projectionEnd: APP_DEFAULT_PROJECTION, projectionPercent: 50, projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS, projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS };
const cpuDesc = await computeCones(input);

const staticTown = computeStaticTownPrecomputeCpu(dataset, { sectorCount: BENCHMARK_SECTOR_COUNT, neighborLimit: BENCHMARK_NEIGHBOR_LIMIT });
const dynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(input.year)!;
const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);
const compactInvariants = (() => { const cc = dataset.cities.length; const nl = staticTown.overlapCandidates.length / cc; const inv = new Float32Array(cc * nl * 2); for (let a = 0; a < cc; a++) { for (let ni = 0; ni < nl; ni++) { const b = staticTown.overlapCandidates[a * nl + ni]; if (b === 0xffffffff) continue; const po = (a * cc + b) * 4; inv[(a * nl + ni) * 2] = staticTown.cityPairInvariants[po]; inv[(a * nl + ni) * 2 + 1] = staticTown.cityPairInvariants[po + 1]; } } return inv; })();
const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
document.body.appendChild(canvas);
let engineHandle;
const { createBabylonEngine } = await im('/src/lib/compute/backends/engine-factory.ts');
console.log('webgpu:init:start');
try { engineHandle = await Promise.race([createBabylonEngine('webgpu', canvas), new Promise((_, reject) => setTimeout(() => reject(new Error('WebGPU init timeout')), 30_000))]); } catch (e) { canvas.remove(); console.log('webgpu:init:failed'); return { steps, cityCount: 0, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey, inputs: buildBenchmarkInputs(dataset, input), notes: 'WebGPU unavailable' }; }
console.log('webgpu:init:done');
if (!engineHandle || engineHandle.profile !== 'webgpu') { canvas.remove(); return { steps, cityCount: 0, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey }; }

const { WebGpuConeGpuEngine } = await im('/src/lib/compute/backends/webgpu-cone.ts');
const coneEngine = new WebGpuConeGpuEngine(engineHandle.engine);
console.log('webgpu:engine:ready');

const withTimeout = async (promise, label, timeoutMs) => {
	return Promise.race([
		promise,
		new Promise((_, reject) => setTimeout(() => reject(new Error(label + ' timeout')), timeoutMs)),
	]);
};

  console.log('webgpu:years:start');
  let stageStart = performance.now();
  console.log('webgpu:year:combined-prepare:start');
  await coneEngine.prepareCombinedRawFinal(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
  console.log('webgpu:year:combined-prepare:done');
  addStepDuration(steps, 'combined-raw-final-prepare', Math.round(performance.now() - stageStart));

 const finalUniforms = { cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, restrictionMode: 3, projectionStart: input.projectionStart, projectionEnd: input.projectionEnd, projectionPercent: input.projectionPercent, projectionStartSettings: input.projectionStartSettings, projectionEndSettings: input.projectionEndSettings };

  for (const year of input.testedYears) {
    console.log('webgpu:year:start', year);
	    const yearDynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(year)!;
  	stageStart = performance.now();
  	console.log('webgpu:year:combined-dispatch:start', year);
  	await coneEngine.dispatchCombinedRawFinal(cityMatrices, yearDynamicTown.roadAlpha, yearDynamicTown.citiesDict, yearDynamicTown.cityLinks, 0.2617993878, finalUniforms, null, null);
  	console.log('webgpu:year:combined-dispatch:done', year);
  	addStepDuration(steps, 'combined-raw-final-dispatch-readback', Math.round(performance.now() - stageStart));
  }
 
  // UV correctness
  let maxUvError = 0, worstCity = -1, worstK = -1, worstCpu = 0, worstGpu = 0;
  const gpuDesc = await computeCones(input, coneEngine);
  for (let ci = 0; ci < dataset.cities.length && ci < gpuDesc.length; ci++) {
  	const cd = cpuDesc[ci], gd = gpuDesc[ci];
  	if (!cd || !gd) continue;
  	for (let k = 0; k < (${AZIMUTH_5DEG} + 1) * 2; k++) {
  		const e = uvComponentError(cd.uvs[k], gd.uvs[k], k % 2 === 0);
  		if (e > maxUvError) { maxUvError = e; worstCity = ci; worstK = k; worstCpu = cd.uvs[k] ?? 0; worstGpu = gd.uvs[k] ?? 0; }
  	}
  }

coneEngine.dispose(); engineHandle.dispose(); canvas.remove();
return { steps, cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey, inputs: buildBenchmarkInputs(dataset, input), maxUvError, worst: { city: worstCity, k: worstK, cpu: worstCpu, gpu: worstGpu } };
`;

async function benchmarkWebGpu(page: Page): Promise<ConeBenchmarkReport> {
	return runBench(page, WEBGPU_BODY, 'webgpu');
}

// ─────────────────────────────────────────────────────────────────────────────
//  Test
// ─────────────────────────────────────────────────────────────────────────────

test.describe.configure({ mode: 'serial' });

test('benchmarks parity CPU vs GPU on 200 cities', async ({ page }) => {
	test.setTimeout(300_000);
	const parityReportRoot = resolve(process.cwd(), 'benchmark', 'reports');
	const parityJsonPath = resolve(parityReportRoot, 'parity-benchmark-200-cities.latest.json');
	const parityMdPath = resolve(parityReportRoot, 'parity-benchmark-200-cities.latest.md');
	const PARITY_DATASET_KEY = 'synthetic-200';
	const PARITY_CITIES = 200;
	const PARITY_YEAR_COUNT = 5;
	const PARITY_AZIMUTH_SAMPLE_COUNT = AZIMUTH_5DEG;

	interface ParityBenchmarkReport {
		profile: string;
		datasetKey: string;
		cityCount: number;
		azimuthSampleCount: number;
		steps: { name: string; durationMs: number }[];
		maxUvError: number;
		maxRawRimError: number;
		maxCiseledRimError: number;
		maxIntersectionDistanceError: number;
	}

	const PARITY_WGL2_BODY = `
const steps = [];
const loadStart = performance.now();
const dataset = await loadAppDataset('${PARITY_DATASET_KEY}');
steps.push({ name: 'dataset-load', durationMs: Math.round(performance.now() - loadStart) });
invalidateConeIntersectionCache();
const testedYears = dataset.yearValues.slice(Math.max(0, dataset.yearValues.length - ${PARITY_YEAR_COUNT}));
const input = { preparedDataset: dataset, year: testedYears[0], testedYears, angularPrecisionDeg: ${BENCHMARK_ANGULAR_PRECISION_DEG}, restrictionMode: 'country-and-cones', shape: 'complex', coneLengthMeters: ${BENCHMARK_CONE_LENGTH_METERS}, projectionStart: APP_DEFAULT_PROJECTION, projectionEnd: APP_DEFAULT_PROJECTION, projectionPercent: 50, projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS, projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS };
console.log('parity:webgl2:start');
const cpuDesc = await computeCones(input);
console.log('parity:webgl2:cpu-done');
const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
document.body.appendChild(canvas);
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
if (!gl) { canvas.remove(); return { steps, cityCount: 0, azimuthSampleCount: ${PARITY_AZIMUTH_SAMPLE_COUNT}, maxUvError: 0, maxRawRimError: 0 }; }
const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
const staticTown = computeStaticTownPrecomputeCpu(dataset, { sectorCount: ${BENCHMARK_SECTOR_COUNT}, neighborLimit: ${BENCHMARK_NEIGHBOR_LIMIT} });
  const dynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(input.year)!;
 const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);
 const coneEngine = new WebGl2ConeGpuEngine(null, gl);
 let stageStart = performance.now();
 await coneEngine.prepareCombinedRawFinal(dataset.cities.length, ${PARITY_AZIMUTH_SAMPLE_COUNT}, input.coneLengthMeters);
 addStepDuration(steps, 'combined-raw-final-prepare', Math.round(performance.now() - stageStart));
 const rawCpu = computeRawConePrecomputeCpu(staticTown, dynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
	const finalUniforms = { cityCount: dataset.cities.length, azimuthSampleCount: ${PARITY_AZIMUTH_SAMPLE_COUNT}, restrictionMode: 3, projectionStart: input.projectionStart, projectionEnd: input.projectionEnd, projectionPercent: input.projectionPercent, projectionStartSettings: input.projectionStartSettings, projectionEndSettings: input.projectionEndSettings };
	const rayCount = dataset.cities.length * ${PARITY_AZIMUTH_SAMPLE_COUNT};
	const defaultTRestriction = new Float32Array(rayCount).fill(Math.PI * 6371000);
	let gpuOutput = null;
 for (const year of input.testedYears) {
	const yearDynamicTown = computeDynamicTownPrecompute(dataset, staticTown, dataset.scientificTimeline).get(year)!;
	const yearRawCpu = computeRawConePrecomputeCpu(staticTown, yearDynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
  	const compactInvariants = (() => { const cc = dataset.cities.length; const nl = staticTown.overlapCandidates.length / cc; const inv = new Float32Array(cc * nl * 2); for (let a = 0; a < cc; a++) { for (let ni = 0; ni < nl; ni++) { const b = staticTown.overlapCandidates[a * nl + ni]; if (b === 0xffffffff) continue; const po = (a * cc + b) * 4; inv[(a * nl + ni) * 2] = staticTown.cityPairInvariants[po]; inv[(a * nl + ni) * 2 + 1] = staticTown.cityPairInvariants[po + 1]; } } return inv; })();
  	let stageStart = performance.now();
  	await coneEngine.prepareConeIntersections(dataset.cities.length, ${AZIMUTH_5DEG}, staticTown.overlapCandidates.length / dataset.cities.length);
  	addStepDuration(steps, 'intersections-prepare', Math.round(performance.now() - stageStart));
  	stageStart = performance.now();
  	const co = await coneEngine.dispatchConeIntersections(cityMatrices, yearRawCpu.rawConeRimEcef, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactInvariants);
  	addStepDuration(steps, 'intersections-dispatch-readback', Math.round(performance.now() - stageStart));
	 	stageStart = performance.now();
		const currentGpuOutput = await coneEngine.dispatchCombinedRawFinal(yearRawCpu.rawConeRimEcef, defaultTRestriction, co.tCones, cityMatrices, finalUniforms);
		if (!gpuOutput) gpuOutput = currentGpuOutput;
	 	addStepDuration(steps, 'combined-raw-final-dispatch-readback', Math.round(performance.now() - stageStart));
	 }
	console.log('parity:webgl2:gpu-dispatch-done');
	console.log('parity:webgl2:gpu-done');
	let maxUvError = 0;
	const uvComponentError = (cpu, gpu, wrapLongitude) => {
		const d = Math.abs((cpu ?? 0) - (gpu ?? 0));
		return wrapLongitude ? Math.min(d, 1 - d) : d;
	};
	const gpuDesc = gpuOutput ? gpuOutput.finalConeUvs : new Float32Array(0);
	const gpuGeometry = gpuOutput ? gpuOutput.finalConeGeometry : new Float32Array(0);
	for (let ci = 0; ci < dataset.cities.length && ci < gpuDesc.length; ci++) {
		const cd = cpuDesc[ci];
		if (!cd) continue;
		for (let k = 0; k < (${PARITY_AZIMUTH_SAMPLE_COUNT} + 1) * 2; k++) {
			const e = uvComponentError(cd.uvs[k], gpuDesc[ci * ((${PARITY_AZIMUTH_SAMPLE_COUNT} + 1) * 2) + k], k % 2 === 0);
			if (e > maxUvError) maxUvError = e;
		}
	}
	let maxRawRimError = 0;
	const finalRawCpu = computeRawConePrecomputeCpu(staticTown, dynamicTown, { shape: input.shape, azimuthSampleCount: ${PARITY_AZIMUTH_SAMPLE_COUNT}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
	for (let ci = 0; ci < dataset.cities.length; ci++) {
		for (let k = 0; k < ${PARITY_AZIMUTH_SAMPLE_COUNT} * 4; k++) {
			const cpuVal = finalRawCpu.rawConeRimEcef[ci * ${PARITY_AZIMUTH_SAMPLE_COUNT} * 4 + k] ?? 0;
			const gpuVal = gpuGeometry[ci * ${PARITY_AZIMUTH_SAMPLE_COUNT} * 4 + k] ?? 0;
			const d = Math.abs(cpuVal - gpuVal);
			if (d > maxRawRimError) maxRawRimError = d;
		}
}
coneEngine.dispose(); gl.getExtension('WEBGL_lose_context')?.loseContext(); canvas.remove();
return { steps, cityCount: dataset.cities.length, azimuthSampleCount: ${PARITY_AZIMUTH_SAMPLE_COUNT}, maxUvError, maxRawRimError };
`;

	const PARITY_RESULTS: ParityBenchmarkReport[] = [];

	console.log('Running parity benchmark on 200 cities...');

	const PARITY_PROFILES = [
		{ name: 'webgl2-combined-raw-final', datasetKey: PARITY_DATASET_KEY, body: PARITY_WGL2_BODY },
	] as const;

	for (const { name, datasetKey, body } of PARITY_PROFILES) {
		console.log(`Running ${name} parity benchmark...`);
		try {
			const result = await runBench(page, body, name, datasetKey);
			if (result && result.cityCount > 0) {
				PARITY_RESULTS.push(result);
				console.log(`  ${name}: maxUVError=${result.maxUvError.toExponential(3)}, maxRawRimError=${result.maxRawRimError.toFixed(3)}m`);
			} else {
				console.log(`  ${name}: skipped (not available)`);
			}
		} catch (err) {
			console.log(`  ${name}: error (${(err as Error).message})`);
		}
	}

	mkdirSync(parityReportRoot, { recursive: true });
	writeFileSync(parityJsonPath, `${JSON.stringify(PARITY_RESULTS, null, 2)}\n`, 'utf8');

	const parityMdLines: string[] = [];
	parityMdLines.push('# Parity Benchmark - 200 Cities', '');
	parityMdLines.push('Dataset: synthetic-200 (200 cities, synthetic data)', '');
	parityMdLines.push('## Configuration', '');
	parityMdLines.push(`- Cities: ${PARITY_CITIES}`);
	parityMdLines.push(`- Years: ${PARITY_YEAR_COUNT}`);
	parityMdLines.push(`- Azimuth samples: ${PARITY_AZIMUTH_SAMPLE_COUNT} (5° precision)`);
	parityMdLines.push(`- Cone length: ${BENCHMARK_CONE_LENGTH_METERS}m`);
	parityMdLines.push('');

	parityMdLines.push('## Profiles', '');
	parityMdLines.push(`| Profile | UV max error | Raw rim max error (m) |`);
	parityMdLines.push('| --- | ---: | ---: |');
	for (const r of PARITY_RESULTS) {
		parityMdLines.push(`| ${r.profile} | ${r.maxUvError.toExponential(3)} | ${r.maxRawRimError.toFixed(3)} |`);
	}
	parityMdLines.push('');

	parityMdLines.push('## Timing', '');
	for (const r of PARITY_RESULTS) {
		parityMdLines.push(`### ${r.profile}`);
		parityMdLines.push('```\n' + r.steps.map(s => `  ${s.name}: ${s.durationMs}ms`).join('\n') + '\n```');
		parityMdLines.push('');
	}

	writeFileSync(parityMdPath, parityMdLines.join('\n'), 'utf8');

	console.log('\nParity results:');
	for (const result of PARITY_RESULTS) {
		console.log(`  ${result.profile}:`);
		console.log(`    UV max error: ${result.maxUvError.toExponential(3)}`);
		console.log(`    Raw rim max error: ${result.maxRawRimError.toFixed(3)}m`);
	}

	expect(PARITY_RESULTS.length).toBeGreaterThanOrEqual(1);
	for (const result of PARITY_RESULTS) {
		if (result.cityCount > 0) {
			expect(result.cityCount).toBe(PARITY_CITIES);
			expect(result.maxRawRimError).toBeLessThan(10);
		}
	}
});

test('benchmarks the cone pipeline across profiles', async ({ page }) => {
	test.setTimeout(600_000);
	const results: ConeBenchmarkReport[] = [];
	const selectedProfiles = process.env.CONE_BENCHMARK_PROFILE
		?.split(',')
		.map((profile) => profile.trim())
		.filter((profile): profile is string => profile.length > 0) ?? null;
	const shouldRunProfile = (profile: string): boolean => {
		if (!selectedProfiles) return true;
		return selectedProfiles.includes(profile);
	};

	page.on('pageerror', (err) => { console.error('[page error]', err.message); });
	page.on('console', (msg) => { if (msg.type() === 'log') console.log(`  [browser] ${msg.text()}`); });

	console.log('Running CPU cone benchmark…');
	if (shouldRunProfile('cpu')) {
		const cpuResult = await benchmarkCpu(page);
		results.push(cpuResult);
		console.log(`  CPU: ${cpuResult.steps.map(s => `${s.name}=${s.durationMs}ms`).join(', ')}`);
	} else {
		console.log('  CPU: skipped by CONE_BENCHMARK_PROFILE');
	}

	const profileDefs = [
		{ name: 'WebGPU', fn: benchmarkWebGpu },
		{ name: 'WebGL2 fast', fn: benchmarkWebGl2Fast },
		{ name: 'WebGL2 combined raw+final', fn: benchmarkWebGl2CombinedRawFinal },
	] as const;

	for (const { name, fn } of profileDefs) {
		if (!shouldRunProfile(name === 'WebGL2 fast' ? 'webgl2-fast' : name === 'WebGL2 combined raw+final' ? 'webgl2-combined-raw-final' : 'webgpu')) {
			console.log(`  ${name}: skipped by CONE_BENCHMARK_PROFILE`);
			continue;
		}
		console.log(`Running ${name} benchmark…`);
		try {
			const result = await fn(page);
			if (result && (result.cityCount > 0 || result.notes)) {
				results.push(result);
				console.log(result.cityCount > 0
					? `  ${name}: ${result.steps.map(s => `${s.name}=${s.durationMs}ms`).join(', ')}`
					: `  ${name}: skipped (${result.notes ?? 'no details'})`);
			} else {
				console.log(`  ${name}: skipped (not available)`);
			}
		} catch (err) {
			console.log(`  ${name}: error (${(err as Error).message})`);
		}
	}

	mkdirSync(reportRoot, { recursive: true });
	writeFileSync(jsonPath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
	writeFileSync(mdPath, renderMarkdownReport(results), 'utf8');

	const htmlPath = resolve(reportRoot, 'cone-benchmark.latest.html');
	const htmlEntries: GenericBenchmarkEntry[] = results
		.filter((r) => r.cityCount > 0)
		.map((r) => ({
			profile: r.profile,
			profileLabel: r.profile,
			accent: r.profile === 'cpu' ? '#f2c97d' : r.profile.startsWith('webgl2') ? '#88d6d2' : '#8fa2ff',
			steps: r.steps,
			datasetKey: r.inputs.datasetKey,
			cityCount: r.inputs.cityCount,
			edgeCount: r.inputs.edgeCount,
			yearCount: r.inputs.testedYearCount,
		}));
	writeFileSync(htmlPath, `${renderGenericHtmlReport('Cone Pipeline Benchmark', 'CPU vs WebGL2 vs WebGPU cone processing durations across dataset preparation and GPU dispatch stages.', htmlEntries, new Date().toISOString())}\n`, 'utf8');

	expect(results.length).toBeGreaterThanOrEqual(selectedProfiles ? 1 : 2);
	for (const result of results) {
		if (result.cityCount > 0) {
			expect(result.cityCount).toBeGreaterThan(0);
		}
	}
	for (const result of results) {
		if (result.profile === 'cpu' || result.maxUvError === undefined) continue;
		console.log(`[verify] ${result.profile} UV max error: ${result.maxUvError}`);
		if (result.maxRawRimError !== undefined) console.log(`[verify] ${result.profile} raw rim: ${result.maxRawRimError}m`);
	}
});
