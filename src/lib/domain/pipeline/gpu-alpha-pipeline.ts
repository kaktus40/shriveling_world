import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import {
	prepareEdgeAlphaPhaseWebGpu,
	runEdgeAlphaPhaseWebGpu,
	disposeEdgeAlphaPhaseWebGpu,
	extractEdgeAlphaPhaseWithWebGl2,
	type EdgeAlphaPhaseInputs,
} from '$lib/compute/backends/edge-alpha-phase-runtime';
import {
	prepareAtlasExtractionWebGpu,
	disposeAtlasExtractionWebGpu,
} from '$lib/compute/backends/atlas-extraction-runtime';
import {
	preparePairwiseTableWebGpu,
} from '$lib/compute/backends/pairwise-table-runtime';
import {
	buildEdgeAlphaAtlas,
	buildModeAlphaTable,
	type EdgeAlphaAtlas,
	type EdgeAlphaPhaseOutput,
	type ModeAlphaTable,
} from '$lib/domain/precompute';
import type { ScientificDatasetTimeline } from '$lib/domain/data';
import type { ConePreparedDataset } from '$lib/pipeline/cone/types';

export interface GpuAlphaChainResult {
	readonly atlas: EdgeAlphaAtlas;
	readonly modeTable: ModeAlphaTable;
	readonly phase: EdgeAlphaPhaseOutput;
}

async function extractWebGpuDevice(gpuEngine: ConeGpuEngine): Promise<GPUDevice> {
	const e = gpuEngine as any;
	// WebGpuRawConeEngine: device._device (RawGpuDevice wraps GPUDevice)
	if (e.device?._device) return e.device._device;
	if (e.device?.device) return e.device.device;
	// Fallback patterns
	if (e._device) return e._device;
	if (e._engine?._device) return e._engine._device;
	throw new Error('Cannot extract GPUDevice from WebGPU engine');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractWebGl2Context(gpuEngine: ConeGpuEngine): WebGL2RenderingContext {
	const engine = gpuEngine as any;
	return engine.gl ?? (() => { throw new Error('Cannot extract WebGL2RenderingContext from engine'); })();
}

const GPU_BUFFER_USAGE = {
	MAP_READ: 1,
	COPY_SRC: 4,
	COPY_DST: 8,
	STORAGE: 128,
} as const;
const AZIMUTH_CELL_COUNT = 36_000;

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

const GPU_MAP_MODE_READ = 0x01;

function buildCityLonLat(preparedDataset: { cities: readonly { cityIndex: number; longitudeRadians: number; latitudeRadians: number }[] }): Float32Array {
	const cityCount = preparedDataset.cities.length;
	const cityLonLat = new Float32Array(cityCount * 2);
	for (const city of preparedDataset.cities) {
		cityLonLat[city.cityIndex * 2] = city.longitudeRadians;
		cityLonLat[city.cityIndex * 2 + 1] = city.latitudeRadians;
	}
	return cityLonLat;
}

// ── Combined ②+④: pairwise table → atlas extraction (single GPU lifecycle) ──

export interface PairwiseAndAtlasResult {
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

	// ② Pairwise table: create buffers, dispatch, keep pairTableBuffer alive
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

	// ④ Atlas extraction: reuse pairTableBuffer (still GPU-resident)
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

	// Read back atlas extraction result
	const atlasBytes = await readBuffer(device, atlasOutputBuffer, totalEdges * 8);
	const atlasWords = new Uint32Array(atlasBytes);
	const azimuthBits = new Uint32Array(totalEdges);
	const distanceRadians = new Float32Array(totalEdges);
	const distanceWords = new Uint32Array(totalEdges);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		azimuthBits[edgeIndex] = atlasWords[edgeIndex * 2] ?? 0;
		distanceWords[edgeIndex] = atlasWords[edgeIndex * 2 + 1] ?? 0;
	}
	distanceRadians.set(new Float32Array(distanceWords.buffer));

	// Cleanup intermediate buffers (pairTableBuffer kept alive for caller)
	for (const buffer of [cityLonLatBuffer, uniformBuffer, edgePairIndexBuffer, atlasUniformBuffer, atlasOutputBuffer]) {
		buffer.destroy();
	}
	disposeAtlasExtractionWebGpu(atlasPrepared);

	return { azimuthBits, distanceRadians, pairTableBuffer };
}

// ── Full GPU alpha chain: ②+④+⑤ ─────────────────────────────────────────────

export async function computeGpuAlphaChain(
	gpuEngine: ConeGpuEngine,
	preparedDataset: ConePreparedDataset,
): Promise<GpuAlphaChainResult> {
	const merged = preparedDataset.scientificDataset;
	const timeline = preparedDataset.scientificTimeline;
	if (!merged || !timeline || timeline.years.length === 0) {
		throw new Error('computeGpuAlphaChain: missing scientificDataset or timeline');
	}

	const atlas = buildEdgeAlphaAtlas(merged, preparedDataset, timeline);

	if (gpuEngine.profile === 'webgpu') {
		return computeGpuAlphaChainWebGpu(gpuEngine, preparedDataset, atlas, timeline);
	}
	return computeGpuAlphaChainWebGl2(gpuEngine, atlas, timeline);
}

async function computeGpuAlphaChainWebGpu(
	gpuEngine: ConeGpuEngine,
	preparedDataset: ConePreparedDataset,
	atlas: EdgeAlphaAtlas,
	timeline: ScientificDatasetTimeline,
): Promise<GpuAlphaChainResult> {
	const device = await extractWebGpuDevice(gpuEngine);

	// ②+④: pairwise table + atlas extraction in one GPU lifecycle
	const pairwiseResult = await runPairwiseAndExtractAtlasWebGpu(device, preparedDataset, atlas);

	// Update atlas records with GPU-extracted azimuth (replaces CPU trig)
	const gpuAtlas = updateAtlasAzimuthFromGpu(atlas, pairwiseResult.azimuthBits);

	// ⑤: phase batchée
	const modeTable = buildModeAlphaTable(timeline, gpuAtlas.modes);
	const phaseInputs: EdgeAlphaPhaseInputs = { atlas: gpuAtlas, modeAlphaTable: modeTable, timeline };
	const phasePrepared = await prepareEdgeAlphaPhaseWebGpu(device);
	try {
		const phase = await runEdgeAlphaPhaseWebGpu(device, phasePrepared, phaseInputs);
		return { atlas: gpuAtlas, modeTable, phase };
	} finally {
		disposeEdgeAlphaPhaseWebGpu(phasePrepared);
		pairwiseResult.pairTableBuffer.destroy();
	}
}

function computeGpuAlphaChainWebGl2(
	gpuEngine: ConeGpuEngine,
	atlas: EdgeAlphaAtlas,
	timeline: ScientificDatasetTimeline,
): GpuAlphaChainResult {
	const gl = extractWebGl2Context(gpuEngine);
	const modeTable = buildModeAlphaTable(timeline, atlas.modes);
	const inputs: EdgeAlphaPhaseInputs = { atlas, modeAlphaTable: modeTable, timeline };
	const phase = extractEdgeAlphaPhaseWithWebGl2(gl, inputs);
	return { atlas, modeTable, phase };
}

/** Build the full GPU alpha chain (②+④+⑤) using raw device/GL, bypassing the engine abstraction. */
export async function computeGpuAlphaChainDirect(
	profile: 'webgpu' | 'webgl2',
	preparedDataset: ConePreparedDataset,
	deviceOrGl: GPUDevice | WebGL2RenderingContext,
): Promise<GpuAlphaChainResult> {
	const merged = preparedDataset.scientificDataset;
	const timeline = preparedDataset.scientificTimeline;
	if (!merged || !timeline || timeline.years.length === 0) {
		throw new Error('computeGpuAlphaChainDirect: missing scientificDataset or timeline');
	}
	const atlas = buildEdgeAlphaAtlas(merged, preparedDataset, timeline);
	if (profile === 'webgpu') {
		const device = deviceOrGl as GPUDevice;
		const pairwiseResult = await runPairwiseAndExtractAtlasWebGpu(device, preparedDataset, atlas);
		const gpuAtlas = updateAtlasAzimuthFromGpu(atlas, pairwiseResult.azimuthBits);
		const modeTable = buildModeAlphaTable(timeline, gpuAtlas.modes);
		const phaseInputs: EdgeAlphaPhaseInputs = { atlas: gpuAtlas, modeAlphaTable: modeTable, timeline };
		const phasePrepared = await prepareEdgeAlphaPhaseWebGpu(device);
		try {
			const phase = await runEdgeAlphaPhaseWebGpu(device, phasePrepared, phaseInputs);
			return { atlas: gpuAtlas, modeTable, phase };
		} finally {
			disposeEdgeAlphaPhaseWebGpu(phasePrepared);
			pairwiseResult.pairTableBuffer.destroy();
		}
	} else {
		const gl = deviceOrGl as WebGL2RenderingContext;
		const modeTable = buildModeAlphaTable(timeline, atlas.modes);
		const inputs: EdgeAlphaPhaseInputs = { atlas, modeAlphaTable: modeTable, timeline };
		const phase = extractEdgeAlphaPhaseWithWebGl2(gl, inputs);
		return { atlas, modeTable, phase };
	}
}

/** Create a dedicated WebGL2 context for GPU alpha chain phase, avoiding state conflicts with the cone engine. */
export function createAlphaChainGlContext(): WebGL2RenderingContext | null {
	const canvas = document.createElement('canvas');
	canvas.width = 4;
	canvas.height = 4;
	return canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function updateAtlasAzimuthFromGpu(atlas: EdgeAlphaAtlas, gpuAzimuthBits: Uint32Array): EdgeAlphaAtlas {
	const records = new Uint32Array(atlas.records);
	for (let edgeIndex = 0; edgeIndex < atlas.totalEdges; edgeIndex += 1) {
		records[edgeIndex * 3 + 1] = gpuAzimuthBits[edgeIndex] ?? 0;
	}
	return { ...atlas, records };
}
