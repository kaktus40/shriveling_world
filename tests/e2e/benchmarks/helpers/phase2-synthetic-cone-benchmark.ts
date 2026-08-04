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
		debugCityLimit: 200,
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
	const debugCityLimit = Number(process.env.DEBUG_PHASE2_CITY_LIMIT ?? 0) || scenario.debugCityLimit;
	const debugMaxRuns = Number(process.env.DEBUG_PHASE2_MAX_RUNS ?? 0) || 0;

	await ensureSynthetic5000Dataset(SYNTHETIC_DATASET_DIR, scenario.cityCountPerCountry, MIN_EDGES_PER_CITY, MAX_EDGES_PER_CITY, AIR_EDGE_RATIO, DATASET_SEED);
	const syntheticFiles = readSyntheticDatasetFiles(SYNTHETIC_DATASET_DIR);
	const generatedAtIso = new Date().toISOString();

	await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60_000 });
	const baseUrl = page.url();

	const report = await page.evaluate(async (args) => {
		const memoryNow = () => Number((performance as any).memory?.usedJSHeapSize ?? 0);
		const im = (path: string) => import(new URL(path, args.baseUrl).href);
		const helpers = await im('/src/lib/benchmarks/phase2-synthetic-cone.ts');
		const { readBackWebGl2Float32Texture } = await im('/src/lib/compute/webgl2/pass-utils.ts');
		const { mergeScientificDatasetFiles, computeScientificTimeline, ingestDataset, prepareDataset } = await im('/src/lib/domain/data/index.ts');
		const { APP_DEFAULT_PROJECTION_SETTINGS } = await im('/src/lib/application/app/projection.ts');
		const { createBabylonEngine } = await im('/src/lib/compute/backends/engine-factory.ts');
		const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
		const { WebGpuConeGpuEngine } = await im('/src/lib/compute/backends/webgpu-cone.ts');
		const { packCityMatricesColumns } = await im('/src/lib/compute/shared/final-cone-geometry.ts');
		const { encodeFinalConeRestrictionMode } = await im('/src/lib/compute/shared/final-cone-restriction.ts');
		const { APP_GLOBE_RADIUS } = await im('/src/lib/application/app/geometry.ts');
		const { EARTH_RADIUS_METERS } = await im('/src/lib/compute/shared/constants.ts');
		const { buildAnnualEdgeSamples, computeDynamicTownPrecompute } = await im('/src/lib/domain/precompute/index.ts');
		const { buildConeMeshDescriptors: buildConeMeshDescriptorsFloat32, buildNativeConeMeshDescriptors } = await im('/src/lib/application/app/cone-finalization.ts');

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
		let stopEarly = false;

		const compareSharedPrefix = (left: ArrayLike<number> | undefined | null, right: ArrayLike<number> | undefined | null) => {
			if (!left || !right) return { sampleCount: 0, mismatchCount: 0, maxAbs: 0, meanAbs: 0, stdDevAbs: 0, firstMismatchIndex: null };
			const sharedLength = Math.min(left.length, right.length);
			return helpers.compareNumericArrays(
				left instanceof Float32Array ? left.subarray(0, sharedLength) : new Float32Array(left as ArrayLike<number>).subarray(0, sharedLength),
				right instanceof Float32Array ? right.subarray(0, sharedLength) : new Float32Array(right as ArrayLike<number>).subarray(0, sharedLength),
			);
		};

		const mean = (values: ArrayLike<number> | undefined | null) => {
			if (!values || values.length === 0) return 0;
			let total = 0;
			for (let index = 0; index < values.length; index += 1) total += values[index] ?? 0;
			return total / values.length;
		};

		const measureMemory = () => ({ startBytes: memoryNow(), peakBytes: memoryNow(), endBytes: memoryNow(), deltaBytes: 0 });

		const readRawRim = async (profile: 'webgl2' | 'webgpu', engine: any, gl: WebGL2RenderingContext | null) => {
			const resources = engine.rawConesResources as any;
			const rayCount = cityCount * args.azimuthSampleCount;
			if (profile === 'webgpu') {
				const read = await resources.outputRawRimStorage.read(0, rayCount * 4 * Float32Array.BYTES_PER_ELEMENT, undefined, true);
				return new Float32Array(read, 0, rayCount * 4);
			}
			if (!gl) throw new Error('WebGL2 context unavailable while reading raw-cones');
			return readBackWebGl2Float32Texture(gl, resources.framebuffer, 0, resources.rawRimTextureWidth, resources.rawRimTextureHeight).subarray(0, rayCount * 4);
		};

		const runProfile = async (profile: 'webgl2' | 'webgpu', year: number, coneLengthMeters: number, restrictionMode: string, algorithm: 'bidirectional' | 'exhaustive', stabilityLimit: number) => {
			const encodedRestrictionMode = encodeFinalConeRestrictionMode(restrictionMode as any);
			const canvas = document.createElement('canvas');
			canvas.width = 64;
			canvas.height = 64;
			document.body.appendChild(canvas);
			let handle: { dispose: () => void; engine: any } | null = null;
			try {
				handle = await createBabylonEngine(profile, canvas);
				const gl = profile === 'webgl2' ? canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true }) : null;
				if (profile === 'webgl2' && !gl) throw new Error('WebGL2 context unavailable');
				const engine = profile === 'webgl2' ? new WebGl2ConeGpuEngine(handle.engine, gl!) : new WebGpuConeGpuEngine(handle.engine as any);
				const staticTown = await engine.computeStaticTown(preparedDataset, args.sectorCount, args.neighborLimit);
				await engine.setStaticTownPrecompute(staticTown);
				const cityMatrices = packCityMatricesColumns(staticTown, cityCount);

				const timings = { pipelinePrepareMs: 0, alphaPrecomputeMs: 0, rawConesMs: 0, intersectionsMs: 0, finalConesMs: 0, totalMs: 0 };
				const gpuTimings = { rawConesGpuMs: -1, intersectionsGpuMs: -1, finalConesGpuMs: -1 };
				const timerExt = gl?.getExtension('EXT_disjoint_timer_query') ?? null;
				const measureGpuTime = async <T>(fn: () => Promise<T>): Promise<{ result: T; gpuMs: number }> => {
					if (!timerExt) {
						const result = await fn();
						return { result, gpuMs: -1 };
					}
					const query = timerExt.createQueryEXT();
					timerExt.beginQueryEXT(timerExt.TIME_ELAPSED_EXT, query);
					const result = await fn();
					timerExt.endQueryEXT(timerExt.TIME_ELAPSED_EXT);
					let gpuNs = 0;
					for (let i = 0; i < 100; i++) {
						if (timerExt.getQueryObjectEXT(query, timerExt.QUERY_RESULT_AVAILABLE)) {
							gpuNs = timerExt.getQueryObjectEXT(query, timerExt.QUERY_RESULT_EXT);
							break;
						}
						await new Promise((r) => setTimeout(r, 0));
					}
					timerExt.deleteQueryEXT(query);
					return { result, gpuMs: gpuNs / 1e6 };
				};
				const memory = measureMemory();

				const pipelinePrepareStartedAt = performance.now();
				await engine.prepareRawCones(cityCount, args.azimuthSampleCount);
				await engine.prepareConeIntersections(cityCount, args.azimuthSampleCount, args.neighborLimit, { includeDebugMetadata: true, stabilityLimit, algorithmMode: algorithm === 'exhaustive' ? 1 : 0 });
				await engine.prepareFinalCones(cityCount, args.azimuthSampleCount);
				timings.pipelinePrepareMs = Math.round(performance.now() - pipelinePrepareStartedAt);

				const alphaStartedAt = performance.now();
				const annualSamples = buildAnnualEdgeSamples({ preparedDataset, mergedDataset: merged, staticTown, timeline, year });
				const dynamicTown = computeDynamicTownPrecompute(preparedDataset, staticTown, timeline).get(year);
				if (!dynamicTown) throw new Error(`Missing dynamic town for year ${year}`);
				timings.alphaPrecomputeMs = Math.round(performance.now() - alphaStartedAt);

				const rawStartedAt = performance.now();
				await engine.dispatchRawCones(staticTown, dynamicTown, coneLengthMeters, annualSamples?.cones, args.attenuationRadians, { mode: 'readback' });
				timings.rawConesMs = Math.round(performance.now() - rawStartedAt);
				const rawRim = await readRawRim(profile, engine, gl);

				const { gpuMs: rawConesGpuMs } = await measureGpuTime(() =>
					engine.dispatchRawCones(staticTown, dynamicTown, coneLengthMeters, annualSamples?.cones, args.attenuationRadians, { mode: 'readback' }));
				gpuTimings.rawConesGpuMs = Math.round(rawConesGpuMs);

				const intersectionsStartedAt = performance.now();
				const intersectionOutput = await engine.dispatchConeIntersections(cityMatrices, undefined, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, { includeDebugMetadata: true, mode: 'readback' });
				timings.intersectionsMs = Math.round(performance.now() - intersectionsStartedAt);
				const { gpuMs: intersectionsGpuMs } = await measureGpuTime(() =>
					engine.dispatchConeIntersections(cityMatrices, undefined, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, { includeDebugMetadata: true, mode: 'readback' }));
				gpuTimings.intersectionsGpuMs = Math.round(intersectionsGpuMs);

				const finalStartedAt = performance.now();
				const finalOutput = await engine.dispatchFinalCones(undefined, new Float32Array(cityCount * args.azimuthSampleCount).fill(Math.PI * EARTH_RADIUS_METERS), intersectionOutput.tCones, cityMatrices, {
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
				}, { mode: 'readback' });
				timings.finalConesMs = Math.round(performance.now() - finalStartedAt);
				const { gpuMs: finalConesGpuMs } = await measureGpuTime(() =>
					engine.dispatchFinalCones(undefined, new Float32Array(cityCount * args.azimuthSampleCount).fill(Math.PI * EARTH_RADIUS_METERS), intersectionOutput.tCones, cityMatrices, {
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
					}, { mode: 'readback' }));
				gpuTimings.finalConesGpuMs = Math.round(finalConesGpuMs);

				const finalNativeStartedAt = performance.now();
				await engine.dispatchFinalCones(undefined, new Float32Array(cityCount * args.azimuthSampleCount).fill(Math.PI * EARTH_RADIUS_METERS), intersectionOutput.tCones, cityMatrices, {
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
				}, { mode: 'native' });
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

				timings.totalMs = timings.pipelinePrepareMs + timings.alphaPrecomputeMs + timings.rawConesMs + timings.intersectionsMs + timings.finalConesMs;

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
						rawConeCount: rawRim.length,
						intersectionCount: intersectionOutput.tCones.length,
						finalGeometryCount: finalOutput.kind === 'float32' ? finalOutput.finalConeGeometry.length : finalOutput.finalConeGeometry.vertexCount,
						testedFaceCountMean: mean(intersectionOutput.testedFaceCounts),
						descriptorBuildFloat32Ms,
						descriptorBuildNativeMs,
						finalConesNativeMs,
						gpuTimings,
						memory,
					},
					rawCones: rawRim,
					intersections: intersectionOutput,
					finalOutput,
				};
			} finally {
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
					const recordsByProfile: any = { webgl2: [], webgpu: [] };
					for (const profile of ['webgl2', 'webgpu'] as const) {
						if (args.debugWebgpuOnly && profile === 'webgl2') continue;
						for (const algorithm of args.algorithmNames as readonly ('bidirectional' | 'exhaustive')[]) {
							if (stopEarly) break;
							for (const stabilityLimit of (algorithm === 'bidirectional' ? args.stabilityLimits : [360]) as readonly number[]) {
								try {
									const { run, rawCones, intersections, finalOutput } = await runProfile(profile, year, coneLengthMeters, restrictionMode, algorithm, stabilityLimit);
									runs.push(run);
									recordsByProfile[profile].push({ algorithm, stabilityLimit, restrictionMode, rawCones, intersections, finalOutput });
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
								comparisons.push({ kind: 'algorithm', stage: 'intersections', year, coneLengthMeters, restrictionMode, profile, otherProfile: profile, algorithm: 'bidirectional', otherAlgorithm: 'exhaustive', stabilityLimit: bidirectional.stabilityLimit, otherStabilityLimit: exhaustive.stabilityLimit, stats: helpers.compareNumericArrays(bidirectional.intersections.tCones, exhaustive.intersections.tCones) });
								if (bidirectional.intersections.testedFaceCounts && exhaustive.intersections.testedFaceCounts) {
									comparisons.push({ kind: 'algorithm', stage: 'intersections-debug-tested', year, coneLengthMeters, restrictionMode, profile, otherProfile: profile, algorithm: 'bidirectional', otherAlgorithm: 'exhaustive', stabilityLimit: bidirectional.stabilityLimit, otherStabilityLimit: exhaustive.stabilityLimit, stats: helpers.compareNumericArrays(bidirectional.intersections.testedFaceCounts, exhaustive.intersections.testedFaceCounts) });
								}
								if (bidirectional.intersections.winningNeighborCityIndexes && exhaustive.intersections.winningNeighborCityIndexes) {
									comparisons.push({ kind: 'algorithm', stage: 'intersections-debug-neighbor', year, coneLengthMeters, restrictionMode, profile, otherProfile: profile, algorithm: 'bidirectional', otherAlgorithm: 'exhaustive', stabilityLimit: bidirectional.stabilityLimit, otherStabilityLimit: exhaustive.stabilityLimit, stats: helpers.compareNumericArrays(bidirectional.intersections.winningNeighborCityIndexes, exhaustive.intersections.winningNeighborCityIndexes) });
									comparisons.push({ kind: 'algorithm', stage: 'intersections-debug-face', year, coneLengthMeters, restrictionMode, profile, otherProfile: profile, algorithm: 'bidirectional', otherAlgorithm: 'exhaustive', stabilityLimit: bidirectional.stabilityLimit, otherStabilityLimit: exhaustive.stabilityLimit, stats: helpers.compareNumericArrays(bidirectional.intersections.winningFaceIndexes, exhaustive.intersections.winningFaceIndexes) });
								}
								comparisons.push({ kind: 'algorithm', stage: 'final-cones', year, coneLengthMeters, restrictionMode, profile, otherProfile: profile, algorithm: 'bidirectional', otherAlgorithm: 'exhaustive', stabilityLimit: bidirectional.stabilityLimit, otherStabilityLimit: exhaustive.stabilityLimit, stats: helpers.compareNumericArrays(bidirectional.finalOutput?.finalConeGeometry, exhaustive.finalOutput?.finalConeGeometry) });
							}
						}
					}

					for (const algorithm of ['bidirectional', 'exhaustive'] as const) {
						const profileLeft = recordsByProfile.webgl2.filter((record: any) => record.algorithm === algorithm);
						const profileRight = recordsByProfile.webgpu.filter((record: any) => record.algorithm === algorithm);
						for (const leftRecord of profileLeft) {
							const rightRecord = profileRight.find((record: any) => record.stabilityLimit === leftRecord.stabilityLimit);
							if (!rightRecord) continue;
							comparisons.push({ kind: 'profile', stage: 'intersections', year, coneLengthMeters, restrictionMode, profile: 'webgl2', otherProfile: 'webgpu', algorithm, otherAlgorithm: algorithm, stabilityLimit: leftRecord.stabilityLimit, otherStabilityLimit: rightRecord.stabilityLimit, stats: compareSharedPrefix(leftRecord.intersections.tCones, rightRecord.intersections.tCones) });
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
