import { mergeScientificDatasetFiles, computeScientificTimeline, ingestDataset, prepareDataset } from '$lib/domain/data';
import { buildEdgeAlphaAtlas, buildModeAlphaTable, computeEdgeAlphaPhase } from '$lib/domain/precompute';
import {
	prepareEdgeAlphaPhaseWebGpu,
	runEdgeAlphaPhaseWebGpu,
	disposeEdgeAlphaPhaseWebGpu,
	type EdgeAlphaPhaseInputs,
} from '$lib/compute/backends/edge-alpha-phase-runtime';
import type { ModeAlphaTable, EdgeAlphaPhaseOutput } from '$lib/domain/precompute';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';

export interface GpuAlphaChainParityReport {
	readonly status: 'success' | 'compute-unavailable' | 'error';
	readonly skipReason?: string;
	readonly cityCount: number;
	readonly edgeCount: number;
	readonly yearCount: number;
	readonly timings: {
		readonly cpuAtlasMs: number;
		readonly cpuModeTableMs: number;
		readonly cpuPhaseMs: number;
		readonly cpuTotalMs: number;
		readonly gpuPhaseMs: number;
		readonly gpuTotalMs: number;
		readonly gpuNativeMs: number;
	};
	readonly parity: {
		readonly phaseLengthCpu: number;
		readonly phaseLengthGpu: number;
		readonly azimuthMismatches: number;
		readonly alphaMismatches: number;
		readonly destMismatches: number;
		readonly maxAzimuthDiff: number;
		readonly maxAlphaDiff: number;
	} | null;
	readonly error?: string;
}

export async function runGpuAlphaChainParity(
	syntheticFiles: readonly { name: string; text: string }[],
): Promise<GpuAlphaChainParityReport> {
	try {
		const merged = mergeScientificDatasetFiles('gpu-alpha-parity', syntheticFiles);
		const timeline = computeScientificTimeline(merged);
		const subsetCityLimit = Math.min(200, merged.cities.length);
		const selectedCities = merged.cities.slice(0, subsetCityLimit);
		const selectedCityCodes = new Set(selectedCities.map((city) => String(city.cityCode)));
		const selectedTransportNetwork = merged.transportNetwork.filter(
			(edge) => selectedCityCodes.has(String(edge.cityCodeOri)) && selectedCityCodes.has(String(edge.cityCodeDes)),
		);
		const yearlyRoadAlphaDegrees = Object.fromEntries(
			timeline.years.map((year) => [year, ((timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180) / Math.PI]),
		);
		const sourceDataset = {
			datasetKey: 'gpu-alpha-parity',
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
		const conePrepared: ConePreparedDataset = { ...preparedDataset, scientificTimeline: timeline, scientificDataset: merged };
		const cityCount = preparedDataset.cities.length;
		const edgeCount = preparedDataset.edges.length;
		const yearCount = timeline.years.length;

		const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
		if (!adapter) {
			return { status: 'compute-unavailable', skipReason: 'No WebGPU adapter', cityCount, edgeCount, yearCount, timings: { cpuAtlasMs: 0, cpuModeTableMs: 0, cpuPhaseMs: 0, cpuTotalMs: 0, gpuPhaseMs: 0, gpuTotalMs: 0, gpuNativeMs: 0 }, parity: null };
		}
		const device = await adapter.requestDevice();

		const t0 = performance.now();
		const atlas = buildEdgeAlphaAtlas(merged, conePrepared, timeline);
		const t1 = performance.now();
		const modeTable: ModeAlphaTable = buildModeAlphaTable(timeline, atlas.modes);
		const t2 = performance.now();
		const cpuPhase = computeEdgeAlphaPhase(atlas, modeTable, timeline);
		const t3 = performance.now();

		const t4 = performance.now();
		const phaseInputs: EdgeAlphaPhaseInputs = { atlas, modeAlphaTable: modeTable, timeline };
		const phasePrepared = await prepareEdgeAlphaPhaseWebGpu(device);
		let gpuPhase: EdgeAlphaPhaseOutput;
		let gpuNativeMs = 0;
		try {
			// First, measure native time (skipReadback = true)
			const tNativeStart = performance.now();
			const resultNative = await runEdgeAlphaPhaseWebGpu(device, phasePrepared, phaseInputs, { skipReadback: true });
			const tNativeEnd = performance.now();
			gpuNativeMs = Math.round(tNativeEnd - tNativeStart);

			// Then, measure full time with readback
			const result = await runEdgeAlphaPhaseWebGpu(device, phasePrepared, phaseInputs);
			if (!result.phase) throw new Error('gpu-alpha-chain-parity: expected phase data');
			gpuPhase = result.phase;
		} finally {
			disposeEdgeAlphaPhaseWebGpu(phasePrepared);
		}
		const t5 = performance.now();
		device.destroy();

		const cpuLen = cpuPhase.edgeAzimuthRadians.length;
		const gpuLen = gpuPhase.edgeAzimuthRadians.length;
		const len = Math.max(cpuLen, gpuLen);
		let azimuthMismatches = 0;
		let alphaMismatches = 0;
		let destMismatches = 0;
		let maxAzimuthDiff = 0;
		let maxAlphaDiff = 0;
		for (let i = 0; i < len; i++) {
			const aDiff = Math.abs((gpuPhase.edgeAzimuthRadians[i] ?? 0) - (cpuPhase.edgeAzimuthRadians[i] ?? 0));
			if (aDiff > 1e-4) azimuthMismatches++;
			maxAzimuthDiff = Math.max(maxAzimuthDiff, aDiff);
			const alphaDiff = Math.abs((gpuPhase.edgeAlphaRadians[i] ?? 0) - (cpuPhase.edgeAlphaRadians[i] ?? 0));
			if (alphaDiff > 1e-4) alphaMismatches++;
			maxAlphaDiff = Math.max(maxAlphaDiff, alphaDiff);
			if ((gpuPhase.edgeDestinationCityIndexes[i] ?? 0) !== (cpuPhase.edgeDestinationCityIndexes[i] ?? 0)) destMismatches++;
		}

		return {
			status: 'success',
			cityCount, edgeCount, yearCount,
			timings: {
				cpuAtlasMs: Math.round(t1 - t0),
				cpuModeTableMs: Math.round(t2 - t1),
				cpuPhaseMs: Math.round(t3 - t2),
				cpuTotalMs: Math.round(t3 - t0),
				gpuPhaseMs: Math.round(t5 - t4),
				gpuTotalMs: Math.round(t5 - t4),
				gpuNativeMs,
			},
			parity: {
				phaseLengthCpu: cpuLen,
				phaseLengthGpu: gpuLen,
				azimuthMismatches,
				alphaMismatches,
				destMismatches,
				maxAzimuthDiff,
				maxAlphaDiff,
			},
		};
	} catch (error) {
		return {
			status: 'error',
			error: error instanceof Error ? error.message : String(error),
			cityCount: 0, edgeCount: 0, yearCount: 0,
			timings: { cpuAtlasMs: 0, cpuModeTableMs: 0, cpuPhaseMs: 0, cpuTotalMs: 0, gpuPhaseMs: 0, gpuTotalMs: 0, gpuNativeMs: 0 },
			parity: null,
		};
	}
}
