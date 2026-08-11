import { expect, test } from '@playwright/test';
import { readSyntheticDatasetFiles, ensureSynthetic5000Dataset } from './helpers/phase2-synthetic-cone.node';

const SYNTHETIC_DATASET_DIR = 'benchmark/synthetic-dataset';

test.describe.configure({ mode: 'serial' });

test('WebGPU pass-A link diagnostic (dense dataset)', async ({ page }) => {
	test.setTimeout(900_000);
	test.skip(process.env.RUN_PHASE2_ALPHA_DEBUG !== '1', 'Set RUN_PHASE2_ALPHA_DEBUG=1 to run.');

	await ensureSynthetic5000Dataset(SYNTHETIC_DATASET_DIR, 50, 20, 50, 0.4, 42);
	const syntheticFiles = readSyntheticDatasetFiles(SYNTHETIC_DATASET_DIR);

	await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 60_000 });
	const baseUrl = page.url();

	const diag = await page.evaluate(async (args) => {
		const im = (path: string) => import(new URL(path, args.baseUrl).href);
		const { mergeScientificDatasetFiles, computeScientificTimeline, ingestDataset, prepareDataset } = await im('/src/lib/domain/data/index.ts');
		const { buildAnnualEdgeSamples, computeDynamicTownPrecompute } = await im('/src/lib/domain/precompute/index.ts');
		const { buildAnnualSortedConeLinks, selectConeAlphaRadians } = await im('/src/lib/domain/precompute/dynamic-town-lookups.ts');
		const { createRawWebGpuConeEngine } = await im('/src/lib/compute/backends/raw-cone-factory.ts');
		const { buildNeighborsByCity, computeFusedConesReference, buildAnnualLinks } = await im('/src/lib/compute/reference/fused-cones-reference.ts');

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
		const neighborLimit = 100;
		const year = 2000;
		const coneLengthMeters = 2_000_000;
		const attenuationRadians = Math.PI / 12;
		const edgeCount = preparedDataset.edges.length;

		const rawHandle = await createRawWebGpuConeEngine();
		const engine = rawHandle.engine;
		const staticTown = await engine.computeStaticTown(preparedDataset, 36, neighborLimit);
		await engine.setStaticTownPrecompute(staticTown);

		const annualSamples = buildAnnualEdgeSamples({ preparedDataset, mergedDataset: merged, staticTown, timeline, year });
		const dynamicTown = computeDynamicTownPrecompute(preparedDataset, staticTown, timeline).get(year);
		if (!dynamicTown) throw new Error('Missing dynamic town');
		if (!annualSamples) throw new Error('No annual samples');

		const gpuLinks = buildAnnualSortedConeLinks(annualSamples.cones, dynamicTown.roadAlpha);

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
		const yearlySpeeds = timeline.yearlyData.get(year);
		if (!yearlySpeeds) throw new Error('Missing yearly speeds');
		const cpuLinks = buildAnnualLinks({
			cityMatrices: staticTown.cityNed2EcefMatrices,
			annualEdges,
			terrestrialModeCodes,
			year,
			yearlySpeeds: { maxSpeed: yearlySpeeds.maxSpeed, modeSpeeds: yearlySpeeds.modeSpeeds, roadAlpha: yearlySpeeds.roadAlpha },
		}, cityCount);

		const linkCompare = {
			gpuLinkCount: gpuLinks.terrestrialLinks.length / 2,
			cpuLinkCount: cpuLinks.terrestrialLinks.length / 2,
			gpuFirst8: Array.from(gpuLinks.terrestrialLinks.slice(0, 8)),
			cpuFirst8: Array.from(cpuLinks.terrestrialLinks.slice(0, 8)),
		};

		let firstLinkDiff: any = null;
		let azimuthDiffs = 0;
		let alphaDiffs = 0;
		let alphaSignificantDiffs = 0;
		const sharedLinks = Math.min(gpuLinks.terrestrialLinks.length, cpuLinks.terrestrialLinks.length);
		for (let i = 0; i < sharedLinks; i += 2) {
			const gAz = gpuLinks.terrestrialLinks[i];
			const cAz = cpuLinks.terrestrialLinks[i];
			const gAl = gpuLinks.terrestrialLinks[i + 1];
			const cAl = cpuLinks.terrestrialLinks[i + 1];
			if (gAz !== cAz) azimuthDiffs++;
			if (gAl !== cAl) alphaDiffs++;
			if (Math.abs(gAl - cAl) > 1e-6) alphaSignificantDiffs++;
			if (!firstLinkDiff && (gAz !== cAz || gAl !== cAl)) {
				firstLinkDiff = { linkIndex: i / 2, gpuAzimuth: gAz, cpuAzimuth: cAz, gpuAlpha: gAl, cpuAlpha: cAl };
			}
		}

		const oobProbe: any = { error: null };
		try {
			const device = rawHandle.device;
			const probeBuffer = device.createBuffer({ label: 'probe-oob', size: 32, usage: 128 | 4 });
			const probeData = new Float32Array(16).fill(7);
			device.pushErrorScope('validation');
			let threw = false;
			try {
				device.queue.writeBuffer(probeBuffer, 0, probeData);
			} catch (err) {
				threw = true;
				oobProbe.throw = String(err);
			}
			await device.queue.onSubmittedWorkDone();
			oobProbe.threw = threw;
			oobProbe.validationError = (await device.popErrorScope())?.message ?? null;
			probeBuffer.destroy();
		} catch (err) {
			oobProbe.error = String(err);
		}

		const neighborsByCity = buildNeighborsByCity(staticTown.overlapCandidates, staticTown.overlapCandidateCounts, neighborLimit);
		const cpuFused = computeFusedConesReference({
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

		await engine.prepareFusedCones(cityCount, azimuthSampleCount, neighborLimit, { includeDebugMetadata: true, stabilityLimit: 360, algorithmMode: 1 });
		const gpuFusedResult = await engine.dispatchFusedCones(staticTown, dynamicTown, coneLengthMeters, annualSamples?.cones, attenuationRadians, { mode: 'readback' });
		if (gpuFusedResult.kind !== 'readback') throw new Error('readback missing');
		const gpuFused = gpuFusedResult.fusedCones;

		let bufferDiag: any = { error: null };
		try {
			const res = (engine as any).rawConesResources;
			const cityLinks = res.cityLinks;
			bufferDiag.capacity = cityLinks.byteLength;
			const raw32 = await cityLinks.read(0, Math.min(32, cityLinks.byteLength));
			bufferDiag.first8 = Array.from(new Float32Array(raw32 as any).slice(0, 8));
		} catch (err) {
			bufferDiag.error = String(err);
		}

		let mismatch = 0;
		let maxAbs = 0;
		let firstMismatch: any = null;
		const shared = Math.min(cpuFused.length, gpuFused.length);
		for (let i = 0; i < shared; i++) {
			const delta = Math.abs(cpuFused[i] - gpuFused[i]);
			if (delta > maxAbs) maxAbs = delta;
			if (delta > 1) {
				mismatch++;
				if (!firstMismatch) {
					const ray = Math.floor(i / 4);
					const city = Math.floor(ray / azimuthSampleCount);
					const sample = ray % azimuthSampleCount;
					const alphaGpu = selectConeAlphaRadians({
						sortedLinks: gpuLinks.terrestrialLinks, cityLinkRanges: gpuLinks.cityLinkRanges,
						cityIndex: city, sampleIndex: sample, azimuthSampleCount,
						roadAlpha: dynamicTown.roadAlpha, attenuationRadians,
					});
					const alphaCpu = selectConeAlphaRadians({
						sortedLinks: cpuLinks.terrestrialLinks, cityLinkRanges: cpuLinks.cityLinkRanges,
						cityIndex: city, sampleIndex: sample, azimuthSampleCount,
						roadAlpha: dynamicTown.roadAlpha, attenuationRadians,
					});
					firstMismatch = {
						index: i, channel: i % 4, city, sample, cpu: cpuFused[i], gpu: gpuFused[i], delta,
						alphaGpu, alphaCpu, alphaDelta: Math.abs(alphaGpu - alphaCpu),
						gpuRanges: [gpuLinks.cityLinkRanges[city * 2], gpuLinks.cityLinkRanges[city * 2 + 1]],
						cpuRanges: [cpuLinks.cityLinkRanges[city * 2], cpuLinks.cityLinkRanges[city * 2 + 1]],
					};
				}
			}
		}

		rawHandle.dispose();
		return {
			edgeCount,
			cityCount,
			annualLinkCount: annualSamples.cones.edgeAzimuthRadians.length,
			linkCompare,
			linkDiff: { sharedLinks: sharedLinks / 2, azimuthDiffs, alphaDiffs, alphaSignificantDiffs, firstLinkDiff },
			bufferDiag,
			oobProbe,
			fused: { shared, mismatch, maxAbs, firstMismatch },
		};
	}, { baseUrl, syntheticFiles });

	console.log('===== WEBGPU PASS-A LINK DIAGNOSTIC =====');
	console.log(JSON.stringify(diag, null, 2));

	expect(diag.edgeCount).toBeGreaterThan(0);
	expect(diag.linkCompare.gpuLinkCount).toBe(diag.linkCompare.cpuLinkCount);
	expect(diag.linkDiff.azimuthDiffs).toBe(0);
});
