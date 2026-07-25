import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import {
	groupComparisons,
	groupDurations,
	renderHtmlReport,
	renderMarkdownReport,
	type BenchmarkReport,
	type ComparisonSample,
	type RunSample,
} from './helpers/phase2-synthetic-cone';
import {
	ensureSynthetic5000Dataset,
	readSyntheticDatasetFiles,
} from './helpers/phase2-synthetic-cone.node';

const SYNTHETIC_DATASET_DIR = resolve(process.cwd(), 'benchmark', 'synthetic-dataset');
const REPORT_ROOT = resolve(process.cwd(), 'benchmark', 'reports');
const JSON_REPORT_PATH = resolve(REPORT_ROOT, 'phase2-synthetic-cone-benchmark.latest.json');
const MD_REPORT_PATH = resolve(REPORT_ROOT, 'phase2-synthetic-cone-benchmark.latest.md');
const HTML_REPORT_PATH = resolve(REPORT_ROOT, 'phase2-synthetic-cone-benchmark.latest.html');

const CITYS_PER_COUNTRY = 1250;
const MIN_EDGES_PER_CITY = 20;
const MAX_EDGES_PER_CITY = 50;
const AIR_EDGE_RATIO = 0.4;
const DATASET_SEED = 42;

const BENCHMARK_AZIMUTH_SAMPLE_COUNT = 360;
const BENCHMARK_SECTOR_COUNT = 36;
const BENCHMARK_NEIGHBOR_LIMIT = 100;
const BENCHMARK_CONE_LENGTHS = [2_000_000, 4_000_000, 7_000_000] as const;
const BENCHMARK_YEAR_VALUES = [2000, 2004, 2008, 2012, 2016] as const;
const BENCHMARK_ATTENUATION_RADIANS = Math.PI / 12;
const BENCHMARK_RESTRICTION_MODE = 'country-and-cones';

test.describe.configure({ mode: 'serial' });

test.skip(process.env.RUN_PHASE2_SYNTHETIC_BENCHMARK !== '1', 'Set RUN_PHASE2_SYNTHETIC_BENCHMARK=1 to run the synthetic phase 2 benchmark.');

test('benchmarks synthetic cone timings and cross-profile coherence', async ({ page }) => {
	test.setTimeout(3_600_000);
	await ensureSynthetic5000Dataset(
		SYNTHETIC_DATASET_DIR,
		CITYS_PER_COUNTRY,
		MIN_EDGES_PER_CITY,
		MAX_EDGES_PER_CITY,
		AIR_EDGE_RATIO,
		DATASET_SEED,
	);
	const syntheticFiles = readSyntheticDatasetFiles(SYNTHETIC_DATASET_DIR);
	const generatedAtIso = new Date().toISOString();

	await page.goto('/app', { waitUntil: 'domcontentloaded', timeout: 60_000 });
	await expect(page.getByTestId('babylon-viewport')).toContainText('Scene ready: yes', {
		timeout: 120_000,
	});
	const baseUrl = page.url();

	const report = await page.evaluate(async ({ baseUrl, syntheticFiles, generatedAtIso, benchmarkYears, coneLengths, azimuthSampleCount, sectorCount, neighborLimit, attenuationRadians, restrictionMode }) => {
		const im = (path: string): Promise<any> => import(new URL(path, baseUrl).href);
		const helpers = await im('/src/lib/benchmarks/phase2-synthetic-cone.ts');
		const { readBackWebGl2Float32Buffer, readBackWebGl2Float32Texture } = await im('/src/lib/compute/webgl2/pass-utils.ts');
		const { computeCiseledConeBufferByteLength, computeFinalConeGeometryByteLength, computeFinalConeUvsByteLength } = await im('/src/lib/compute/shared/final-cone-geometry.ts');
		const { mergeScientificDatasetFiles, computeScientificTimeline, ingestDataset, prepareDataset } = await im('/src/lib/domain/data/index.ts');
		const { APP_DEFAULT_PROJECTION_SETTINGS } = await im('/src/lib/application/app/projection.ts');
		const { createBabylonEngine } = await im('/src/lib/compute/backends/engine-factory.ts');
		const { WebGl2ConeGpuEngine } = await im('/src/lib/compute/backends/webgl2-cone.ts');
		const { WebGpuConeGpuEngine } = await im('/src/lib/compute/backends/webgpu-cone.ts');
		const { packCityMatricesColumns } = await im('/src/lib/compute/shared/final-cone-geometry.ts');
		const { encodeFinalConeRestrictionMode } = await im('/src/lib/compute/shared/final-cone-restriction.ts');
		const { APP_GLOBE_RADIUS } = await im('/src/lib/application/app/geometry.ts');
		const { EARTH_RADIUS_METERS } = await im('/src/lib/compute/shared/constants.ts');
		const { computeDynamicTownPrecompute } = await im('/src/lib/domain/precompute/index.ts');

		const merged = mergeScientificDatasetFiles('synthetic-5000', syntheticFiles as { name: string; text: string }[]);
		const timeline = computeScientificTimeline(merged);
		const yearlyRoadAlphaDegrees = Object.fromEntries(
			timeline.years.map((year) => [year, ((timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180) / Math.PI]),
		);
		const sourceDataset = {
			datasetKey: 'synthetic-5000',
			cities: merged.cities.map((city) => ({
				code: String(city.cityCode),
				name: city.cityName,
				latitudeDegrees: city.latitude,
				longitudeDegrees: city.longitude,
				yearlyRoadAlphaDegrees,
			})),
			edges: merged.transportNetwork.map((edge) => ({
				originCode: String(edge.cityCodeOri),
				destinationCode: String(edge.cityCodeDes),
			})),
		};
		const preparedDataset = prepareDataset(ingestDataset(sourceDataset));
		const cityCount = preparedDataset.cities.length;
		const edgeCount = preparedDataset.edges.length;
		const encodedRestrictionMode = encodeFinalConeRestrictionMode(restrictionMode as any);
		const selectedYears = (benchmarkYears as number[]).filter((year) => preparedDataset.yearValues.includes(year));
		const runs: RunSample[] = [];
		const comparisons: ComparisonSample[] = [];

		const readRawRim = async (
			profile: 'webgl2' | 'webgpu',
			engine: any,
			gl: WebGL2RenderingContext | null,
		): Promise<Float32Array> => {
			const resources = engine.rawConesResources as any;
			const rayCount = cityCount * azimuthSampleCount;
			if (profile === 'webgpu') {
				const read = await resources.outputRawRimStorage.read(0, rayCount * 4 * Float32Array.BYTES_PER_ELEMENT, undefined, true);
				return new Float32Array(read, 0, rayCount * 4);
			}
			if (!gl) throw new Error('WebGL2 context unavailable while reading raw-cones');
			return readBackWebGl2Float32Texture(gl, resources.framebuffer, 0, resources.rawRimTextureWidth, resources.rawRimTextureHeight).subarray(0, rayCount * 4);
		};

		const readIntersections = async (
			profile: 'webgl2' | 'webgpu',
			engine: any,
			gl: WebGL2RenderingContext | null,
		): Promise<{ tCones: Float32Array }> => {
			const resources = engine.intersectionsResources as any;
			const rayCount = cityCount * azimuthSampleCount;
			if (profile === 'webgpu') {
				const read = await resources.outputTConesStorage.read(0, computeCiseledConeBufferByteLength(cityCount, azimuthSampleCount), undefined, true);
				return { tCones: new Float32Array(read, 0, rayCount) };
			}
			if (!gl) throw new Error('WebGL2 context unavailable while reading intersections');
			return { tCones: readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, resources.outputTConesBuffer, rayCount) };
		};

		const readFinalOutput = async (
			profile: 'webgl2' | 'webgpu',
			engine: any,
			gl: WebGL2RenderingContext | null,
		): Promise<{ finalConeGeometry: Float32Array; finalConeUvs: Float32Array }> => {
			const resources = (profile === 'webgpu' ? engine.combinedResources : engine.combinedRawFinalResources) as any;
			if (profile === 'webgpu') {
				const geometryRead = await resources.outputGeometryStorage.read(0, computeFinalConeGeometryByteLength(cityCount, azimuthSampleCount), undefined, true);
				const uvsRead = await resources.outputUvsStorage.read(0, computeFinalConeUvsByteLength(cityCount, azimuthSampleCount), undefined, true);
				return {
					finalConeGeometry: new Float32Array(geometryRead, 0, cityCount * azimuthSampleCount * 4),
					finalConeUvs: new Float32Array(uvsRead, 0, cityCount * (azimuthSampleCount + 1) * 2),
				};
			}
			if (!gl) throw new Error('WebGL2 context unavailable while reading final cones');
			return {
				finalConeGeometry: readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, resources.geometryOutputBuffer, cityCount * azimuthSampleCount * 4),
				finalConeUvs: readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, resources.rimUvOutputBuffer, cityCount * (azimuthSampleCount + 1) * 2),
			};
		};

		const compareSharedPrefix = (left: ArrayLike<number>, right: ArrayLike<number>) => {
			const sharedLength = Math.min(left.length, right.length);
			return helpers.compareNumericArrays(
				left instanceof Float32Array ? left.subarray(0, sharedLength) : new Float32Array(left as ArrayLike<number>).subarray(0, sharedLength),
				right instanceof Float32Array ? right.subarray(0, sharedLength) : new Float32Array(right as ArrayLike<number>).subarray(0, sharedLength),
			);
		};

		const runProfile = async (profile: 'webgl2' | 'webgpu', year: number, coneLengthMeters: number, algorithm: 'bidirectional' | 'exhaustive', stabilityLimit: number) => {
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
				const staticTown = await engine.computeStaticTown(preparedDataset, sectorCount, neighborLimit);
				const cityMatrices = packCityMatricesColumns(staticTown, cityCount);
				const compactPairInvariants = helpers.buildCompactPairInvariants(staticTown, cityCount, neighborLimit);

				const executePass = async (measure: boolean) => {
					const pipelinePrepareStartedAt = performance.now();
					await engine.prepareRawCones(cityCount, azimuthSampleCount);
					await engine.prepareConeIntersections(cityCount, azimuthSampleCount, neighborLimit, {
						includeDebugMetadata: true,
						stabilityLimit,
						algorithmMode: algorithm === 'exhaustive' ? 1 : 0,
					});
					await engine.prepareCombinedRawFinal(cityCount, azimuthSampleCount);
					const pipelinePrepareMs = measure ? Math.round(performance.now() - pipelinePrepareStartedAt) : 0;

					const alphaStartedAt = performance.now();
					const dynamicTown = computeDynamicTownPrecompute(preparedDataset, staticTown, timeline).get(year);
					if (!dynamicTown) throw new Error(`Missing dynamic town for year ${year}`);
					const alphaPrecomputeMs = measure ? Math.round(performance.now() - alphaStartedAt) : 0;

					const rawStartedAt = performance.now();
					await engine.dispatchRawCones(staticTown, dynamicTown, coneLengthMeters, attenuationRadians, { readback: false });
					const rawConesMs = measure ? Math.round(performance.now() - rawStartedAt) : 0;
					const rawConesResources = (engine as any).rawConesResources;
					if (profile === 'webgpu') {
						if (!rawConesResources?.cityPrevLinkIndexBySampleStorage || !rawConesResources?.cityNextLinkIndexBySampleStorage) {
							throw new Error('WebGPU raw-cones resources are missing prev/next lookup storage');
						}
						if (rawConesResources?.citiesDictStorage !== undefined) {
							throw new Error('WebGPU raw-cones resources still expose citiesDictStorage');
						}
					} else {
						if (!rawConesResources?.cityPrevLinkIndexBySampleTexture || !rawConesResources?.cityNextLinkIndexBySampleTexture) {
							throw new Error('WebGL2 raw-cones resources are missing prev/next lookup textures');
						}
						if (rawConesResources?.citiesDictTexture !== undefined) {
							throw new Error('WebGL2 raw-cones resources still expose citiesDictTexture');
						}
					}
					const rawRim = measure ? await readRawRim(profile, engine, gl) : new Float32Array(0);

					const intersectionsStartedAt = performance.now();
					await engine.dispatchConeIntersections(cityMatrices, undefined, staticTown.overlapCandidates, staticTown.overlapCandidateCounts, compactPairInvariants, { readback: false });
					const intersectionsMs = measure ? Math.round(performance.now() - intersectionsStartedAt) : 0;
					const intersections = measure ? await readIntersections(profile, engine, gl) : { tCones: new Float32Array(0) };

					const finalStartedAt = performance.now();
					await engine.dispatchCombinedRawFinal(
						undefined,
						new Float32Array(cityCount * azimuthSampleCount).fill(Math.PI * EARTH_RADIUS_METERS),
						intersections.tCones,
						cityMatrices,
						{
							cityCount,
							azimuthSampleCount,
							restrictionMode: encodedRestrictionMode,
							coneLengthMeters,
							userScale: APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
							projectionStart: 'none',
							projectionEnd: 'none',
							projectionPercent: 0,
							projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
							projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
						},
						{ readback: false },
					);
					const finalConesMs = measure ? Math.round(performance.now() - finalStartedAt) : 0;
					const finalOutput = measure ? await readFinalOutput(profile, engine, gl) : { finalConeGeometry: new Float32Array(0), finalConeUvs: new Float32Array(0) };
					const totalMs = pipelinePrepareMs + alphaPrecomputeMs + rawConesMs + intersectionsMs + finalConesMs;

					if (!measure) {
						return null;
					}

					const run = {
						year,
						coneLengthMeters,
						profile,
						algorithm,
						stabilityLimit,
						stageDurations: { pipelinePrepareMs, alphaPrecomputeMs, rawConesMs, intersectionsMs, finalConesMs, totalMs },
						rawConeCount: rawRim.length,
						intersectionCount: intersections.tCones.length,
						finalGeometryCount: finalOutput.finalConeGeometry.length,
					};

					return { run, rawCones: rawRim, intersections, finalOutput };
				};

				await executePass(false);
				return await executePass(true);
			} finally {
				handle?.dispose();
				canvas.remove();
			}
		};

		for (const year of selectedYears) {
			for (const coneLengthMeters of coneLengths as number[]) {
			const recordsByProfile: Record<'webgl2' | 'webgpu', Array<{
				algorithm: 'bidirectional' | 'exhaustive';
				stabilityLimit: number;
				rawCones: { rawConeRimEcef: Float32Array };
				intersections: { tCones: Float32Array; winningNeighborCityIndexes?: Uint32Array; winningFaceIndexes?: Uint32Array; testedFaceCounts?: Uint32Array };
				finalOutput: { finalConeGeometry: Float32Array; finalConeUvs: Float32Array };
			}>> = { webgl2: [], webgpu: [] };

			for (const profile of ['webgl2', 'webgpu'] as const) {
				for (const algorithm of ['bidirectional', 'exhaustive'] as const) {
					for (const stabilityLimit of algorithm === 'bidirectional' ? [32, 50, 180] as const : [360] as const) {
						try {
							const { run, rawCones, intersections, finalOutput } = await runProfile(profile, year, coneLengthMeters, algorithm, stabilityLimit);
							runs.push(run as any);
							recordsByProfile[profile].push({ algorithm, stabilityLimit, rawCones, intersections, finalOutput });
						} catch (error) {
							console.warn(`Skipping benchmark run for ${profile}/${algorithm}/SL${stabilityLimit} at year ${year}`, error);
						}
					}
				}
			}

				const compareAlgorithm = (profile: 'webgl2' | 'webgpu') => {
					const exhaustive = recordsByProfile[profile].find((record) => record.algorithm === 'exhaustive' && record.stabilityLimit === 360);
					if (!exhaustive) return;
					for (const bidirectional of recordsByProfile[profile].filter((record) => record.algorithm === 'bidirectional')) {
						const bidirectionalIntersections = bidirectional.intersections;
						const exhaustiveIntersections = exhaustive.intersections;
						comparisons.push({
							kind: 'algorithm',
							stage: 'intersections',
							year,
							coneLengthMeters,
							profile,
							otherProfile: profile,
							algorithm: 'bidirectional',
							otherAlgorithm: 'exhaustive',
							stabilityLimit: bidirectional.stabilityLimit,
							otherStabilityLimit: exhaustive.stabilityLimit,
							stats: helpers.compareNumericArrays(bidirectionalIntersections.tCones, exhaustiveIntersections.tCones),
						});
						if (bidirectionalIntersections.winningNeighborCityIndexes && exhaustiveIntersections.winningNeighborCityIndexes) {
							comparisons.push({
								kind: 'algorithm',
								stage: 'intersections-debug-neighbor',
								year,
								coneLengthMeters,
								profile,
								otherProfile: profile,
								algorithm: 'bidirectional',
								otherAlgorithm: 'exhaustive',
								stabilityLimit: bidirectional.stabilityLimit,
								otherStabilityLimit: exhaustive.stabilityLimit,
								stats: helpers.compareNumericArrays(bidirectionalIntersections.winningNeighborCityIndexes, exhaustiveIntersections.winningNeighborCityIndexes),
							});
							comparisons.push({
								kind: 'algorithm',
								stage: 'intersections-debug-face',
								year,
								coneLengthMeters,
								profile,
								otherProfile: profile,
								algorithm: 'bidirectional',
								otherAlgorithm: 'exhaustive',
								stabilityLimit: bidirectional.stabilityLimit,
								otherStabilityLimit: exhaustive.stabilityLimit,
								stats: helpers.compareNumericArrays(bidirectionalIntersections.winningFaceIndexes, exhaustiveIntersections.winningFaceIndexes),
							});
							comparisons.push({
								kind: 'algorithm',
								stage: 'intersections-debug-tested',
								year,
								coneLengthMeters,
								profile,
								otherProfile: profile,
								algorithm: 'bidirectional',
								otherAlgorithm: 'exhaustive',
								stabilityLimit: bidirectional.stabilityLimit,
								otherStabilityLimit: exhaustive.stabilityLimit,
								stats: helpers.compareNumericArrays(bidirectionalIntersections.testedFaceCounts, exhaustiveIntersections.testedFaceCounts),
							});
						}
						comparisons.push({
							kind: 'algorithm',
							stage: 'final-cones',
							year,
							coneLengthMeters,
							profile,
							otherProfile: profile,
							algorithm: 'bidirectional',
							otherAlgorithm: 'exhaustive',
							stabilityLimit: bidirectional.stabilityLimit,
							otherStabilityLimit: exhaustive.stabilityLimit,
							stats: helpers.compareNumericArrays(bidirectional.finalOutput.finalConeGeometry, exhaustive.finalOutput.finalConeGeometry),
						});
					}
				};
				compareAlgorithm('webgl2');
				compareAlgorithm('webgpu');

				const webgl2Raw = recordsByProfile.webgl2.find((record) => record.algorithm === 'bidirectional' && record.stabilityLimit === 32);
				const webgpuRaw = recordsByProfile.webgpu.find((record) => record.algorithm === 'bidirectional' && record.stabilityLimit === 32);
				if (webgl2Raw && webgpuRaw) {
					const sharedRawLength = Math.min(webgl2Raw.rawCones.rawConeRimEcef.length, webgpuRaw.rawCones.rawConeRimEcef.length);
					comparisons.push({
						kind: 'profile',
						stage: 'raw-cones',
						year,
						coneLengthMeters,
						profile: 'webgl2',
						otherProfile: 'webgpu',
						algorithm: 'bidirectional',
						otherAlgorithm: 'bidirectional',
						stabilityLimit: webgl2Raw.stabilityLimit,
						otherStabilityLimit: webgpuRaw.stabilityLimit,
						stats: helpers.compareNumericArrays(
							webgl2Raw.rawCones.rawConeRimEcef.subarray(0, sharedRawLength),
							webgpuRaw.rawCones.rawConeRimEcef.subarray(0, sharedRawLength),
						),
					});
				}

				for (const algorithm of ['bidirectional', 'exhaustive'] as const) {
					const profileLeft = recordsByProfile.webgl2.filter((record) => record.algorithm === algorithm);
					const profileRight = recordsByProfile.webgpu.filter((record) => record.algorithm === algorithm);
					for (const leftRecord of profileLeft) {
						const rightRecord = profileRight.find((record) => record.stabilityLimit === leftRecord.stabilityLimit);
						if (!rightRecord) continue;
						comparisons.push({
							kind: 'profile',
							stage: 'intersections',
							year,
							coneLengthMeters,
							profile: 'webgl2',
							otherProfile: 'webgpu',
							algorithm,
							otherAlgorithm: algorithm,
							stabilityLimit: leftRecord.stabilityLimit,
							otherStabilityLimit: rightRecord.stabilityLimit,
							stats: compareSharedPrefix(leftRecord.intersections.tCones, rightRecord.intersections.tCones),
						});
						comparisons.push({
							kind: 'profile',
							stage: 'final-cones',
							year,
							coneLengthMeters,
							profile: 'webgl2',
							otherProfile: 'webgpu',
							algorithm,
							otherAlgorithm: algorithm,
							stabilityLimit: leftRecord.stabilityLimit,
							otherStabilityLimit: rightRecord.stabilityLimit,
							stats: compareSharedPrefix(leftRecord.finalOutput.finalConeGeometry, rightRecord.finalOutput.finalConeGeometry),
						});
					}
				}
			}
		}

		const report: BenchmarkReport = {
			cityCount,
			edgeCount,
			yearCount: preparedDataset.yearValues.length,
			years: selectedYears,
			azimuthSampleCount,
			sectorCount,
			neighborLimit,
			coneLengths: [...coneLengths],
			attenuationRadians,
			restrictionMode,
			generatedAtIso,
			runs,
			durationMeasurements: helpers.flattenDurations(runs),
			comparisons,
			durationSummary: helpers.groupDurations(runs),
			comparisonSummary: helpers.groupComparisons(comparisons),
		};
		return report;
	}, {
		baseUrl,
		syntheticFiles,
		generatedAtIso,
		benchmarkYears: [...BENCHMARK_YEAR_VALUES],
		coneLengths: [...BENCHMARK_CONE_LENGTHS],
		azimuthSampleCount: BENCHMARK_AZIMUTH_SAMPLE_COUNT,
		sectorCount: BENCHMARK_SECTOR_COUNT,
		neighborLimit: BENCHMARK_NEIGHBOR_LIMIT,
		attenuationRadians: BENCHMARK_ATTENUATION_RADIANS,
		restrictionMode: BENCHMARK_RESTRICTION_MODE,
	});

	mkdirSync(REPORT_ROOT, { recursive: true });
	const markdown = renderMarkdownReport(report);
	const { durationSummary, comparisonSummary, ...jsonReport } = report;
	writeFileSync(JSON_REPORT_PATH, `${JSON.stringify(jsonReport, null, 2)}\n`, 'utf8');
	writeFileSync(MD_REPORT_PATH, `${markdown}\n`, 'utf8');
	writeFileSync(HTML_REPORT_PATH, `${renderHtmlReport(report, markdown)}\n`, 'utf8');

	expect(report.runs.length).toBeGreaterThan(0);
	expect(report.cityCount).toBe(CITYS_PER_COUNTRY * 4);
});
