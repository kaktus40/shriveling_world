import { mergeScientificDatasetFiles, computeScientificTimeline, ingestDataset, prepareDataset } from '$lib/domain/data';
import { buildEdgeAlphaAtlas, buildModeAlphaTable, computeEdgeAlphaPhase } from '$lib/domain/precompute';
import {
	prepareEdgeAlphaPhaseWebGpu,
	runEdgeAlphaPhaseWebGpu,
	disposeEdgeAlphaPhaseWebGpu,
	type EdgeAlphaPhaseInputs,
} from '$lib/compute/backends/edge-alpha-phase-runtime';
import {
	prepareAtlasExtractionWebGpu,
	disposeAtlasExtractionWebGpu,
} from '$lib/compute/backends/atlas-extraction-runtime';
import {
	preparePairwiseTableWebGpu,
} from '$lib/compute/backends/pairwise-table-runtime';
import type { EdgeAlphaAtlas, ModeAlphaTable, EdgeAlphaPhaseOutput } from '$lib/domain/precompute';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';

const AZIMUTH_CELL_COUNT = 36_000;
const GPU_BUFFER_USAGE = {
	MAP_READ: 1,
	COPY_SRC: 4,
	COPY_DST: 8,
	STORAGE: 128,
} as const;
const GPU_MAP_MODE_READ = 0x01;

function createBuffer(
	device: GPUDevice,
	label: string,
	data: ArrayBuffer | ArrayBufferView,
	usage: number,
): GPUBuffer {
	const source = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
	const size = Math.max(4, Math.ceil(source.byteLength / 4) * 4);
	const buffer = device.createBuffer({ label, size, usage, mappedAtCreation: true });
	new Uint8Array(buffer.getMappedRange()).set(source);
	buffer.unmap();
	return buffer;
}

function createEmptyBuffer(device: GPUDevice, label: string, byteLength: number): GPUBuffer {
	return device.createBuffer({ label, size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST });
}

async function readBuffer(device: GPUDevice, source: GPUBuffer, byteLength: number): Promise<ArrayBuffer> {
	const readback = device.createBuffer({ label: 'readback', size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.destroy();
	return result;
}

function buildCityLonLat(preparedDataset: { cities: readonly { cityIndex: number; longitudeRadians: number; latitudeRadians: number }[] }): Float32Array {
	const cityCount = preparedDataset.cities.length;
	const cityLonLat = new Float32Array(cityCount * 2);
	for (const city of preparedDataset.cities) {
		cityLonLat[city.cityIndex * 2] = city.longitudeRadians;
		cityLonLat[city.cityIndex * 2 + 1] = city.latitudeRadians;
	}
	return cityLonLat;
}

function updateAtlasAzimuthFromGpu(atlas: EdgeAlphaAtlas, gpuAzimuthBits: Uint32Array): EdgeAlphaAtlas {
	const records = new Uint32Array(atlas.records);
	for (let edgeIndex = 0; edgeIndex < atlas.totalEdges; edgeIndex += 1) {
		records[edgeIndex * 3 + 1] = gpuAzimuthBits[edgeIndex] ?? 0;
	}
	return { ...atlas, records };
}

interface PairwiseAndAtlasResult {
	readonly azimuthBits: Uint32Array;
	readonly distanceRadians: Float32Array;
	readonly pairTableBuffer: GPUBuffer;
}

async function runPairwiseAndExtractAtlasWebGpu(
	device: GPUDevice,
	preparedDataset: ConePreparedDataset,
	atlas: EdgeAlphaAtlas,
): Promise<PairwiseAndAtlasResult> {
	const cityCount = preparedDataset.cities.length;
	const pairCount = cityCount * cityCount;
	const totalEdges = atlas.totalEdges;
	const edgePairIndexes = atlas.edgePairIndexes;

	const cityLonLatBuffer = createBuffer(device, 'pairwise-city-lon-lat', buildCityLonLat(preparedDataset), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const uniformBuffer = createBuffer(device, 'pairwise-uniforms', new Uint32Array([cityCount, AZIMUTH_CELL_COUNT, 0, 0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const pairTableBuffer = createEmptyBuffer(device, 'pairwise-pairs', pairCount * 8);

	const pairwisePrepared = await preparePairwiseTableWebGpu(device);
	const pairwiseBindGroup = device.createBindGroup({
		label: 'pairwise-and-atlas',
		layout: pairwisePrepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: cityLonLatBuffer } },
			{ binding: 1, resource: { buffer: uniformBuffer } },
			{ binding: 2, resource: { buffer: pairTableBuffer } },
		],
	});

	const pairwiseWorkgroups = Math.ceil(pairCount / 64);
	const dispatchX = Math.min(pairwiseWorkgroups, 65535);
	const dispatchY = Math.ceil(pairwiseWorkgroups / dispatchX);
	device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([cityCount, AZIMUTH_CELL_COUNT, dispatchX * 64, 0]));

	const encoder = device.createCommandEncoder();
	const pairPass = encoder.beginComputePass({ label: 'pairwise-table' });
	pairPass.setPipeline(pairwisePrepared.pipeline);
	pairPass.setBindGroup(0, pairwiseBindGroup);
	pairPass.dispatchWorkgroups(dispatchX, dispatchY, 1);
	pairPass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	const atlasPrepared = await prepareAtlasExtractionWebGpu(device);
	const edgePairIndexBuffer = createBuffer(device, 'atlas-edge-pair-indexes', edgePairIndexes, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const atlasUniformBuffer = createBuffer(device, 'atlas-uniforms', new Uint32Array([cityCount, totalEdges, 0, 0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const atlasOutputBuffer = createEmptyBuffer(device, 'atlas-output', totalEdges * 8);

	const atlasBindGroup = device.createBindGroup({
		label: 'atlas-extraction',
		layout: atlasPrepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: pairTableBuffer } },
			{ binding: 1, resource: { buffer: edgePairIndexBuffer } },
			{ binding: 2, resource: { buffer: atlasUniformBuffer } },
			{ binding: 3, resource: { buffer: atlasOutputBuffer } },
		],
	});

	const atlasWorkgroups = Math.ceil(totalEdges / 64);
	const atlasDispatchX = Math.min(atlasWorkgroups, 65535);
	const atlasDispatchY = Math.ceil(atlasWorkgroups / atlasDispatchX);

	const encoder2 = device.createCommandEncoder();
	const atlasPass = encoder2.beginComputePass({ label: 'atlas-extraction' });
	atlasPass.setPipeline(atlasPrepared.pipeline);
	atlasPass.setBindGroup(0, atlasBindGroup);
	atlasPass.dispatchWorkgroups(atlasDispatchX, atlasDispatchY, 1);
	atlasPass.end();
	device.queue.submit([encoder2.finish()]);

	const atlasBytes = await readBuffer(device, atlasOutputBuffer, totalEdges * 8);
	const atlasWords = new Uint32Array(atlasBytes);
	const azimuthBits = new Uint32Array(totalEdges);
	const distanceWords = new Uint32Array(totalEdges);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		azimuthBits[edgeIndex] = atlasWords[edgeIndex * 2] ?? 0;
		distanceWords[edgeIndex] = atlasWords[edgeIndex * 2 + 1] ?? 0;
	}
	const distanceRadians = new Float32Array(distanceWords.buffer);

	for (const buffer of [cityLonLatBuffer, uniformBuffer, edgePairIndexBuffer, atlasUniformBuffer, atlasOutputBuffer]) {
		buffer.destroy();
	}
	disposeAtlasExtractionWebGpu(atlasPrepared);

	return { azimuthBits, distanceRadians, pairTableBuffer };
}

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
		readonly gpuPairwiseMs: number;
		readonly gpuAtlasExtractMs: number;
		readonly gpuPhaseMs: number;
		readonly gpuTotalMs: number;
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
			return { status: 'compute-unavailable', skipReason: 'No WebGPU adapter', cityCount, edgeCount, yearCount, timings: { cpuAtlasMs: 0, cpuModeTableMs: 0, cpuPhaseMs: 0, cpuTotalMs: 0, gpuPairwiseMs: 0, gpuAtlasExtractMs: 0, gpuPhaseMs: 0, gpuTotalMs: 0 }, parity: null };
		}
		const device = await adapter.requestDevice();

		const t0 = performance.now();
		const atlas = buildEdgeAlphaAtlas(merged, conePrepared, timeline);
		const t1 = performance.now();
		const modeTable: ModeAlphaTable = buildModeAlphaTable(timeline, atlas.modes);
		const t2 = performance.now();
		const cpuPhase = computeEdgeAlphaPhase(atlas, modeTable, timeline);
		const t3 = performance.now();

		const gpuAtlas = buildEdgeAlphaAtlas(merged, conePrepared, timeline);
		const t4 = performance.now();
		const pairwiseResult = await runPairwiseAndExtractAtlasWebGpu(device, conePrepared, gpuAtlas);
		const t5 = performance.now();
		const gpuAtlasUpdated = updateAtlasAzimuthFromGpu(gpuAtlas, pairwiseResult.azimuthBits);
		const gpuModeTable: ModeAlphaTable = buildModeAlphaTable(timeline, gpuAtlasUpdated.modes);
		const phaseInputs: EdgeAlphaPhaseInputs = { atlas: gpuAtlasUpdated, modeAlphaTable: gpuModeTable, timeline };
		const phasePrepared = await prepareEdgeAlphaPhaseWebGpu(device);
		let gpuPhase: EdgeAlphaPhaseOutput;
		try {
			gpuPhase = await runEdgeAlphaPhaseWebGpu(device, phasePrepared, phaseInputs);
		} finally {
			disposeEdgeAlphaPhaseWebGpu(phasePrepared);
			pairwiseResult.pairTableBuffer.destroy();
		}
		const t6 = performance.now();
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
				gpuPairwiseMs: Math.round(t5 - t4),
				gpuAtlasExtractMs: Math.round(t5 - t4),
				gpuPhaseMs: Math.round(t6 - t5),
				gpuTotalMs: Math.round(t6 - t4),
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
			timings: { cpuAtlasMs: 0, cpuModeTableMs: 0, cpuPhaseMs: 0, cpuTotalMs: 0, gpuPairwiseMs: 0, gpuAtlasExtractMs: 0, gpuPhaseMs: 0, gpuTotalMs: 0 },
			parity: null,
		};
	}
}
