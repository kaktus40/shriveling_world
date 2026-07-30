import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { ensureSynthetic5000Dataset, readSyntheticDatasetFiles } from './helpers/phase2-synthetic-cone.node';
import { computeStaticTownPrecomputeOracle, rebuildStaticTownNeighborSelection } from '../../helpers/static-town-oracle';
import { ingestDataset, mergeScientificDatasetFiles, prepareDataset } from '../../../src/lib/domain/data/index.ts';

test.describe.configure({ mode: 'serial' });

test.skip(process.env.RUN_STATIC_TOWN_SELECTION_BENCHMARK !== '1', 'Set RUN_STATIC_TOWN_SELECTION_BENCHMARK=1 to run the static-town selection benchmark.');

test('static-town selection benchmark', async ({ page }) => {
	const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');
	const JSON_REPORT_PATH = resolve(REPORT_ROOT, 'static-town-selection.latest.json');
	const MD_REPORT_PATH = resolve(REPORT_ROOT, 'static-town-selection.latest.md');
	const BASE_URL = 'http://127.0.0.1:4174';
	const CITY_COUNTS = [200, 1000, 5000] as const;
	const ITERATIONS = 3;
	const SECTOR_COUNT = 36;
	const NEIGHBOR_LIMIT = 100;

	await ensureSynthetic5000Dataset(resolve(process.cwd(), 'benchmark', 'synthetic-dataset'), 1250, 20, 50, 0.4, 42);
	const syntheticFiles = readSyntheticDatasetFiles(resolve(process.cwd(), 'benchmark', 'synthetic-dataset'));

	const merged = mergeScientificDatasetFiles('synthetic-5000', syntheticFiles);
	const baseDataset = prepareDataset(ingestDataset({
		datasetKey: 'synthetic-5000',
		cities: merged.cities.map((city) => ({
			code: String(city.cityCode),
			name: city.cityName,
			latitudeDegrees: city.latitude,
			longitudeDegrees: city.longitude,
		})),
		edges: merged.transportNetwork.map((edge) => ({
			originCode: String(edge.cityCodeOri),
			destinationCode: String(edge.cityCodeDes),
		})),
	}));

	const measure = async <T>(iterations: number, fn: () => Promise<T> | T, checksumValue?: number) => {
		const times: number[] = [];
		const memorySamples: number[] = [];
		const readMemoryBytes = () => Number((process.memoryUsage().heapUsed) ?? 0);
		memorySamples.push(readMemoryBytes());
		for (let i = 0; i < iterations; i += 1) {
			const startedAt = performance.now();
			await fn();
			times.push(performance.now() - startedAt);
			memorySamples.push(readMemoryBytes());
		}
		times.sort((left, right) => left - right);
		const total = times.reduce((sum, value) => sum + value, 0);
		return { iterations, checksum: checksumValue ?? 0, meanMs: total / iterations, minMs: times[0] ?? 0, maxMs: times[times.length - 1] ?? 0, memory: { startBytes: memorySamples[0] ?? 0, peakBytes: Math.max(...memorySamples), endBytes: memorySamples[memorySamples.length - 1] ?? 0, deltaBytes: (memorySamples[memorySamples.length - 1] ?? 0) - (memorySamples[0] ?? 0) } };
	};

	const cityRuns = [] as Array<{
		cityCount: number;
		staticTown: { cityCount: number; sectorCount: number; cityNed2EcefMatrices: Float32Array };
		cpu: { iterations: number; checksum: number; meanMs: number; minMs: number; maxMs: number; memory: { startBytes: number; peakBytes: number; endBytes: number; deltaBytes: number } };
	}>;

	for (const cityCount of CITY_COUNTS) {
		const cities = baseDataset.cities.slice(0, cityCount);
		const selectedCodes = new Set(cities.map((city) => city.code));
		const edges = baseDataset.edges.filter((edge) => {
			const origin = baseDataset.cities[edge.originCityIndex];
			const destination = baseDataset.cities[edge.destinationCityIndex];
			return Boolean(origin && destination && selectedCodes.has(origin.code) && selectedCodes.has(destination.code));
		});
		const preparedDataset = prepareDataset(ingestDataset({
			datasetKey: `synthetic-${cityCount}`,
			cities: cities.map((city) => ({
				code: city.code,
				name: city.name,
				latitudeDegrees: city.latitudeRadians * 180 / Math.PI,
				longitudeDegrees: city.longitudeRadians * 180 / Math.PI,
			})),
			edges: edges.map((edge) => ({
				originCode: baseDataset.cities[edge.originCityIndex]?.code ?? '',
				destinationCode: baseDataset.cities[edge.destinationCityIndex]?.code ?? '',
			})),
		}));
		const staticTown = computeStaticTownPrecomputeOracle(preparedDataset, { sectorCount: SECTOR_COUNT, neighborLimit: NEIGHBOR_LIMIT });
		const cpu = await measure(ITERATIONS, () => rebuildStaticTownNeighborSelection(staticTown, NEIGHBOR_LIMIT), staticTown.overlapCandidateCounts[0] ?? 0);
		cityRuns.push({
			cityCount,
			staticTown: {
				cityCount: staticTown.cityCount,
				sectorCount: staticTown.sectorCount,
				cityNed2EcefMatrices: staticTown.cityNed2EcefMatrices,
			},
			cpu,
		});
	}

	await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
	const gpuReport = await page.evaluate(async ({ cityRuns, iterations, neighborLimit }) => {
		const { createStaticTownSelectionGpuRunner } = await import('/src/lib/compute/backends/static-town-selection-gpu.ts');

		const hasWebGpu = Boolean((navigator as any).gpu);
		const gpuDevice = hasWebGpu ? await (async () => {
			const adapter = await (navigator as any).gpu.requestAdapter();
			if (!adapter) return null;
			return adapter.requestDevice();
		})() : null;
		const gpuRunner = gpuDevice ? await createStaticTownSelectionGpuRunner(gpuDevice) : null;

		const measure = async <T>(iterations: number, fn: () => Promise<T> | T, checksumValue?: number) => {
			const times: number[] = [];
			const memorySamples: number[] = [];
			const readMemoryBytes = () => Number((performance as any).memory?.usedJSHeapSize ?? 0);
			memorySamples.push(readMemoryBytes());
			for (let i = 0; i < iterations; i += 1) {
				const startedAt = performance.now();
				await fn();
				times.push(performance.now() - startedAt);
				memorySamples.push(readMemoryBytes());
			}
			times.sort((left, right) => left - right);
			const total = times.reduce((sum, value) => sum + value, 0);
			return { iterations, checksum: checksumValue ?? 0, meanMs: total / iterations, minMs: times[0] ?? 0, maxMs: times[times.length - 1] ?? 0, memory: { startBytes: memorySamples[0] ?? 0, peakBytes: Math.max(...memorySamples), endBytes: memorySamples[memorySamples.length - 1] ?? 0, deltaBytes: (memorySamples[memorySamples.length - 1] ?? 0) - (memorySamples[0] ?? 0) } };
		};

		const report: Array<{ cityCount: number; gpu: any; gpuAvailable: boolean }> = [];
		for (const run of cityRuns as Array<{ cityCount: number; staticTown: { cityCount: number; sectorCount: number; cityNed2EcefMatrices: Float32Array } }>) {
			const gpuValidation = gpuRunner ? await gpuRunner.run(run.staticTown, neighborLimit) : null;
			const gpu = gpuRunner ? await measure(iterations, () => gpuRunner.dispatch(run.staticTown, neighborLimit), gpuValidation?.overlapCandidateCounts[0] ?? 0) : { iterations, checksum: 0, meanMs: 0, minMs: 0, maxMs: 0 };
			report.push({ cityCount: run.cityCount, gpu, gpuAvailable: Boolean(gpuRunner) });
		}

		gpuRunner?.dispose();
		gpuDevice?.destroy();
		return { generatedAtIso: new Date().toISOString(), report };
	}, {
		cityRuns,
		iterations: ITERATIONS,
		neighborLimit: NEIGHBOR_LIMIT,
	});

	const gpuByCityCount = new Map(gpuReport.report.map((entry) => [entry.cityCount, entry]));
	const report = {
		generatedAtIso: gpuReport.generatedAtIso,
		sectorCount: SECTOR_COUNT,
		neighborLimit: NEIGHBOR_LIMIT,
		report: cityRuns.map((entry) => ({
			cityCount: entry.cityCount,
			cpu: entry.cpu,
			gpu: gpuByCityCount.get(entry.cityCount)?.gpu ?? { iterations: ITERATIONS, checksum: 0, meanMs: 0, minMs: 0, maxMs: 0, memory: { startBytes: 0, peakBytes: 0, endBytes: 0, deltaBytes: 0 } },
			gpuAvailable: gpuByCityCount.get(entry.cityCount)?.gpuAvailable ?? false,
		})),
	};

	mkdirSync(REPORT_ROOT, { recursive: true });
	writeFileSync(JSON_REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
	writeFileSync(
		MD_REPORT_PATH,
		[
			'# Static Town Selection Benchmark',
			'',
			`Generated at: ${report.generatedAtIso}`,
			`- sectorCount: ${report.sectorCount}`,
			`- neighborLimit: ${report.neighborLimit}`,
			'',
			...report.report.flatMap((entry) => [
			`## ${entry.cityCount} cities`,
			`- CPU: ${entry.cpu.meanMs.toFixed(2)} ms mean (${entry.cpu.minMs.toFixed(2)} to ${entry.cpu.maxMs.toFixed(2)})`,
			`- CPU memory: ${(entry.cpu.memory.peakBytes / 1024 / 1024).toFixed(2)} MiB peak, delta ${(entry.cpu.memory.deltaBytes / 1024 / 1024).toFixed(2)} MiB`,
			`- GPU: ${entry.gpu.meanMs.toFixed(2)} ms mean (${entry.gpu.minMs.toFixed(2)} to ${entry.gpu.maxMs.toFixed(2)})`,
			`- GPU memory: ${(entry.gpu.memory.peakBytes / 1024 / 1024).toFixed(2)} MiB peak, delta ${(entry.gpu.memory.deltaBytes / 1024 / 1024).toFixed(2)} MiB`,
			`- GPU available: ${entry.gpuAvailable ? 'yes' : 'no'}`,
			'',
		]),
	].join('\n'),
	);

	expect(report.report.length).toBe(CITY_COUNTS.length);
});
