import { expect, test } from '@playwright/test';
import { readSyntheticDatasetFiles, ensureSynthetic5000Dataset } from './helpers/phase2-synthetic-cone.node';

const SYNTHETIC_DATASET_DIR = 'benchmark/synthetic-dataset';

test.describe.configure({ mode: 'serial' });

test('WebGPU fused-cones diagnostic (20 cities)', async ({ page }) => {
	test.setTimeout(900_000);
	test.skip(process.env.RUN_PHASE2_SYNTHETIC_DEBUG !== '1', 'Set RUN_PHASE2_SYNTHETIC_DEBUG=1 to run.');

	await ensureSynthetic5000Dataset(SYNTHETIC_DATASET_DIR, 50, 2, 5, 0.1, 42);
	const syntheticFiles = readSyntheticDatasetFiles(SYNTHETIC_DATASET_DIR);

	await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60_000 });
	const baseUrl = page.url();

	const diag = await page.evaluate(async (args) => {
		const im = (path: string) => import(new URL(path, args.baseUrl).href);
		const { mergeScientificDatasetFiles, computeScientificTimeline, ingestDataset, prepareDataset } = await im('/src/lib/domain/data/index.ts');
		const { buildAnnualEdgeSamples, computeDynamicTownPrecompute } = await im('/src/lib/domain/precompute/index.ts');
		const { createRawWebGpuConeEngine } = await im('/src/lib/compute/backends/raw-cone-factory.ts');
		const { createBabylonEngine } = await im('/src/lib/compute/backends/engine-factory.ts');
		const { buildNeighborsByCity, computeFusedConesReference } = await im('/src/lib/compute/reference/fused-cones-reference.ts');

		const merged = mergeScientificDatasetFiles('synthetic-5000', args.syntheticFiles);
		const timeline = computeScientificTimeline(merged);
		const selectedCities = merged.cities.slice(0, 20);
		const selectedCityCodes = new Set(selectedCities.map((c: any) => String(c.cityCode)));
		const selectedTransportNetwork = merged.transportNetwork.filter((e: any) => selectedCityCodes.has(String(e.cityCodeOri)) && selectedCityCodes.has(String(e.cityCodeDes)));
		const yearlyRoadAlphaDegrees = Object.fromEntries(timeline.years.map((year: number) => [year, ((timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180) / Math.PI]));
		const preparedDataset = prepareDataset(ingestDataset({
			datasetKey: 'synthetic-5000',
			cities: selectedCities.map((c: any) => ({
				code: String(c.cityCode),
				name: c.cityName,
				latitudeDegrees: c.latitude,
				longitudeDegrees: c.longitude,
				yearlyRoadAlphaDegrees,
			})),
			edges: selectedTransportNetwork.map((e: any) => ({
				originCode: String(e.cityCodeOri),
				destinationCode: String(e.cityCodeDes),
			})),
		}));

		const cityCount = preparedDataset.cities.length;
		const azimuthSampleCount = 360;
		const neighborLimit = 50;
		const year = 2000;
		const coneLengthMeters = 2_000_000;
		const attenuationRadians = 0.2617993878;
		const rayCount = cityCount * azimuthSampleCount;

		// Engine setup (raw WebGPU, no Babylon)
		const rawHandle = await createRawWebGpuConeEngine();
		const engine = rawHandle.engine;
		const staticTown = await engine.computeStaticTown(preparedDataset, 8, neighborLimit);
		await engine.setStaticTownPrecompute(staticTown);

		await engine.prepareFusedCones(cityCount, azimuthSampleCount, neighborLimit, { includeDebugMetadata: true, stabilityLimit: 360, algorithmMode: 1 });

		const annualSamples = buildAnnualEdgeSamples({ preparedDataset, mergedDataset: merged, staticTown, timeline, year });
		const dynamicTown = computeDynamicTownPrecompute(preparedDataset, staticTown, timeline).get(year);
		if (!dynamicTown) throw new Error('Missing dynamic town');

		const dynamicDiag = {
			roadAlpha: dynamicTown.roadAlpha,
			cityLinkRangesLength: dynamicTown.cityLinkRanges.length,
			cityLinkRangesFirst8: Array.from(dynamicTown.cityLinkRanges.slice(0, 8)),
			terrestrialLinksLength: dynamicTown.terrestrialLinks.length,
			terrestrialLinksFirst8: Array.from(dynamicTown.terrestrialLinks.slice(0, 8)),
		};

		// CPU oracle
		const terrestrialModeCodes = new Set((merged as any).transportModes.filter((m: any) => m.terrestrial).map((m: any) => m.code));
		const annualEdges = (merged as any).transportNetwork
			.map((edge: any) => ({
				originCityIndex: preparedDataset.cityIndexByCode.get(String(edge.cityCodeOri)) ?? -1,
				destinationCityIndex: preparedDataset.cityIndexByCode.get(String(edge.cityCodeDes)) ?? -1,
				transportModeCode: edge.transportModeCode,
				eYearBegin: edge.eYearBegin,
				eYearEnd: edge.eYearEnd,
			}))
			.filter((edge: any) => edge.originCityIndex >= 0 && edge.destinationCityIndex >= 0);
		const neighborsByCity = buildNeighborsByCity(staticTown.overlapCandidates, staticTown.overlapCandidateCounts, neighborLimit);
		const yearlySpeeds = timeline.yearlyData.get(year);
		if (!yearlySpeeds) throw new Error('Missing yearly speeds');
		const cpuResult = computeFusedConesReference({
			cityMatrices: staticTown.cityNed2EcefMatrices,
			neighborsByCity,
			annualEdges,
			terrestrialModeCodes,
			year,
			yearlySpeeds: { maxSpeed: yearlySpeeds.maxSpeed, modeSpeeds: yearlySpeeds.modeSpeeds, roadAlpha: yearlySpeeds.roadAlpha },
			coneLengthMeters,
			attenuationRadians,
			azimuthSampleCount,
		});
		const cpuStats = {
			length: cpuResult.length,
			nonZero: Array.from(cpuResult).filter((v) => v !== 0).length,
			first4: Array.from(cpuResult.slice(0, 4)),
		};

		// ---- Raw vs Babylon vs CPU at neighborLimit=100 (parity benchmark config) ----
		// Guard against regression of the links-never-uploaded bug in dispatchFusedCones.
		const nl100Diag: any = {};
		try {
			const { WebGpuConeGpuEngine } = await im('/src/lib/compute/backends/webgpu-cone.ts');
			const bCanvas = document.createElement('canvas');
			bCanvas.width = 64;
			bCanvas.height = 64;
			document.body.appendChild(bCanvas);
			const bHandle = await createBabylonEngine('webgpu', bCanvas);
			const bEngine = new WebGpuConeGpuEngine(bHandle.engine as any);
			const nl100 = 100;
			const rawStatic100 = await engine.computeStaticTown(preparedDataset, 36, nl100);
			const bStatic100 = await bEngine.computeStaticTown(preparedDataset, 36, nl100);
			await bEngine.setStaticTownPrecompute(bStatic100);
			const matricesMatch = rawStatic100.cityNed2EcefMatrices.length === bStatic100.cityNed2EcefMatrices.length
				&& Array.from(rawStatic100.cityNed2EcefMatrices).every((v: number, i: number) => Math.abs(v - bStatic100.cityNed2EcefMatrices[i]) < 1e-6);
			const countsMatch = JSON.stringify(Array.from(rawStatic100.overlapCandidateCounts)) === JSON.stringify(Array.from(bStatic100.overlapCandidateCounts));
			nl100Diag.matricesMatch = matricesMatch;
			nl100Diag.countsMatch = countsMatch;
			nl100Diag.rawOverlapCounts = Array.from(rawStatic100.overlapCandidateCounts.slice(0, 8));
			nl100Diag.bOverlapCounts = Array.from(bStatic100.overlapCandidateCounts.slice(0, 8));

			await engine.prepareFusedCones(cityCount, azimuthSampleCount, nl100, { includeDebugMetadata: true, stabilityLimit: 32, algorithmMode: 0 });
			await bEngine.prepareFusedCones(cityCount, azimuthSampleCount, nl100, { includeDebugMetadata: true, stabilityLimit: 32, algorithmMode: 0 });

			const nl100AnnualSamples = buildAnnualEdgeSamples({ preparedDataset, mergedDataset: merged, staticTown: rawStatic100, timeline, year });
			const nl100Dynamic = computeDynamicTownPrecompute(preparedDataset, rawStatic100, timeline).get(year);
			if (!nl100Dynamic) throw new Error('Missing dynamic town (nl100)');
			const bDynamic = computeDynamicTownPrecompute(preparedDataset, bStatic100, timeline).get(year);
			if (!bDynamic) throw new Error('Missing dynamic town (b100)');

			const rawFused = await engine.dispatchFusedCones(rawStatic100, nl100Dynamic, coneLengthMeters, nl100AnnualSamples?.cones, attenuationRadians, { mode: 'readback' });
			const bFused = await bEngine.dispatchFusedCones(bStatic100, bDynamic!, coneLengthMeters, nl100AnnualSamples?.cones, attenuationRadians, { mode: 'readback' });
			const rawData = rawFused.kind === 'readback' ? rawFused.fusedCones : null;
			const bData = bFused.kind === 'readback' ? bFused.fusedCones : null;
			if (!rawData || !bData) throw new Error('readback missing');

			const nl100Neighbors = buildNeighborsByCity(rawStatic100.overlapCandidates, rawStatic100.overlapCandidateCounts, nl100);
			const nl100Cpu = computeFusedConesReference({
				cityMatrices: rawStatic100.cityNed2EcefMatrices,
				neighborsByCity: nl100Neighbors,
				annualEdges,
				terrestrialModeCodes,
				year,
				yearlySpeeds: { maxSpeed: yearlySpeeds.maxSpeed, modeSpeeds: yearlySpeeds.modeSpeeds, roadAlpha: yearlySpeeds.roadAlpha },
				coneLengthMeters,
				attenuationRadians,
				azimuthSampleCount,
			});

			const comparePair = (left: Float32Array, right: Float32Array) => {
				const shared = Math.min(left.length, right.length);
				let mismatch = 0;
				let maxAbs = 0;
				let first: any = null;
				for (let i = 0; i < shared; i++) {
					const delta = Math.abs(left[i] - right[i]);
					if (delta > maxAbs) maxAbs = delta;
					if (delta > 1) {
						mismatch++;
						if (!first) {
							first = { index: i, channel: i % 4, city: Math.floor(Math.floor(i / 4) / azimuthSampleCount), sample: Math.floor(i / 4) % azimuthSampleCount, left: left[i], right: right[i], delta };
						}
					}
				}
				return { shared, mismatch, maxAbs, first };
			};
			nl100Diag.rawVsBabylon = comparePair(rawData, bData);
			nl100Diag.cpuVsRaw = comparePair(nl100Cpu, rawData);
			nl100Diag.cpuVsBabylon = comparePair(nl100Cpu, bData);
			nl100Diag.rawFirst4 = Array.from(rawData.slice(0, 4));
			nl100Diag.bFirst4 = Array.from(bData.slice(0, 4));
			nl100Diag.cpuFirst4 = Array.from(nl100Cpu.slice(0, 4));
			bEngine.disposeResources();
			bHandle.dispose();
			bCanvas.remove();
		} catch (err) {
			nl100Diag.error = String(err);
		}

		// GPU dispatch (readback mode)
		let gpuResult: any = null;
		let gpuError: string | null = null;
		try {
			await engine.prepareFusedCones(cityCount, azimuthSampleCount, neighborLimit, { includeDebugMetadata: true, stabilityLimit: 360, algorithmMode: 1 });
			gpuResult = await engine.dispatchFusedCones(staticTown, dynamicTown, coneLengthMeters, annualSamples?.cones, attenuationRadians, { mode: 'readback' });
		} catch (err) {
			gpuError = String(err);
		}

		if (gpuResult?.kind !== 'readback') {
			rawHandle.dispose();
			return { ok: false, gpuError, cityCount, rayCount, cpuStats };
		}

		const gpuData = gpuResult.fusedCones;
		const gpuStats = {
			length: gpuData.length,
			nonZero: Array.from(gpuData).filter((v) => v !== 0).length,
			first4: Array.from(gpuData.slice(0, 4)),
			last4: Array.from(gpuData.slice(gpuData.length - 4)),
		};

		// Per-channel stats + first mismatch detail
		let totalMatch = 0;
		let maxAbs = 0;
		let sumAbs = 0;
		const channelMismatch = [0, 0, 0, 0];
		const channelMax = [0, 0, 0, 0];
		let firstMismatch: any = null;
		for (let i = 0; i < Math.min(cpuResult.length, gpuData.length); i++) {
			const delta = Math.abs(cpuResult[i] - gpuData[i]);
			const channel = i % 4;
			sumAbs += delta;
			if (delta > maxAbs) maxAbs = delta;
			if (delta > channelMax[channel]) channelMax[channel] = delta;
			if (delta > 1) {
				channelMismatch[channel]++;
				if (!firstMismatch) {
					const ray = Math.floor(i / 4);
					firstMismatch = {
						index: i,
						channel,
						city: Math.floor(ray / azimuthSampleCount),
						sample: ray % azimuthSampleCount,
						cpu: cpuResult[i],
						gpu: gpuData[i],
						delta,
					};
				}
			} else {
				totalMatch++;
			}
		}

		const compareLength = Math.min(cpuResult.length, gpuData.length);
		rawHandle.dispose();
		return {
			ok: true,
			cityCount,
			rayCount,
			nl100Diag,
			dynamicDiag,
			cpuStats,
			gpuStats,
			stats: {
				compareLength,
				matchCount: totalMatch,
				mismatchCount: compareLength - totalMatch,
				maxAbs,
				meanAbs: compareLength > 0 ? sumAbs / compareLength : 0,
				channelMismatch,
				channelMax,
				firstMismatch,
			},
		};
	}, { baseUrl, syntheticFiles });

	console.log('===== WEBGPU DIAGNOSTIC =====');
	console.log(JSON.stringify(diag, null, 2));

	expect(diag.ok).toBe(true);
	expect(diag.cpuStats.nonZero).toBeGreaterThan(0);
	expect(diag.gpuStats.nonZero).toBeGreaterThan(0);
	expect(diag.stats.mismatchCount).toBeLessThan(diag.stats.compareLength * 0.05);
});
