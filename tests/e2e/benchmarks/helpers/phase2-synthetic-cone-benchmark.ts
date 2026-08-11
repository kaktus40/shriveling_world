import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Page } from '@playwright/test';
import { groupComparisons, groupDurations, groupProfileDurationDeltas, renderHtmlReport, renderMarkdownReport, type BenchmarkReport } from './phase2-synthetic-cone';
import { ensureSynthetic5000Dataset, readSyntheticDatasetFiles } from './phase2-synthetic-cone.node';

const SYNTHETIC_DATASET_DIR = resolve(process.cwd(), 'benchmark', 'synthetic-dataset');
const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');
const MIN_EDGES_PER_CITY = 20;
const MAX_EDGES_PER_CITY = 50;
const AIR_EDGE_RATIO = 0.4;
const DATASET_SEED = 42;

const BENCHMARK_AZIMUTH_SAMPLE_COUNT = 360;
const BENCHMARK_SECTOR_COUNT = 36;
const BENCHMARK_NEIGHBOR_LIMIT = 100;
const BENCHMARK_ATTENUATION_RADIANS = Math.PI / 12;

type BenchmarkMode = 'parity' | 'performance';

const BENCHMARK_SCENARIOS: Record<BenchmarkMode, {
	readonly cityCountPerCountry: number;
	readonly years: readonly number[];
	readonly coneLengths: readonly number[];
	readonly restrictionModes: readonly string[];
	readonly algorithmNames: readonly ('bidirectional' | 'exhaustive')[];
	readonly stabilityLimits: readonly number[];
	readonly debugCityLimit: number;
}> = {
parity: {
		cityCountPerCountry: 50,
		years: [2000, 2004],
		coneLengths: [2_000_000, 4_000_000, 7_000_000],
		restrictionModes: ['raw', 'country-only', 'cones-only', 'country-and-cones'],
		algorithmNames: ['bidirectional', 'exhaustive'],
		stabilityLimits: [32, 50, 180],
		debugCityLimit: 20,  // Debug mode: 20 villes pour itération rapide
	},
	performance: {
		cityCountPerCountry: 1250,
		years: [2000, 2004, 2008],
		coneLengths: [2_000_000, 4_000_000, 7_000_000],
		restrictionModes: ['country-and-cones'],
		algorithmNames: ['bidirectional'],
		stabilityLimits: [180],
		debugCityLimit: 0,
	},
};

export async function runPhase2SyntheticConeBenchmark(page: Page, benchmarkMode: BenchmarkMode): Promise<BenchmarkReport> {
	const JSON_REPORT_PATH = resolve(REPORT_ROOT, `phase2-synthetic-cone-${benchmarkMode}.latest.json`);
	const MD_REPORT_PATH = resolve(REPORT_ROOT, `phase2-synthetic-cone-${benchmarkMode}.latest.md`);
	const HTML_REPORT_PATH = resolve(REPORT_ROOT, `phase2-synthetic-cone-${benchmarkMode}.latest.html`);
	const scenario = BENCHMARK_SCENARIOS[benchmarkMode];
	const debugWebgpuFailures = process.env.DEBUG_PHASE2_WEBGPU === '1';
	const debugWebgpuOnly = process.env.DEBUG_PHASE2_WEBGPU_ONLY === '1' && benchmarkMode !== 'parity';
	const debugCityLimit = Number(process.env.DEBUG_PHASE2_CITY_LIMIT ?? 0) || 0;
	const debugMaxRuns = Number(process.env.DEBUG_PHASE2_MAX_RUNS ?? 0) || 0;
	const debugWebgpuTiming = process.env.DEBUG_PHASE2_WEBGPU_TIMING === '1';

	await ensureSynthetic5000Dataset(SYNTHETIC_DATASET_DIR, scenario.cityCountPerCountry, MIN_EDGES_PER_CITY, MAX_EDGES_PER_CITY, AIR_EDGE_RATIO, DATASET_SEED);
	const syntheticFiles = readSyntheticDatasetFiles(SYNTHETIC_DATASET_DIR);
	const generatedAtIso = new Date().toISOString();

	await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60_000 });
	const baseUrl = page.url();

	const report = await page.evaluate(async (args) => {
		const memoryNow = () => Number((performance as any).memory?.usedJSHeapSize ?? 0);
		const im = (path: string) => import(new URL(path, args.baseUrl).href);
		const helpers = await im('/src/lib/benchmarks/phase2-synthetic-cone.ts');
		const { mergeScientificDatasetFiles, computeScientificTimeline, ingestDataset, prepareDataset } = await im('/src/lib/domain/data/index.ts');
		const { APP_DEFAULT_PROJECTION_SETTINGS } = await im('/src/lib/application/app/projection.ts');
		const { createBabylonEngine } = await im('/src/lib/compute/backends/engine-factory.ts');
		const { createRawWebGpuConeEngine } = await im('/src/lib/compute/backends/raw-cone-factory.ts');
		const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
		const { packCityMatricesColumns } = await im('/src/lib/compute/shared/final-cone-geometry.ts');
		const { encodeFinalConeRestrictionMode } = await im('/src/lib/compute/shared/final-cone-restriction.ts');
		const { APP_GLOBE_RADIUS } = await im('/src/lib/application/app/geometry.ts');
		const { EARTH_RADIUS_METERS } = await im('/src/lib/compute/shared/constants.ts');
		const { buildAnnualEdgeSamples, computeDynamicTownPrecompute } = await im('/src/lib/domain/precompute/index.ts');
		const { buildConeMeshDescriptors: buildConeMeshDescriptorsFloat32, buildNativeConeMeshDescriptors } = await im('/src/lib/application/app/cone-finalization.ts');
		const { computeFusedConesReference, buildNeighborsByCity } = await im('/src/lib/compute/reference/fused-cones-reference.ts');

		const merged = mergeScientificDatasetFiles('synthetic-5000', args.syntheticFiles as { name: string; text: string }[]);
		const timeline = computeScientificTimeline(merged);
		const isParityBenchmark = args.benchmarkMode === 'parity';
		const subsetCityLimit = args.debugCityLimit > 0 ? Math.min(args.debugCityLimit, merged.cities.length) : isParityBenchmark ? 200 : args.debugWebgpuOnly ? 150 : merged.cities.length;
		const selectedCities = merged.cities.slice(0, subsetCityLimit);
		const selectedCityCodes = new Set(selectedCities.map((city) => String(city.cityCode)));
		const selectedTransportNetwork = merged.transportNetwork.filter((edge) => selectedCityCodes.has(String(edge.cityCodeOri)) && selectedCityCodes.has(String(edge.cityCodeDes)));
		const yearlyRoadAlphaDegrees = Object.fromEntries(timeline.years.map((year) => [year, ((timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180) / Math.PI]));
		const sourceDataset = {
			datasetKey: args.debugWebgpuOnly ? 'synthetic-150-debug' : 'synthetic-5000',
			cities: selectedCities.map((city) => ({
				code: String(city.cityCode),
				name: city.cityName,
				latitudeDegrees: city.latitude,
				longitudeDegrees: city.longitude,
				yearlyRoadAlphaDegrees,
			})),
			edges: selectedTransportNetwork.map((edge) => ({
				originCode: String(edge.cityCodeOri),
				destinationCode: String(edge.cityCodeDes),
			})),
		};
		const preparedDataset = prepareDataset(ingestDataset(sourceDataset));
		const cityCount = preparedDataset.cities.length;
		const edgeCount = preparedDataset.edges.length;
		const selectedYears = args.years.filter((year: number) => preparedDataset.yearValues.includes(year));
		const runs = [] as any[];
		const comparisons = [] as any[];
		const skippedErrors: string[] = [];
		const cpuOracleCache = new Map<string, Float32Array>();
		const CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS = 1;
		const terrestrialModeCodes = new Set((merged as any).transportModes.filter((mode: any) => mode.terrestrial).map((mode: any) => mode.code));
		const annualEdges = (merged as any).transportNetwork
			.map((edge: any) => ({
				originCityIndex: preparedDataset.cityIndexByCode.get(String(edge.cityCodeOri)) ?? -1,
				destinationCityIndex: preparedDataset.cityIndexByCode.get(String(edge.cityCodeDes)) ?? -1,
				transportModeCode: edge.transportModeCode,
				eYearBegin: edge.eYearBegin,
				eYearEnd: edge.eYearEnd,
			}))
			.filter((edge: any) => edge.originCityIndex >= 0 && edge.destinationCityIndex >= 0);
		let stopEarly = false;

		const compareSharedPrefix = (left: ArrayLike<number> | undefined | null, right: ArrayLike<number> | undefined | null, tolerance = 1e-5, relativeTolerance = 0) => {
			if (!left || !right) return { sampleCount: 0, mismatchCount: 0, maxAbs: 0, meanAbs: 0, stdDevAbs: 0, firstMismatchIndex: null };
			const sharedLength = Math.min(left.length, right.length);
			return helpers.compareNumericArrays(
				left instanceof Float32Array ? left.subarray(0, sharedLength) : new Float32Array(left as ArrayLike<number>).subarray(0, sharedLength),
				right instanceof Float32Array ? right.subarray(0, sharedLength) : new Float32Array(right as ArrayLike<number>).subarray(0, sharedLength),
				tolerance,
				{ relativeTolerance },
			);
		};

		const mean = (values: ArrayLike<number> | undefined | null) => {
			if (!values || values.length === 0) return 0;
			let total = 0;
			for (let index = 0; index < values.length; index += 1) total += values[index] ?? 0;
			return total / values.length;
		};

		const measureMemory = () => ({ startBytes: memoryNow(), peakBytes: memoryNow(), endBytes: memoryNow(), deltaBytes: 0 });

		const runProfile = async (profile: 'webgl2' | 'webgpu', year: number, coneLengthMeters: number, restrictionMode: string, algorithm: 'bidirectional' | 'exhaustive', stabilityLimit: number) => {
			const encodedRestrictionMode = encodeFinalConeRestrictionMode(restrictionMode as any);
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 64;
			document.body.appendChild(canvas);
			let handle: { dispose: () => void; engine: any } | null = null;
			let engine: any = null;
			try {
				const gl = profile === 'webgl2' ? canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true }) : null;
				if (profile === 'webgl2' && !gl) throw new Error('WebGL2 context unavailable');
				if (profile === 'webgpu') {
					const rawHandle = await createRawWebGpuConeEngine();
					handle = { dispose: () => rawHandle.dispose(), engine: rawHandle.engine };
					engine = rawHandle.engine;
				} else {
					handle = await createBabylonEngine(profile, canvas);
					engine = new WebGl2ConeGpuEngine(handle.engine, gl!);
				}
				const staticTown = await engine.computeStaticTown(preparedDataset, args.sectorCount, args.neighborLimit);
				await engine.setStaticTownPrecompute(staticTown);
				const cityMatrices = packCityMatricesColumns(staticTown, cityCount);

				const timings = { pipelinePrepareMs: 0, alphaPrecomputeMs: 0, fusedConesMs: 0, finalConesMs: 0, totalMs: 0 };
				const gpuTimings = { fusedConesGpuMs: -1, finalConesGpuMs: -1 };
				const gl2TimerExt = gl?.getExtension('EXT_disjoint_timer_query_webgl2') ?? null;
				const gl1TimerExt = gl2TimerExt ? null : (gl?.getExtension('EXT_disjoint_timer_query') ?? null);
				const timerApi = gl2TimerExt ?? gl1TimerExt;
				const measureGpuTime = async <T>(fn: () => Promise<T>): Promise<{ result: T; gpuMs: number }> => {
					if (!timerApi || !gl) {
						const result = await fn();
						return { result, gpuMs: -1 };
					}
					const timeElapsedTarget = (gl2TimerExt ?? gl1TimerExt!).TIME_ELAPSED_EXT;
					const createTimerQuery = () => (gl2TimerExt ? gl.createQuery() : gl1TimerExt!.createQueryEXT());
					const beginTimer = (query: WebGLQuery) => {
						if (gl2TimerExt) gl.beginQuery(timeElapsedTarget, query);
						else gl1TimerExt!.beginQueryEXT(timeElapsedTarget, query);
					};
					const endTimer = () => {
						if (gl2TimerExt) gl.endQuery(timeElapsedTarget);
						else gl1TimerExt!.endQueryEXT(timeElapsedTarget);
					};
					const queryResultAvailable = (query: WebGLQuery) => (gl2TimerExt ? gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) : gl1TimerExt!.getQueryObjectEXT(query, gl1TimerExt.QUERY_RESULT_AVAILABLE_EXT));
					const queryResultNs = (query: WebGLQuery) => (gl2TimerExt ? gl.getQueryParameter(query, gl.QUERY_RESULT) : gl1TimerExt!.getQueryObjectEXT(query, gl1TimerExt.QUERY_RESULT_EXT));
					const deleteTimerQuery = (query: WebGLQuery) => (gl2TimerExt ? gl.deleteQuery(query) : gl1TimerExt!.deleteQueryEXT(query));
					const query = createTimerQuery();
					beginTimer(query);
					const result = await fn();
					endTimer();
					let gpuNs = 0;
					for (let i = 0; i < 100; i++) {
						if (queryResultAvailable(query)) {
							gpuNs = queryResultNs(query);
							break;
						}
						await new Promise((r) => setTimeout(r, 0));
					}
					deleteTimerQuery(query);
					return { result, gpuMs: gpuNs / 1e6 };
				};
				const memory = measureMemory();

				const pipelinePrepareStartedAt = performance.now();
				await engine.prepareFusedCones(cityCount, args.azimuthSampleCount, args.neighborLimit, { includeDebugMetadata: true, stabilityLimit, algorithmMode: algorithm === 'exhaustive' ? 1 : 0 });
				await engine.prepareFinalCones(cityCount, args.azimuthSampleCount);
				timings.pipelinePrepareMs = Math.round(performance.now() - pipelinePrepareStartedAt);

				const alphaStartedAt = performance.now();
				const annualSamples = buildAnnualEdgeSamples({ preparedDataset, mergedDataset: merged, staticTown, timeline, year });
				const dynamicTown = computeDynamicTownPrecompute(preparedDataset, staticTown, timeline).get(year);
				if (!dynamicTown) throw new Error(`Missing dynamic town for year ${year}`);
				timings.alphaPrecomputeMs = Math.round(performance.now() - alphaStartedAt);

				const fusedStartedAt = performance.now();
				const fusedOutput = await engine.dispatchFusedCones(staticTown, dynamicTown, coneLengthMeters, annualSamples?.cones, args.attenuationRadians, { mode: 'readback' });
				timings.fusedConesMs = Math.round(performance.now() - fusedStartedAt);

				if (profile === 'webgpu') {
					gpuTimings.fusedConesGpuMs = Math.round(fusedOutput.gpuTimingsMs ?? -1);
				} else {
					const { gpuMs: fusedConesGpuMs } = await measureGpuTime(() =>
						engine.dispatchFusedCones(staticTown, dynamicTown, coneLengthMeters, annualSamples?.cones, args.attenuationRadians, { mode: 'readback' }));
					gpuTimings.fusedConesGpuMs = Math.round(fusedConesGpuMs);
				}

				const fusedConesData = fusedOutput.kind === 'readback' ? fusedOutput.fusedCones : undefined;

				let cpuFusedCones: Float32Array | undefined;
				let cpuOracleMs = -1;
				let neighborsByCity: ReadonlyMap<number, readonly number[]> | undefined;
				if (args.benchmarkMode === 'parity') {
					const cpuKey = `${year}|${coneLengthMeters}`;
					cpuFusedCones = cpuOracleCache.get(cpuKey);
					neighborsByCity = buildNeighborsByCity(staticTown.overlapCandidates, staticTown.overlapCandidateCounts, args.neighborLimit);
					if (!cpuFusedCones) {
						const cpuOracleStartedAt = performance.now();
						const yearlySpeeds = timeline.yearlyData.get(year);
						if (!yearlySpeeds) throw new Error(`Missing yearly speeds for year ${year}`);
						cpuFusedCones = computeFusedConesReference({
							cityMatrices: staticTown.cityNed2EcefMatrices,
							neighborsByCity,
							annualEdges,
							terrestrialModeCodes,
							year,
							yearlySpeeds: { maxSpeed: yearlySpeeds.maxSpeed, modeSpeeds: yearlySpeeds.modeSpeeds, roadAlpha: yearlySpeeds.roadAlpha },
							coneLengthMeters,
							attenuationRadians: args.attenuationRadians,
							azimuthSampleCount: args.azimuthSampleCount,
						});
						cpuOracleCache.set(cpuKey, cpuFusedCones);
						cpuOracleMs = Math.round(performance.now() - cpuOracleStartedAt);
					}
				}

				const finalStartedAt = performance.now();
				const finalOutput = await engine.dispatchFinalCones(
					fusedOutput.kind === 'native' ? fusedOutput : (fusedConesData ? new Float32Array(fusedConesData) : undefined),
					new Float32Array(cityCount * args.azimuthSampleCount).fill(Math.PI * EARTH_RADIUS_METERS),
					cityMatrices,
					{
						cityCount,
						azimuthSampleCount: args.azimuthSampleCount,
						restrictionMode: encodedRestrictionMode,
						coneLengthMeters,
						userScale: APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
						projectionStart: 'none',
						projectionEnd: 'none',
						projectionPercent: 0,
						projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
						projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
					},
					{ mode: 'readback' },
				);
				timings.finalConesMs = Math.round(performance.now() - finalStartedAt);
				if (profile === 'webgpu') {
					gpuTimings.finalConesGpuMs = Math.round(finalOutput.gpuTimingsMs ?? -1);
				} else {
					const { gpuMs: finalConesGpuMs } = await measureGpuTime(() =>
						engine.dispatchFinalCones(
							fusedOutput.kind === 'native' ? fusedOutput : (fusedConesData ? new Float32Array(fusedConesData) : undefined),
							new Float32Array(cityCount * args.azimuthSampleCount).fill(Math.PI * EARTH_RADIUS_METERS),
							cityMatrices,
							{
								cityCount,
								azimuthSampleCount: args.azimuthSampleCount,
								restrictionMode: encodedRestrictionMode,
								coneLengthMeters,
								userScale: APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
								projectionStart: 'none',
								projectionEnd: 'none',
								projectionPercent: 0,
								projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
								projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
							},
							{ mode: 'readback' },
						));
					gpuTimings.finalConesGpuMs = Math.round(finalConesGpuMs);
				}

				const finalNativeStartedAt = performance.now();
				await engine.dispatchFinalCones(
					fusedOutput.kind === 'native' ? fusedOutput : (fusedConesData ? new Float32Array(fusedConesData) : undefined),
					new Float32Array(cityCount * args.azimuthSampleCount).fill(Math.PI * EARTH_RADIUS_METERS),
					cityMatrices,
					{
						cityCount,
						azimuthSampleCount: args.azimuthSampleCount,
						restrictionMode: encodedRestrictionMode,
						coneLengthMeters,
						userScale: APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
						projectionStart: 'none',
						projectionEnd: 'none',
						projectionPercent: 0,
						projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
						projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
					},
					{ mode: 'native' },
				);
				const finalConesNativeMs = Math.round(performance.now() - finalNativeStartedAt);

				let descriptorBuildFloat32Ms = -1;
				let descriptorBuildNativeMs = -1;
				if (finalOutput.kind === 'float32') {
					const projectionConstants = {
						projectionStart: 'none' as const,
						projectionEnd: 'none' as const,
						projectionPercent: 0,
						projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
						projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
					};
					const startFloat32 = performance.now();
					buildConeMeshDescriptorsFloat32(
						finalOutput.finalConeGeometry,
						finalOutput.finalConeUvs,
						args.azimuthSampleCount,
						cityCount,
						preparedDataset.cities,
						projectionConstants,
					);
					descriptorBuildFloat32Ms = Math.round(performance.now() - startFloat32);

					const mockNativeBuffer = { kind: 'native' as const, dataBuffer: {} as any, vertexCount: cityCount * args.azimuthSampleCount };
					const startNative = performance.now();
					buildNativeConeMeshDescriptors(
						mockNativeBuffer,
						mockNativeBuffer,
						args.azimuthSampleCount,
						cityCount,
						preparedDataset.cities,
						projectionConstants,
					);
					descriptorBuildNativeMs = Math.round(performance.now() - startNative);
				}

				timings.totalMs = timings.pipelinePrepareMs + timings.alphaPrecomputeMs + timings.fusedConesMs + timings.finalConesMs;

				memory.peakBytes = Math.max(memory.startBytes, memoryNow());
				memory.endBytes = memoryNow();
				memory.deltaBytes = memory.endBytes - memory.startBytes;

				return {
					run: {
						year,
						coneLengthMeters,
						restrictionMode: restrictionMode as any,
						profile,
						algorithm,
						stabilityLimit,
						stageDurations: timings,
					fusedConesCount: fusedConesData ? fusedConesData.length : 0,
					finalGeometryCount: finalOutput.kind === 'float32' ? finalOutput.finalConeGeometry.length : finalOutput.finalConeGeometry.vertexCount,
					descriptorBuildFloat32Ms,
					descriptorBuildNativeMs,
					finalConesNativeMs,
					cpuOracleMs,
					gpuTimings,
					memory,
				},
					fusedCones: fusedConesData,
					finalOutput,
					cpuFusedCones,
					cpuTraceInputs: args.benchmarkMode === 'parity' ? { cityMatrices: staticTown.cityNed2EcefMatrices, neighborsByCity } : undefined,
				};
			} finally {
				engine?.disposeResources?.();
				handle?.dispose();
				canvas.remove();
			}
		};

		for (const restrictionMode of args.restrictionModes as string[]) {
			if (stopEarly) break;
			for (const year of selectedYears) {
				if (stopEarly) break;
				for (const coneLengthMeters of args.coneLengths as number[]) {
					if (stopEarly) break;
					console.log(`Running parity benchmark: restriction=${restrictionMode}, year=${year}, coneLength=${coneLengthMeters}`);
					const recordsByProfile: any = { webgl2: [], webgpu: [] };
					for (const profile of ['webgl2', 'webgpu'] as const) {
						if (args.debugWebgpuOnly && profile === 'webgl2') continue;
						for (const algorithm of args.algorithmNames as readonly ('bidirectional' | 'exhaustive')[]) {
							if (stopEarly) break;
							for (const stabilityLimit of (algorithm === 'bidirectional' ? args.stabilityLimits : [360]) as readonly number[]) {
								try {
								const { run, fusedCones, finalOutput, cpuFusedCones, cpuTraceInputs } = await runProfile(profile, year, coneLengthMeters, restrictionMode, algorithm, stabilityLimit);
								runs.push(run);
								recordsByProfile[profile].push({ algorithm, stabilityLimit, restrictionMode, fusedCones, finalOutput, cpuFusedCones, cpuTraceInputs });
								if (args.debugMaxRuns > 0 && runs.length >= args.debugMaxRuns) stopEarly = true;
							} catch (error) {
									const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
									skippedErrors.push(`${profile}/${algorithm}/SL${stabilityLimit} @ ${year}: ${message}`);
									if (args.debugWebgpuFailures && profile === 'webgpu') throw error;
								}
								if (stopEarly) break;
							}
							if (stopEarly) break;
						}
					}

					if (args.benchmarkMode === 'parity') {
						for (const profile of ['webgl2', 'webgpu'] as const) {
							const exhaustive = recordsByProfile[profile].find((record: any) => record.algorithm === 'exhaustive' && record.stabilityLimit === 360);
							if (!exhaustive) continue;
							for (const bidirectional of recordsByProfile[profile].filter((record: any) => record.algorithm === 'bidirectional')) {
								comparisons.push({ kind: 'algorithm', stage: 'fused-cones', year, coneLengthMeters, restrictionMode, profile, otherProfile: profile, algorithm: 'bidirectional', otherAlgorithm: 'exhaustive', stabilityLimit: bidirectional.stabilityLimit, otherStabilityLimit: exhaustive.stabilityLimit, stats: helpers.compareNumericArrays(bidirectional.fusedCones, exhaustive.fusedCones) });
								comparisons.push({ kind: 'algorithm', stage: 'final-cones', year, coneLengthMeters, restrictionMode, profile, otherProfile: profile, algorithm: 'bidirectional', otherAlgorithm: 'exhaustive', stabilityLimit: bidirectional.stabilityLimit, otherStabilityLimit: exhaustive.stabilityLimit, stats: helpers.compareNumericArrays(bidirectional.finalOutput?.finalConeGeometry, exhaustive.finalOutput?.finalConeGeometry) });
							}
						}

						for (const profile of ['webgl2', 'webgpu'] as const) {
							for (const record of recordsByProfile[profile]) {
								if (!record.cpuFusedCones) continue;
								const stats = compareSharedPrefix(record.cpuFusedCones, record.fusedCones, CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS, 1e-6);
								const debugParitySample = { stats, rimStats: null as any, tConeStats: null as any, firstMismatch: null as any };
								if (record.cpuFusedCones && record.fusedCones) {
									const sharedLength = Math.min(record.cpuFusedCones.length, record.fusedCones.length);
									const rimLeft = new Float32Array(sharedLength / 4 * 3);
									const rimRight = new Float32Array(sharedLength / 4 * 3);
									const tcLeft = new Float32Array(sharedLength / 4);
									const tcRight = new Float32Array(sharedLength / 4);
									for (let i = 0; i < sharedLength / 4; i += 1) {
										rimLeft.set(record.cpuFusedCones.slice(i * 4, i * 4 + 3), i * 3);
										rimRight.set(record.fusedCones.slice(i * 4, i * 4 + 3), i * 3);
										tcLeft[i] = record.cpuFusedCones[i * 4 + 3];
										tcRight[i] = record.fusedCones[i * 4 + 3];
									}
									debugParitySample.rimStats = helpers.compareNumericArrays(rimLeft, rimRight, CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS, 1e-6);
									debugParitySample.tConeStats = helpers.compareNumericArrays(tcLeft, tcRight, CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS, 1e-6);
									for (let i = 0; i < sharedLength; i += 1) {
										if (Math.abs((record.cpuFusedCones[i] ?? 0) - (record.fusedCones[i] ?? 0)) > CPU_ORACLE_ABSOLUTE_TOLERANCE_METERS) {
											const city = Math.floor(Math.floor(i / 4) / args.azimuthSampleCount);
											const sample = Math.floor(i / 4) % args.azimuthSampleCount;
											const channel = i % 4;
											debugParitySample.firstMismatch = { index: i, city, sample, channel, cpu: record.cpuFusedCones[i], gpu: record.fusedCones[i] };
											break;
										}
									}
									if (profile === 'webgl2' && record.algorithm === 'exhaustive' && debugParitySample.tConeStats?.mismatchCount && !(globalThis as any).__coneTraceDumped) {
										(globalThis as any).__coneTraceDumped = true;
										const targetRay = debugParitySample.tConeStats.firstMismatchIndex;
										const yearlySpeeds = timeline.yearlyData.get(year);
										const trace: any[] = [];
										const cpuTraced = computeFusedConesReference({
											cityMatrices: record.cpuTraceInputs.cityMatrices,
											neighborsByCity: record.cpuTraceInputs.neighborsByCity,
											annualEdges,
											terrestrialModeCodes,
											year,
											yearlySpeeds: { maxSpeed: yearlySpeeds!.maxSpeed, modeSpeeds: yearlySpeeds!.modeSpeeds, roadAlpha: yearlySpeeds!.roadAlpha },
											coneLengthMeters,
											attenuationRadians: args.attenuationRadians,
											azimuthSampleCount: args.azimuthSampleCount,
											debugCandidateTrace: (rayIndex: number, candidate: any) => {
												if (rayIndex === targetRay) trace.push({ ...candidate });
											},
										} as any);
										(globalThis as any).__coneTrace = {
											targetRay,
											city: Math.floor(targetRay / args.azimuthSampleCount),
											sample: targetRay % args.azimuthSampleCount,
											cpuTCone: cpuTraced[targetRay * 4 + 3],
											gpuTCone: record.fusedCones[targetRay * 4 + 3],
											traceCount: trace.length,
											hits: trace.filter((t: any) => t.distance > 0).slice(0, 8),
											bestHits: trace.filter((t: any) => t.accepted).slice(-3),
										};
									}
								}
								comparisons.push({ kind: 'cpu', stage: 'fused-cones', year, coneLengthMeters, restrictionMode, profile: 'cpu', otherProfile: profile, algorithm: record.algorithm, otherAlgorithm: record.algorithm, stabilityLimit: record.stabilityLimit, otherStabilityLimit: record.stabilityLimit, stats, debugParitySample, candidateTrace: (globalThis as any).__coneTrace ?? undefined });
							}
						}
					}

					for (const algorithm of ['bidirectional', 'exhaustive'] as const) {
						const profileLeft = recordsByProfile.webgl2.filter((record: any) => record.algorithm === algorithm);
						const profileRight = recordsByProfile.webgpu.filter((record: any) => record.algorithm === algorithm);
						for (const leftRecord of profileLeft) {
							const rightRecord = profileRight.find((record: any) => record.stabilityLimit === leftRecord.stabilityLimit);
							if (!rightRecord) continue;
							comparisons.push({ kind: 'profile', stage: 'fused-cones', year, coneLengthMeters, restrictionMode, profile: 'webgl2', otherProfile: 'webgpu', algorithm, otherAlgorithm: algorithm, stabilityLimit: leftRecord.stabilityLimit, otherStabilityLimit: rightRecord.stabilityLimit, stats: compareSharedPrefix(leftRecord.fusedCones, rightRecord.fusedCones) });
							comparisons.push({ kind: 'profile', stage: 'final-cones', year, coneLengthMeters, restrictionMode, profile: 'webgl2', otherProfile: 'webgpu', algorithm, otherAlgorithm: algorithm, stabilityLimit: leftRecord.stabilityLimit, otherStabilityLimit: rightRecord.stabilityLimit, stats: compareSharedPrefix(leftRecord.finalOutput?.finalConeGeometry, rightRecord.finalOutput?.finalConeGeometry) });
						}
					}
				}
			}
		}

		const report = {
			cityCount,
			edgeCount,
			yearCount: preparedDataset.yearValues.length,
			years: selectedYears,
			azimuthSampleCount: args.azimuthSampleCount,
			sectorCount: args.sectorCount,
			neighborLimit: args.neighborLimit,
			coneLengths: [...args.coneLengths],
			attenuationRadians: args.attenuationRadians,
			restrictionModes: args.restrictionModes,
			generatedAtIso: args.generatedAtIso,
			runs,
			skippedErrors,
			durationMeasurements: helpers.flattenDurations(runs),
			comparisons,
			durationSummary: helpers.groupDurations(runs),
			comparisonSummary: helpers.groupComparisons(comparisons),
		};

		if (report.runs.length === 0) {
			throw new Error(`No benchmark runs recorded. First skip: ${skippedErrors[0] ?? 'unknown'}`);
		}

		return report;
	}, {
		baseUrl,
		syntheticFiles,
		generatedAtIso,
		years: [...scenario.years],
		coneLengths: [...scenario.coneLengths],
		azimuthSampleCount: BENCHMARK_AZIMUTH_SAMPLE_COUNT,
		sectorCount: BENCHMARK_SECTOR_COUNT,
		neighborLimit: BENCHMARK_NEIGHBOR_LIMIT,
		attenuationRadians: BENCHMARK_ATTENUATION_RADIANS,
		restrictionModes: [...scenario.restrictionModes],
		debugWebgpuFailures,
		debugWebgpuOnly,
		debugCityLimit,
		debugMaxRuns,
		debugWebgpuTiming,
		benchmarkMode,
		algorithmNames: [...scenario.algorithmNames],
		stabilityLimits: [...scenario.stabilityLimits],
	});

	mkdirSync(REPORT_ROOT, { recursive: true });
	const enrichedReport = {
		...report,
		profileDeltaSummary: groupProfileDurationDeltas(report.runs),
	};
	const markdown = renderMarkdownReport(enrichedReport);
	const { durationSummary, comparisonSummary, profileDeltaSummary, ...jsonReport } = enrichedReport;
	writeFileSync(JSON_REPORT_PATH, `${JSON.stringify(jsonReport, null, 2)}\n`, 'utf8');
	writeFileSync(MD_REPORT_PATH, `${markdown}\n`, 'utf8');
	writeFileSync(HTML_REPORT_PATH, `${renderHtmlReport(enrichedReport, markdown)}\n`, 'utf8');

	return enrichedReport;
}
