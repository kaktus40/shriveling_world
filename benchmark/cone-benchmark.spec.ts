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
const { computeStaticTownPrecomputeCpu, computeDynamicTownPrecomputeForYearCpu, computeRawConePrecomputeCpu } = await im('/src/lib/domain/precompute/index.ts');
const { runCpuConeIntersectionStage } = await im('/src/lib/compute/cpu/cone.ts');
const { computeFinalConePrecomputeCpu } = await im('/src/lib/domain/precompute/cpu/final-cone-cpu.ts');
const { packCityMatricesColumns, extractCitySummitsEcef } = await im('/src/lib/compute/shared/final-cone-geometry.ts');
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
	const dynamicTown = computeDynamicTownPrecomputeForYearCpu(dataset, staticTown, year);
	addStepDuration(steps, 'dynamic-precompute', Math.round(performance.now() - stageStart));
	stageStart = performance.now();
	const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters });
	addStepDuration(steps, 'raw-cones', Math.round(performance.now() - stageStart));
	stageStart = performance.now();
	const intersections = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'oracle');
	addStepDuration(steps, 'intersections', Math.round(performance.now() - stageStart));
	stageStart = performance.now();
	computeFinalConePrecomputeCpu(intersections, rawCones, 6371000, extractCitySummitsEcef(staticTown, dataset.cities.length), input.restrictionMode, { begin: 0, end: 0, percent: 0 });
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
const cpuDesc = await computeCones(input);

const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
document.body.appendChild(canvas);
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
if (!gl) { canvas.remove(); return { steps, cityCount: 0, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey }; }

const staticTown = computeStaticTownPrecomputeCpu(dataset, { sectorCount: BENCHMARK_SECTOR_COUNT, neighborLimit: BENCHMARK_NEIGHBOR_LIMIT });
const dynamicTown = computeDynamicTownPrecomputeForYearCpu(dataset, staticTown, input.year);
const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);
// Use 'complex' shape for CPU comparison since GPU always interpolates
const rawCpu = computeRawConePrecomputeCpu(staticTown, dynamicTown, { shape: 'complex', azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
const intersectionsCpu = runCpuConeIntersectionStage(staticTown, rawCpu, dynamicTown, 'oracle', { includeDebugMetadata: true });
const compactInvariants = (() => { const cc = dataset.cities.length; const nl = staticTown.overlapCandidates.length / cc; const inv = new Float32Array(cc * nl * 2); for (let a = 0; a < cc; a++) { for (let ni = 0; ni < nl; ni++) { const b = staticTown.overlapCandidates[a * nl + ni]; if (b === 0xffffffff) continue; const po = (a * cc + b) * 4; inv[(a * nl + ni) * 2] = staticTown.cityPairInvariants[po]; inv[(a * nl + ni) * 2 + 1] = staticTown.cityPairInvariants[po + 1]; } } return inv; })();

const coneEngine = new WebGl2ConeGpuEngine(null, gl);
for (const year of input.testedYears) {
	const yearDynamicTown = computeDynamicTownPrecomputeForYearCpu(dataset, staticTown, year);
	const yearRawCpu = computeRawConePrecomputeCpu(staticTown, yearDynamicTown, { shape: 'complex', azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
	let stageStart = performance.now();
	await coneEngine.prepareRawCones(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
 	addStepDuration(steps, 'raw-prepare', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
	 	const rawGpu = await coneEngine.dispatchRawCones(cityMatrices, yearDynamicTown.roadAlpha, yearDynamicTown.citiesDict, yearDynamicTown.cityLinks, 0.2617993878);
 	addStepDuration(steps, 'raw-dispatch-readback', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
 	await coneEngine.prepareConeIntersections(dataset.cities.length, ${AZIMUTH_5DEG}, staticTown.overlapCandidates.length / dataset.cities.length);
 	addStepDuration(steps, 'intersections-prepare', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
 	const intersectionsGpu = await coneEngine.dispatchConeIntersections(cityMatrices, yearRawCpu.rawConeRimEcef, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactInvariants);
 	addStepDuration(steps, 'intersections-dispatch-readback', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
 	await coneEngine.prepareFinalCones(dataset.cities.length, ${AZIMUTH_5DEG}, intersectionsGpu.ciseledConeRimEcef, rawGpu.rawConeRimEcef, cityMatrices);
 	addStepDuration(steps, 'final-prepare', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
 	await coneEngine.dispatchFinalCones(0, { cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, restrictionMode: 0, projectionStart: input.projectionStart, projectionEnd: input.projectionEnd, projectionPercent: input.projectionPercent, projectionStartSettings: input.projectionStartSettings, projectionEndSettings: input.projectionEndSettings });
 	addStepDuration(steps, 'final-dispatch-readback', Math.round(performance.now() - stageStart));
 }
 
 // UV correctness
 let maxUvError = 0, worstCity = -1, worstK = -1, worstCpu = 0, worstGpu = 0;
 const gpuDesc = await computeCones(input, coneEngine);
 for (let ci = 0; ci < dataset.cities.length && ci < gpuDesc.length; ci++) {
 	const cd = cpuDesc[ci], gd = gpuDesc[ci];
 	if (!cd || !gd) continue;
 	for (let k = 0; k < (${AZIMUTH_5DEG} + 1) * 2; k++) {
 		const e = Math.abs((cd.uvs[k] ?? 0) - (gd.uvs[k] ?? 0));
 		if (e > maxUvError) { maxUvError = e; worstCity = ci; worstK = k; worstCpu = cd.uvs[k] ?? 0; worstGpu = gd.uvs[k] ?? 0; }
 	}
 }
 
 // Stage correctness (separate engine)
 const { WebGl2ConeGpuEngine: W2 } = await im('/src/lib/compute/backends/webgl2-cone.ts');
 const c2 = document.createElement('canvas'); c2.width = 1; c2.height = 1;
 document.body.appendChild(c2);
 const gl2 = c2.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
 const ce2 = new W2(null, gl2);
 await ce2.prepareRawCones(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
  const rawGpu2 = await ce2.dispatchRawCones(cityMatrices, dynamicTown.roadAlpha, dynamicTown.citiesDict, dynamicTown.cityLinks, 0.2617993878);
await ce2.prepareConeIntersections(dataset.cities.length, ${AZIMUTH_5DEG}, staticTown.overlapCandidates.length / dataset.cities.length, { includeDebugMetadata: true });
const ig2 = await ce2.dispatchConeIntersections(cityMatrices, rawCpu.rawConeRimEcef, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactInvariants);
const maxRawRimError = (() => { let m = 0; for (let i = 0; i < Math.min(rawCpu.rawConeRimEcef.length, rawGpu2.rawConeRimEcef.length); i++) { const d = Math.abs((rawCpu.rawConeRimEcef[i] ?? 0) - (rawGpu2.rawConeRimEcef[i] ?? 0)); if (d > m) m = d; } return m; })();
const maxCiseledRimError = (() => { let m = 0; for (let i = 0; i < Math.min(intersectionsCpu.ciseledConeRimEcef.length, ig2.ciseledConeRimEcef.length); i++) { const d = Math.abs((intersectionsCpu.ciseledConeRimEcef[i] ?? 0) - (ig2.ciseledConeRimEcef[i] ?? 0)); if (d > m) m = d; } return m; })();
const maxIntersectionDistanceError = (() => { let m = 0; for (let i = 0; i < Math.min(intersectionsCpu.coneIntersectionDistanceMeters.length, ig2.intersectionDistances.length); i++) { const d = Math.abs((intersectionsCpu.coneIntersectionDistanceMeters[i] ?? 0) - (ig2.intersectionDistances[i] ?? 0)); if (d > m) m = d; } return m; })();
const metadataMatches = (() => { const a = intersectionsCpu.winningNeighborCityIndexes; const b = ig2.winningNeighborCityIndexes; if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return false; } return true; })() && (() => { const a = intersectionsCpu.winningFaceIndexes; const b = ig2.winningFaceIndexes; if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return false; } return true; })();
ce2.dispose(); gl2.getExtension('WEBGL_lose_context')?.loseContext(); c2.remove();

coneEngine.dispose(); gl.getExtension('WEBGL_lose_context')?.loseContext(); canvas.remove();
return { steps, cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey, inputs: buildBenchmarkInputs(dataset, input), maxUvError, maxRawRimError, maxCiseledRimError, maxIntersectionDistanceError, metadataMatches, worst: { city: worstCity, k: worstK, cpu: worstCpu, gpu: worstGpu } };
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
const dynamicTown = computeDynamicTownPrecomputeForYearCpu(dataset, staticTown, input.year);
const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);
const rawCpu = computeRawConePrecomputeCpu(staticTown, dynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
const intersectionsCpu = runCpuConeIntersectionStage(staticTown, rawCpu, dynamicTown, 'oracle', { includeDebugMetadata: true });
const compactInvariants = (() => { const cc = dataset.cities.length; const nl = staticTown.overlapCandidates.length / cc; const inv = new Float32Array(cc * nl * 2); for (let a = 0; a < cc; a++) { for (let ni = 0; ni < nl; ni++) { const b = staticTown.overlapCandidates[a * nl + ni]; if (b === 0xffffffff) continue; const po = (a * cc + b) * 4; inv[(a * nl + ni) * 2] = staticTown.cityPairInvariants[po]; inv[(a * nl + ni) * 2 + 1] = staticTown.cityPairInvariants[po + 1]; } } return inv; })();

const coneEngine = new WebGl2ConeGpuEngine(null, gl);
for (const year of input.testedYears) {
	const yearDynamicTown = computeDynamicTownPrecomputeForYearCpu(dataset, staticTown, year);
		let stageStart = performance.now();
		await coneEngine.prepareCombinedRawIntersections(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters, staticTown.overlapCandidates.length / dataset.cities.length);
 	addStepDuration(steps, 'combined-raw-intersections-prepare', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
	const roadAlphaArray = new Float32Array(dataset.cities.length).fill(yearDynamicTown.roadAlpha);
	const co = await coneEngine.dispatchCombinedRawIntersections(cityMatrices, roadAlphaArray, yearDynamicTown.citiesDict, yearDynamicTown.cityLinks, 0.2617993878, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactInvariants);
	addStepDuration(steps, 'combined-raw-intersections-dispatch-readback', Math.round(performance.now() - stageStart));
	stageStart = performance.now();
	await coneEngine.prepareFinalCones(dataset.cities.length, ${AZIMUTH_5DEG}, co.ciseledConeRimEcef, co.ciseledConeRimEcef, cityMatrices);
	addStepDuration(steps, 'final-prepare', Math.round(performance.now() - stageStart));
	stageStart = performance.now();
	await coneEngine.dispatchFinalCones(0, { cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, restrictionMode: 0, projectionStart: input.projectionStart, projectionEnd: input.projectionEnd, projectionPercent: input.projectionPercent, projectionStartSettings: input.projectionStartSettings, projectionEndSettings: input.projectionEndSettings });
	addStepDuration(steps, 'final-dispatch-readback', Math.round(performance.now() - stageStart));
}

// UV correctness
let maxUvError = 0, worstCity = -1, worstK = -1, worstCpu = 0, worstGpu = 0;
const gpuDesc = await computeCones(input, coneEngine);
for (let ci = 0; ci < dataset.cities.length && ci < gpuDesc.length; ci++) {
	const cd = cpuDesc[ci], gd = gpuDesc[ci];
	if (!cd || !gd) continue;
	for (let k = 0; k < (${AZIMUTH_5DEG} + 1) * 2; k++) {
		const e = Math.abs((cd.uvs[k] ?? 0) - (gd.uvs[k] ?? 0));
		if (e > maxUvError) { maxUvError = e; worstCity = ci; worstK = k; worstCpu = cd.uvs[k] ?? 0; worstGpu = gd.uvs[k] ?? 0; }
	}
}

// Stage correctness (separate engine)
const { WebGl2ConeGpuEngine: W2 } = await im('/src/lib/compute/backends/webgl2-cone.ts');
const c2 = document.createElement('canvas'); c2.width = 1; c2.height = 1;
document.body.appendChild(c2);
const gl2 = c2.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
const ce2 = new W2(null, gl2);
await ce2.prepareRawCones(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
const rawGpu2 = await ce2.dispatchRawCones(cityMatrices, dynamicTown.roadAlpha, dynamicTown.citiesDict, dynamicTown.cityLinks, 0.2617993878);
await ce2.prepareConeIntersections(dataset.cities.length, ${AZIMUTH_5DEG}, staticTown.overlapCandidates.length / dataset.cities.length, { includeDebugMetadata: true });
const ig2 = await ce2.dispatchConeIntersections(cityMatrices, rawCpu.rawConeRimEcef, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactInvariants);
const maxRawRimError = (() => { let m = 0; for (let i = 0; i < Math.min(rawCpu.rawConeRimEcef.length, rawGpu2.rawConeRimEcef.length); i++) { const d = Math.abs((rawCpu.rawConeRimEcef[i] ?? 0) - (rawGpu2.rawConeRimEcef[i] ?? 0)); if (d > m) m = d; } return m; })();
const maxCiseledRimError = (() => { let m = 0; for (let i = 0; i < Math.min(intersectionsCpu.ciseledConeRimEcef.length, ig2.ciseledConeRimEcef.length); i++) { const d = Math.abs((intersectionsCpu.ciseledConeRimEcef[i] ?? 0) - (ig2.ciseledConeRimEcef[i] ?? 0)); if (d > m) m = d; } return m; })();
const maxIntersectionDistanceError = (() => { let m = 0; for (let i = 0; i < Math.min(intersectionsCpu.coneIntersectionDistanceMeters.length, ig2.intersectionDistances.length); i++) { const d = Math.abs((intersectionsCpu.coneIntersectionDistanceMeters[i] ?? 0) - (ig2.intersectionDistances[i] ?? 0)); if (d > m) m = d; } return m; })();
const metadataMatches = (() => { const a = intersectionsCpu.winningNeighborCityIndexes; const b = ig2.winningNeighborCityIndexes; if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return false; } return true; })() && (() => { const a = intersectionsCpu.winningFaceIndexes; const b = ig2.winningFaceIndexes; if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return false; } return true; })();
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
const dynamicTown = computeDynamicTownPrecomputeForYearCpu(dataset, staticTown, input.year);
const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);

const coneEngine = new WebGl2ConeGpuEngine(null, gl);
for (const year of input.testedYears) {
	const yearDynamicTown = computeDynamicTownPrecomputeForYearCpu(dataset, staticTown, year);
	let stageStart = performance.now();
	await coneEngine.prepareCombinedRawFinal(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
	addStepDuration(steps, 'combined-raw-final-prepare', Math.round(performance.now() - stageStart));
	stageStart = performance.now();
	const roadAlphaArray = new Float32Array(dataset.cities.length).fill(yearDynamicTown.roadAlpha);
	await coneEngine.dispatchCombinedRawFinal(cityMatrices, roadAlphaArray, yearDynamicTown.citiesDict, yearDynamicTown.cityLinks, 0.2617993878, { cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, restrictionMode: 0, projectionStart: input.projectionStart, projectionEnd: input.projectionEnd, projectionPercent: input.projectionPercent, projectionStartSettings: input.projectionStartSettings, projectionEndSettings: input.projectionEndSettings });
	addStepDuration(steps, 'combined-raw-final-dispatch-readback', Math.round(performance.now() - stageStart));
}

// UV correctness
let maxUvError = 0, worstCity = -1, worstK = -1, worstCpu = 0, worstGpu = 0;
const gpuDesc = await computeCones(input, coneEngine);
for (let ci = 0; ci < dataset.cities.length && ci < gpuDesc.length; ci++) {
	const cd = cpuDesc[ci], gd = gpuDesc[ci];
	if (!cd || !gd) continue;
	for (let k = 0; k < (${AZIMUTH_5DEG} + 1) * 2; k++) {
		const e = Math.abs((cd.uvs[k] ?? 0) - (gd.uvs[k] ?? 0));
		if (e > maxUvError) { maxUvError = e; worstCity = ci; worstK = k; worstCpu = cd.uvs[k] ?? 0; worstGpu = gd.uvs[k] ?? 0; }
	}
}

coneEngine.dispose(); gl.getExtension('WEBGL_lose_context')?.loseContext(); canvas.remove();
return { steps, cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey, inputs: buildBenchmarkInputs(dataset, input), maxUvError, worst: { city: worstCity, k: worstK, cpu: worstCpu, gpu: worstGpu } };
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
const dynamicTown = computeDynamicTownPrecomputeForYearCpu(dataset, staticTown, input.year);
const cityMatrices = packCityMatricesColumns(staticTown, dataset.cities.length);
const rawCpu = computeRawConePrecomputeCpu(staticTown, dynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
const intersectionsCpu = runCpuConeIntersectionStage(staticTown, rawCpu, dynamicTown, 'oracle', { includeDebugMetadata: true });
const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
document.body.appendChild(canvas);
let engineHandle;
try { engineHandle = await engineFactory.createBabylonEngine('webgpu', canvas); } catch (e) { canvas.remove(); return { steps, cityCount: 0, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey }; }
if (!engineHandle || engineHandle.profile !== 'webgpu') { canvas.remove(); return { steps, cityCount: 0, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey }; }

const { WebGpuConeGpuEngine } = await im('/src/lib/compute/backends/webgpu-cone.ts');
const coneEngine = new WebGpuConeGpuEngine(engineHandle.engine);

for (const year of input.testedYears) {
	const yearDynamicTown = computeDynamicTownPrecomputeForYearCpu(dataset, staticTown, year);
	const yearRawCpu = computeRawConePrecomputeCpu(staticTown, yearDynamicTown, { shape: input.shape, azimuthSampleCount: ${AZIMUTH_5DEG}, coneLengthMeters: input.coneLengthMeters, attenuationRadians: 0.2617993878 });
 	let stageStart = performance.now();
 	await coneEngine.prepareRawCones(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
 	addStepDuration(steps, 'raw-prepare', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
  	const rawGpu = await coneEngine.dispatchRawCones(cityMatrices, yearDynamicTown.roadAlpha, yearDynamicTown.citiesDict, yearDynamicTown.cityLinks, 0.2617993878);
 	addStepDuration(steps, 'raw-dispatch-readback', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
 	await coneEngine.prepareConeIntersections(dataset.cities.length, ${AZIMUTH_5DEG}, staticTown.overlapCandidates.length / dataset.cities.length);
 	addStepDuration(steps, 'intersections-prepare', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
 	const intersectionsGpu = await coneEngine.dispatchConeIntersections(cityMatrices, yearRawCpu.rawConeRimEcef, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactInvariants);
 	addStepDuration(steps, 'intersections-dispatch-readback', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
 	await coneEngine.prepareFinalCones(dataset.cities.length, ${AZIMUTH_5DEG}, intersectionsGpu.ciseledConeRimEcef, rawGpu.rawConeRimEcef, cityMatrices);
 	addStepDuration(steps, 'final-prepare', Math.round(performance.now() - stageStart));
 	stageStart = performance.now();
 	await coneEngine.dispatchFinalCones(0, { cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, restrictionMode: 0, projectionStart: input.projectionStart, projectionEnd: input.projectionEnd, projectionPercent: input.projectionPercent, projectionStartSettings: input.projectionStartSettings, projectionEndSettings: input.projectionEndSettings });
 	addStepDuration(steps, 'final-dispatch-readback', Math.round(performance.now() - stageStart));
 }
 
 // UV correctness
 let maxUvError = 0, worstCity = -1, worstK = -1, worstCpu = 0, worstGpu = 0;
 const gpuDesc = await computeCones(input, coneEngine);
 for (let ci = 0; ci < dataset.cities.length && ci < gpuDesc.length; ci++) {
 	const cd = cpuDesc[ci], gd = gpuDesc[ci];
 	if (!cd || !gd) continue;
 	for (let k = 0; k < (${AZIMUTH_5DEG} + 1) * 2; k++) {
 		const e = Math.abs((cd.uvs[k] ?? 0) - (gd.uvs[k] ?? 0));
 		if (e > maxUvError) { maxUvError = e; worstCity = ci; worstK = k; worstCpu = cd.uvs[k] ?? 0; worstGpu = gd.uvs[k] ?? 0; }
 	}
 }
 
 // Stage correctness
 await coneEngine.prepareRawCones(dataset.cities.length, ${AZIMUTH_5DEG}, input.coneLengthMeters);
 const rawGpu2 = await coneEngine.dispatchRawCones(cityMatrices, dynamicTown.roadAlpha, dynamicTown.citiesDict, dynamicTown.cityLinks, 0.2617993878);
await coneEngine.prepareConeIntersections(dataset.cities.length, ${AZIMUTH_5DEG}, staticTown.overlapCandidates.length / dataset.cities.length, { includeDebugMetadata: true });
const ig2 = await coneEngine.dispatchConeIntersections(cityMatrices, rawCpu.rawConeRimEcef, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactInvariants);

const maxRawRimError = (() => { let m = 0; for (let i = 0; i < Math.min(rawCpu.rawConeRimEcef.length, rawGpu2.rawConeRimEcef.length); i++) { const d = Math.abs((rawCpu.rawConeRimEcef[i] ?? 0) - (rawGpu2.rawConeRimEcef[i] ?? 0)); if (d > m) m = d; } return m; })();
const maxCiseledRimError = (() => { let m = 0; for (let i = 0; i < Math.min(intersectionsCpu.ciseledConeRimEcef.length, ig2.ciseledConeRimEcef.length); i++) { const d = Math.abs((intersectionsCpu.ciseledConeRimEcef[i] ?? 0) - (ig2.ciseledConeRimEcef[i] ?? 0)); if (d > m) m = d; } return m; })();
const maxIntersectionDistanceError = (() => { let m = 0; for (let i = 0; i < Math.min(intersectionsCpu.coneIntersectionDistanceMeters.length, ig2.intersectionDistances.length); i++) { const d = Math.abs((intersectionsCpu.coneIntersectionDistanceMeters[i] ?? 0) - (ig2.intersectionDistances[i] ?? 0)); if (d > m) m = d; } return m; })();
const metadataMatches = (() => { const a = intersectionsCpu.winningNeighborCityIndexes; const b = ig2.winningNeighborCityIndexes; if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return false; } return true; })() && (() => { const a = intersectionsCpu.winningFaceIndexes; const b = ig2.winningFaceIndexes; if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) return false; } return true; })();

coneEngine.dispose(); engineHandle.dispose(); canvas.remove();
return { steps, cityCount: dataset.cities.length, azimuthSampleCount: ${AZIMUTH_5DEG}, datasetKey: dataset.appDatasetKey, inputs: buildBenchmarkInputs(dataset, input), maxUvError, maxRawRimError, maxCiseledRimError, maxIntersectionDistanceError, metadataMatches, worst: { city: worstCity, k: worstK, cpu: worstCpu, gpu: worstGpu } };
`;

async function benchmarkWebGpu(page: Page): Promise<ConeBenchmarkReport> {
	return runBench(page, WEBGPU_BODY, 'webgpu');
}

// ─────────────────────────────────────────────────────────────────────────────
//  Test
// ─────────────────────────────────────────────────────────────────────────────

test.describe.configure({ mode: 'serial' });

test('benchmarks the cone pipeline across profiles', async ({ page }) => {
	test.setTimeout(600_000);
	const results: ConeBenchmarkReport[] = [];

	page.on('pageerror', (err) => { console.error('[page error]', err.message); });
	page.on('console', (msg) => { if (msg.type() === 'log') console.log(`  [browser] ${msg.text()}`); });

	console.log('Running CPU cone benchmark…');
	const cpuResult = await benchmarkCpu(page);
	results.push(cpuResult);
	console.log(`  CPU: ${cpuResult.steps.map(s => `${s.name}=${s.durationMs}ms`).join(', ')}`);

	const profileDefs = [
		{ name: 'WebGL2 fast', fn: benchmarkWebGl2Fast },
		{ name: 'WebGL2 combined raw+inter', fn: benchmarkWebGl2CombinedRawInter },
		{ name: 'WebGL2 combined raw+final', fn: benchmarkWebGl2CombinedRawFinal },
		{ name: 'WebGPU', fn: benchmarkWebGpu },
	] as const;

	for (const { name, fn } of profileDefs) {
		console.log(`Running ${name} benchmark…`);
		try {
			const result = await fn(page);
			if (result && result.cityCount > 0) {
				results.push(result);
				console.log(`  ${name}: ${result.steps.map(s => `${s.name}=${s.durationMs}ms`).join(', ')}`);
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

	expect(results.length).toBeGreaterThanOrEqual(2);
	for (const result of results) {
		expect(result.cityCount).toBeGreaterThan(0);
	}
	for (const result of results) {
		if (result.profile === 'cpu' || result.maxUvError === undefined) continue;
		console.log(`[verify] ${result.profile} UV max error: ${result.maxUvError}`);
		if (result.maxRawRimError !== undefined) console.log(`[verify] ${result.profile} raw rim: ${result.maxRawRimError}m`);
		expect(result.maxUvError).toBeLessThan(UV_TOLERANCE);
		if (result.maxRawRimError !== undefined) expect(result.maxRawRimError).toBeLessThan(RAW_RIM_TOLERANCE_METERS);
		if (result.maxCiseledRimError !== undefined) expect(result.maxCiseledRimError).toBeLessThan(CISELED_RIM_TOLERANCE_METERS);
		if (result.maxIntersectionDistanceError !== undefined) expect(result.maxIntersectionDistanceError).toBeLessThan(INTERSECTION_DISTANCE_TOLERANCE_METERS);
		if (result.metadataMatches !== undefined) expect(result.metadataMatches).toBe(true);
	}
});
