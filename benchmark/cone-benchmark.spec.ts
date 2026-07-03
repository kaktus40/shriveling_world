import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { expect, test, type Page } from '@playwright/test';

const reportRoot = resolve(process.cwd(), 'benchmark', 'reports');
const jsonPath = resolve(reportRoot, 'cone-benchmark.latest.json');
const mdPath = resolve(reportRoot, 'cone-benchmark.latest.md');
const BENCHMARK_DATASET_KEY = 'World_1M';

interface ConeBenchmarkStep {
	readonly name: string;
	readonly durationMs: number;
}

interface ConeBenchmarkReport {
	readonly profile: 'cpu' | 'webgl2';
	readonly datasetKey: string;
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly steps: readonly ConeBenchmarkStep[];
	readonly notes?: string;
	readonly maxUvError?: number;
	readonly uvsMatch?: boolean;
	readonly worst?: { city: number; k: number; cpu: number; gpu: number };
}

function renderMarkdownReport(results: readonly ConeBenchmarkReport[]): string {
	const lines: string[] = [];
	lines.push('# Cone Pipeline Benchmark');
	lines.push('');
	lines.push('| Profile | Dataset | Cities | Samples | Step | Duration (ms) |');
	lines.push('| --- | --- | ---: | ---: | --- | ---: |');
	for (const result of results) {
		for (const step of result.steps) {
			lines.push(
				`| ${result.profile} | ${result.datasetKey} | ${result.cityCount} | ${result.azimuthSampleCount} | ${step.name} | ${step.durationMs} |`,
			);
		}
	}
	lines.push('');
	lines.push('## Summary');
	lines.push('');
	for (const result of results) {
		const total = result.steps.reduce((s, step) => s + step.durationMs, 0);
		lines.push(`- ${result.profile}: ${total} ms total across ${result.steps.length} measured steps`);
	}
	return lines.join('\n');
}

async function benchmarkConeCpu(page: Page): Promise<ConeBenchmarkReport> {
	await page.goto('/app');
	const baseUrl = page.url();

	const result = await page.evaluate(async ({ bUrl, datasetKey }) => {
		const im = (path: string): Promise<any> => import(new URL(path, bUrl).href);

		const { loadAppDataset } = await im('/src/lib/application/app/load-reduced-dataset.ts');
		const { computeConesCpu, invalidateConeIntersectionCache } = await im(
			'/src/lib/application/app/cone-finalization.ts',
		);
		const { APP_DEFAULT_PROJECTION_SETTINGS, APP_DEFAULT_PROJECTION } = await im(
			'/src/lib/application/app/projection.ts',
		);

		const steps: { name: string; durationMs: number }[] = [];

		console.log('[bench] loading dataset…');
		const loadStart = performance.now();
		const dataset = await loadAppDataset(datasetKey);
		steps.push({ name: 'dataset-load', durationMs: Math.round(performance.now() - loadStart) });

		console.log('[bench] dataset loaded, clearing cache…');
		invalidateConeIntersectionCache();

		const input = {
			preparedDataset: dataset,
			year: 2024,
			angularPrecisionDeg: 5,
			restrictionMode: 'country-and-cones' as const,
			shape: 'road' as const,
			coneLengthMeters: 400_000,
			projectionStart: APP_DEFAULT_PROJECTION,
			projectionEnd: APP_DEFAULT_PROJECTION,
			projectionPercent: 50,
			projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
			projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
		};

		console.log('[bench] running CPU cone-finalization…');
		const cpuStart = performance.now();
		const descriptors = await computeConesCpu(input);
		steps.push({
			name: 'cone-finalization',
			durationMs: Math.round(performance.now() - cpuStart),
		});

		console.log(`[bench] CPU done: ${(performance.now() - cpuStart).toFixed(0)}ms`);

		return {
			steps,
			cityCount: dataset.cities.length,
			azimuthSampleCount: Math.max(3, Math.round(360 / input.angularPrecisionDeg)),
			datasetKey: dataset.appDatasetKey,
		};
	}, { bUrl: baseUrl, datasetKey: BENCHMARK_DATASET_KEY });

	return { profile: 'cpu', ...result };
}

async function benchmarkConeWebGl2(page: Page): Promise<ConeBenchmarkReport> {
	await page.goto('/app');
	const baseUrl = page.url();

	const result = await page.evaluate(async ({ bUrl, datasetKey }) => {
		const im = (path: string): Promise<any> => import(new URL(path, bUrl).href);

		const { loadAppDataset } = await im('/src/lib/application/app/load-reduced-dataset.ts');
		const { computeConesCpu, invalidateConeIntersectionCache } = await im(
			'/src/lib/application/app/cone-finalization.ts',
		);
		const { APP_DEFAULT_PROJECTION_SETTINGS, APP_DEFAULT_PROJECTION } = await im(
			'/src/lib/application/app/projection.ts',
		);
		const { WebGl2ConeGpuEngine } = await im(
			'/src/lib/compute/backends/webgl2-cone.ts',
		);

		const steps: { name: string; durationMs: number }[] = [];

		console.log('[bench] loading dataset…');
		const loadStart = performance.now();
		const dataset = await loadAppDataset(datasetKey);
		steps.push({ name: 'dataset-load', durationMs: Math.round(performance.now() - loadStart) });

		console.log('[bench] setting up WebGL2 canvas…');
		const canvas = document.createElement('canvas');
		canvas.width = 1;
		canvas.height = 1;
		document.body.appendChild(canvas);
		const gl = canvas.getContext('webgl2', {
			antialias: false,
			alpha: false,
			desynchronized: true,
		}) as WebGL2RenderingContext | null;

		if (!gl) {
			canvas.remove();
			return {
				steps,
				cityCount: 0,
				azimuthSampleCount: 0,
				datasetKey: dataset.appDatasetKey,
				error: 'WebGL2 not available',
			};
		}

		const coneEngine = new WebGl2ConeGpuEngine(null, gl);

		console.log('[bench] clearing cache…');
		invalidateConeIntersectionCache();

		const input = {
			preparedDataset: dataset,
			year: 2024,
			angularPrecisionDeg: 5,
			restrictionMode: 'country-and-cones' as const,
			shape: 'road' as const,
			coneLengthMeters: 400_000,
			projectionStart: APP_DEFAULT_PROJECTION,
			projectionEnd: APP_DEFAULT_PROJECTION,
			projectionPercent: 50,
			projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
			projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
		};

		console.log('[bench] running CPU cone-finalization for reference…');
		const cpuDescriptors = await computeConesCpu(input);

		console.log('[bench] running WebGL2 cone-finalization…');
		invalidateConeIntersectionCache();
		const gpuStart = performance.now();
		const gpuDescriptors = await computeConesCpu(input, coneEngine);
		steps.push({
			name: 'cone-finalization',
			durationMs: Math.round(performance.now() - gpuStart),
		});
		console.log(`[bench] WebGL2 done: ${(performance.now() - gpuStart).toFixed(0)}ms`);

		// ── Correctness: compare GPU UVs vs CPU UVs ─────────────────────
		let maxUvError = 0;
		let mismatchedCities = 0;
		let worstCity = -1;
		let worstK = -1;
		let worstCpu = 0;
		let worstGpu = 0;
		const azimuthSampleCount = Math.max(3, Math.round(360 / 5));
		for (let ci = 0; ci < dataset.cities.length && ci < gpuDescriptors.length; ci++) {
			const cpuDesc = cpuDescriptors[ci];
			const gpuDesc = gpuDescriptors[ci];
			if (!cpuDesc || !gpuDesc) { mismatchedCities++; continue; }
			const uvLen = (azimuthSampleCount + 1) * 2;
			for (let k = 0; k < uvLen; k++) {
				const cpuVal = cpuDesc.uvs[k] ?? 0;
				const gpuVal = gpuDesc.uvs[k] ?? 0;
				const err = Math.abs(cpuVal - gpuVal);
				if (err > maxUvError) {
					maxUvError = err;
					worstCity = ci;
					worstK = k;
					worstCpu = cpuVal;
					worstGpu = gpuVal;
				}
			}
		}

		console.log(`[bench] UV correctness: maxErr=${maxUvError.toExponential(3)}, mismatched=${mismatchedCities}`);
		console.log(`[bench] worst: city=${worstCity}, k=${worstK}, cpu=${worstCpu}, gpu=${worstGpu}`);

		coneEngine.dispose();
		gl.getExtension('WEBGL_lose_context')?.loseContext();
		canvas.remove();

		return {
			steps,
			cityCount: dataset.cities.length,
			azimuthSampleCount,
			datasetKey: dataset.appDatasetKey,
			maxUvError,
			uvsMatch: maxUvError < 1e-5,
			worst: { city: worstCity, k: worstK, cpu: worstCpu, gpu: worstGpu },
		};
	}, { bUrl: baseUrl, datasetKey: BENCHMARK_DATASET_KEY });

	return {
		profile: 'webgl2',
		...result,
	};
}

test.describe.configure({ mode: 'serial' });

test('benchmarks the cone pipeline across profiles', async ({ page }) => {
	test.setTimeout(120_000);
	const results: ConeBenchmarkReport[] = [];

	page.on('pageerror', (err) => {
		console.error('[page error]', err.message);
	});

	console.log('Running CPU cone benchmark…');
	const cpuResult = await benchmarkConeCpu(page);
	results.push(cpuResult);
	console.log(`  CPU: ${cpuResult.steps.map((s) => `${s.name}=${s.durationMs}ms`).join(', ')}`);

	console.log('Running WebGL2 cone benchmark…');
	const webgl2Result = await benchmarkConeWebGl2(page);
	results.push(webgl2Result);
	console.log(`  WebGL2: ${webgl2Result.steps.map((s) => `${s.name}=${s.durationMs}ms`).join(', ')}`);

	mkdirSync(reportRoot, { recursive: true });
	writeFileSync(jsonPath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
	writeFileSync(mdPath, renderMarkdownReport(results), 'utf8');

	expect(results).toHaveLength(2);
	for (const result of results) {
		expect(result.steps.length).toBeGreaterThanOrEqual(2);
		expect(result.cityCount).toBeGreaterThan(0);
	}
	// WebGL2 UVs must match CPU reference within 1e-5
	const webgl2 = results.find((r) => r.profile === 'webgl2');
	if (webgl2) {
		console.log(`[verify] WebGL2 UV max error: ${webgl2.maxUvError ?? 'unknown'}`);
		if (webgl2.worst) {
			console.log(`[verify] worst: city=${webgl2.worst.city} k=${webgl2.worst.k} cpu=${webgl2.worst.cpu} gpu=${webgl2.worst.gpu}`);
		}
		expect(webgl2.maxUvError).toBeLessThan(1e-5);
	}
});
