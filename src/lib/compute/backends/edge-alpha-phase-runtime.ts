// Browser-only: requires Vite ?raw imports for WGSL/GLSL shader sources.
import edgeAlphaPhaseWebGpuSource from '$lib/compute/kernels/edge-alpha-phase/webgpu.wgsl?raw';
import edgeAlphaPhaseWebGpuFusedSource from '$lib/compute/kernels/edge-alpha-phase-fused/webgpu.wgsl?raw';
import filterPhaseWebGpuSource from '$lib/compute/kernels/edge-alpha-phase/filter-phase.wgsl?raw';
import edgeAlphaPhaseWebGl2Source from '$lib/compute/kernels/edge-alpha-phase/webgl2.vert?raw';
import edgeAlphaPhaseWebGl2TfSource from '$lib/compute/kernels/edge-alpha-phase/webgl2-tf.vert?raw';
import {
	unpackYearBegin,
	unpackYearEnd,
	type EdgeAlphaAtlas,
	type EdgeAlphaPhaseOutput,
} from '$lib/domain/topology/edge-alpha/atlas';
import { buildModeAlphaTable, type ModeAlphaTable } from '$lib/domain/topology/edge-alpha/phase';
import type { ScientificDatasetTimeline } from '$lib/domain/dataset';
import {
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2Buffer,
	createWebGl2Program,
	createWebGl2Texture2D,
	createWebGl2UintTexture2D,
	createWebGl2VertexArray,
	readBackWebGl2Float32Buffer,
	bindWebGl2TextureSamplers,
	type WebGl2TextureSamplerBinding,
} from '$lib/compute/webgl2/pass-utils';
import { WGL2_CONTRACTS } from '$lib/compute/gpu/manifests/webgl2.manifest';
import { PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE } from '$lib/compute/shared';

const GPU_BUFFER_USAGE = { MAP_READ: 1, COPY_SRC: 4, COPY_DST: 8, UNIFORM: 64, STORAGE: 128 } as const;
const GPU_MAP_MODE_READ = 1;
const MAX_WEBGPU_WORKGROUPS_PER_DISPATCH = 65_535;

export interface EdgeAlphaPhaseInputs {
	readonly atlas: EdgeAlphaAtlas;
	readonly modeAlphaTable: ModeAlphaTable;
	readonly timeline: ScientificDatasetTimeline;
}

/** GPU-resident alpha chain: raw phase buffer kept alive on GPU for filtering pass. */
export interface GpuResidentAlphaChain {
	readonly phaseBuffer: GPUBuffer;
	readonly edgePairIndexesBuffer: GPUBuffer;
	readonly totalEdges: number;
	readonly cityCount: number;
	readonly yearCount: number;
}

/** Prepared filter-phase pipeline. */
export interface PreparedFilterPhase {
	readonly countPipeline: GPUComputePipeline;
	readonly prefixSumPipeline: GPUComputePipeline;
	readonly scatterPipeline: GPUComputePipeline;
	readonly bindGroupLayout: GPUBindGroupLayout;
}

function createBuffer(
	device: GPUDevice,
	label: string,
	data: ArrayBuffer | ArrayBufferView<ArrayBufferLike>,
	usage: GPUBufferUsageFlags,
): GPUBuffer {
	const source = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
	const size = Math.max(4, Math.ceil(source.byteLength / 4) * 4);
	const buffer = device.createBuffer({ label, size, usage: usage | GPU_BUFFER_USAGE.COPY_DST });
	device.queue.writeBuffer(buffer, 0, source);
	return buffer;
}

function createEmptyBuffer(device: GPUDevice, label: string, byteLength: number): GPUBuffer {
	return device.createBuffer({ label, size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST });
}

async function readBuffer(device: GPUDevice, source: GPUBuffer, byteLength: number): Promise<ArrayBuffer> {
	const readback = device.createBuffer({ label: 'edge-alpha-phase-readback', size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.destroy();
	return result;
}

function assemblePhaseOutput(
	phaseValues: Float32Array,
	atlas: EdgeAlphaAtlas,
	timeline: ScientificDatasetTimeline,
): EdgeAlphaPhaseOutput {
	const { records, modeDenseIndexes, edgePairIndexes, totalEdges } = atlas;
	const cityCount = atlas.cityRanges.length / 2;
	const yearCount = timeline.years.length;
	const get = (yearIndex: number, edgeIndex: number): [number, number] => {
		const base = (yearIndex * totalEdges + edgeIndex) * 2;
		return [phaseValues[base] ?? 0, phaseValues[base + 1] ?? 0];
	};

	const origins = new Uint32Array(totalEdges);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		origins[edgeIndex] = ((edgePairIndexes[edgeIndex] ?? 0) / cityCount) | 0;
	}

	const yearOffsets = new Uint32Array(yearCount + 1);
	const perYearCounts = new Uint32Array(yearCount);
	const allPerOriginCounts = new Uint32Array(yearCount * cityCount);
	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		const year = timeline.years[yearIndex] ?? 0;
		let count = 0;
		for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
			const yearsPacked = records[edgeIndex * 3 + 2] ?? 0;
			const [, alpha] = get(yearIndex, edgeIndex);
			if (unpackYearBegin(yearsPacked) <= year && year <= unpackYearEnd(yearsPacked) && alpha >= 0) {
				count += 1;
				allPerOriginCounts[yearIndex * cityCount + origins[edgeIndex]] += 1;
			}
		}
		perYearCounts[yearIndex] = count;
		yearOffsets[yearIndex + 1] = yearOffsets[yearIndex] + count;
	}

	const totalAnnualEdges = yearOffsets[yearCount];
	const edgeAzimuthRadians = new Float32Array(totalAnnualEdges);
	const edgeAlphaRadians = new Float32Array(totalAnnualEdges);
	const edgeDestinationCityIndexes = new Uint32Array(totalAnnualEdges);
	const edgeTransportModeCodes = new Uint32Array(totalAnnualEdges);
	const cityRanges = new Uint32Array(yearCount * cityCount * 2);

	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		const year = timeline.years[yearIndex] ?? 0;
		let cursor = yearOffsets[yearIndex];
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			cityRanges[yearIndex * cityCount * 2 + cityIndex * 2] = cursor;
			cursor += allPerOriginCounts[yearIndex * cityCount + cityIndex];
		}
	}

	const nextSlot = new Uint32Array(cityCount);
	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		const year = timeline.years[yearIndex] ?? 0;
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			nextSlot[cityIndex] = cityRanges[yearIndex * cityCount * 2 + cityIndex * 2];
		}
		for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
			const yearsPacked = records[edgeIndex * 3 + 2] ?? 0;
			const [azimuth, alpha] = get(yearIndex, edgeIndex);
			if (unpackYearBegin(yearsPacked) <= year && year <= unpackYearEnd(yearsPacked) && alpha >= 0) {
				const origin = origins[edgeIndex];
				const slot = nextSlot[origin]++;
				edgeAzimuthRadians[slot] = azimuth;
				edgeAlphaRadians[slot] = alpha;
				edgeDestinationCityIndexes[slot] = records[edgeIndex * 3] ?? 0;
				edgeTransportModeCodes[slot] = atlas.modes.codeByDenseIndex[modeDenseIndexes[edgeIndex] ?? 0] ?? 0;
			}
		}
	}

	return {
		yearOffsets,
		cityRanges,
		edgeAzimuthRadians,
		edgeAlphaRadians,
		edgeDestinationCityIndexes,
		edgeTransportModeCodes,
	};
}

// ── WebGPU prepare/run pattern ──────────────────────────────────────────────

export interface PreparedEdgeAlphaPhase {
	readonly pipeline: GPUComputePipeline;
	readonly bindGroupLayout: GPUBindGroupLayout;
}

export async function prepareEdgeAlphaPhaseWebGpu(device: GPUDevice): Promise<PreparedEdgeAlphaPhase> {
	const shaderModule = device.createShaderModule({ label: 'edge-alpha-phase-webgpu', code: edgeAlphaPhaseWebGpuSource });
	const pipeline = await device.createComputePipelineAsync({ label: 'edge-alpha-phase-webgpu', layout: 'auto', compute: { module: shaderModule, entryPoint: 'main' } });
	const bindGroupLayout = pipeline.getBindGroupLayout(0);
	return { pipeline, bindGroupLayout };
}

// Persistent readback buffer — grows but never shrinks, reused across calls.
let cachedReadbackBuffer: GPUBuffer | null = null;
let cachedReadbackSize = 0;

export interface EdgeAlphaPhaseResult {
	readonly phase?: EdgeAlphaPhaseOutput;
	readonly gpuResidentChain?: GpuResidentAlphaChain;
}

export async function runEdgeAlphaPhaseWebGpu(
	device: GPUDevice,
	prepared: PreparedEdgeAlphaPhase,
	inputs: EdgeAlphaPhaseInputs,
	options?: { gpuResident?: boolean; skipReadback?: boolean },
): Promise<EdgeAlphaPhaseResult> {
	const { atlas, modeAlphaTable, timeline } = inputs;
	const { records, modeDenseIndexes, edgePairIndexes, totalEdges } = atlas;
	const yearCount = timeline.years.length;
	const years = new Uint32Array(yearCount);
	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		years[yearIndex] = timeline.years[yearIndex] ?? 0;
	}

	const recordsPadded = new Uint32Array(totalEdges * 4);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		recordsPadded[edgeIndex * 4] = records[edgeIndex * 3] ?? 0;
		recordsPadded[edgeIndex * 4 + 1] = records[edgeIndex * 3 + 1] ?? 0;
		recordsPadded[edgeIndex * 4 + 2] = records[edgeIndex * 3 + 2] ?? 0;
	}
	const modeDense = new Uint32Array(totalEdges);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		modeDense[edgeIndex] = modeDenseIndexes[edgeIndex] ?? 0;
	}

	const recordsBuffer = createBuffer(device, 'edge-alpha-phase-records', recordsPadded, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const modeDenseBuffer = createBuffer(device, 'edge-alpha-phase-mode-dense', modeDense, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const modeAlphaBuffer = createBuffer(device, 'edge-alpha-phase-mode-alpha', modeAlphaTable.table, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const yearsBuffer = createBuffer(device, 'edge-alpha-phase-years', years, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const uniformBuffer = createBuffer(device, 'edge-alpha-phase-uniforms', new Uint32Array([yearCount, totalEdges, modeAlphaTable.denseModeCount, atlas.modes.terrestrialModeBits]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const total = yearCount * totalEdges;
	const outputBuffer = createEmptyBuffer(device, 'edge-alpha-phase-output', total * 8);

	const bindGroup = device.createBindGroup({
		label: 'edge-alpha-phase-webgpu',
		layout: prepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: uniformBuffer } },
			{ binding: 1, resource: { buffer: recordsBuffer } },
			{ binding: 2, resource: { buffer: modeDenseBuffer } },
			{ binding: 3, resource: { buffer: modeAlphaBuffer } },
			{ binding: 4, resource: { buffer: yearsBuffer } },
			{ binding: 5, resource: { buffer: outputBuffer } },
		],
	});

	const totalWorkgroups = Math.ceil(total / PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE);
	const dispatchX = Math.min(totalWorkgroups, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH);
	const dispatchY = Math.ceil(totalWorkgroups / dispatchX);

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'edge-alpha-phase-webgpu' });
	pass.setPipeline(prepared.pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchX, dispatchY, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);

	// Build gpu-resident chain (keeps outputBuffer alive on GPU).
	let gpuResidentChain: GpuResidentAlphaChain | undefined;
	if (options?.gpuResident) {
		const edgePairBuf = createBuffer(device, 'edge-alpha-phase-edge-pair-indexes', edgePairIndexes, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
		gpuResidentChain = {
			phaseBuffer: outputBuffer,
			edgePairIndexesBuffer: edgePairBuf,
			totalEdges,
			cityCount: atlas.cityRanges.length / 2,
			yearCount,
		};
	}

	if (options?.skipReadback) {
		// Fast path: no readback, no CPU assembly. Input buffers are destroyed; outputBuffer kept alive via gpuResidentChain.
		for (const buffer of [recordsBuffer, modeDenseBuffer, modeAlphaBuffer, yearsBuffer, uniformBuffer]) {
			buffer.destroy();
		}
		return { gpuResidentChain };
	}

	// Slow path: copy → mapAsync → assemblePhaseOutput (needed for benchmark parity or CPU fallback).
	const outputBytes = total * 8;
	if (!cachedReadbackBuffer || cachedReadbackSize < outputBytes) {
		cachedReadbackBuffer?.destroy();
		cachedReadbackBuffer = device.createBuffer({ label: 'edge-alpha-phase-readback-persistent', size: outputBytes, usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
		cachedReadbackSize = outputBytes;
	}
	const readback = cachedReadbackBuffer;
	const copyEncoder = device.createCommandEncoder();
	copyEncoder.copyBufferToBuffer(outputBuffer, 0, readback, 0, outputBytes);
	device.queue.submit([copyEncoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = new Float32Array(readback.getMappedRange().slice(0, outputBytes));
	readback.unmap();

	for (const buffer of [recordsBuffer, modeDenseBuffer, modeAlphaBuffer, yearsBuffer, uniformBuffer]) {
		buffer.destroy();
	}
	if (!options?.gpuResident) {
		outputBuffer.destroy();
	}

	const phase = assemblePhaseOutput(result, atlas, timeline);
	return { phase, gpuResidentChain };
}

export function disposeEdgeAlphaPhaseWebGpu(_prepared: PreparedEdgeAlphaPhase): void {
	(_prepared.pipeline as { destroy?: () => void }).destroy?.();
	cachedReadbackBuffer?.destroy();
	cachedReadbackBuffer = null;
	cachedReadbackSize = 0;
}

// ── Fused edge-alpha phase (pairwise table + atlas + phase in one dispatch) ─────────────────────────────────────

export interface PreparedEdgeAlphaPhaseFused {
	readonly pipeline: GPUComputePipeline;
	readonly bindGroupLayout: GPUBindGroupLayout;
}

export async function prepareEdgeAlphaPhaseWebGpuFused(device: GPUDevice): Promise<PreparedEdgeAlphaPhaseFused> {
	const shaderModule = device.createShaderModule({ label: 'edge-alpha-phase-webgpu-fused', code: edgeAlphaPhaseWebGpuFusedSource });
	const pipeline = await device.createComputePipelineAsync({ label: 'edge-alpha-phase-webgpu-fused', layout: 'auto', compute: { module: shaderModule, entryPoint: 'main' } });
	const bindGroupLayout = pipeline.getBindGroupLayout(0);
	return { pipeline, bindGroupLayout };
}

export interface FusedEdgeAlphaPhaseInputs {
	readonly pairwiseTable: {
		readonly azimuthBits: Uint32Array;
		readonly distanceRadians: Float32Array;
	};
	readonly atlas: EdgeAlphaAtlas;
	readonly modeAlphaTable: ModeAlphaTable;
	readonly timeline: ScientificDatasetTimeline;
}

export async function runEdgeAlphaPhaseWebGpuFused(
	device: GPUDevice,
	prepared: PreparedEdgeAlphaPhaseFused,
	inputs: FusedEdgeAlphaPhaseInputs,
	options?: { gpuResident?: boolean; skipReadback?: boolean },
): Promise<EdgeAlphaPhaseResult> {
	const { pairwiseTable, atlas, modeAlphaTable, timeline } = inputs;
	const { edgePairIndexes, totalEdges } = atlas;
	const yearCount = timeline.years.length;
	const years = new Uint32Array(yearCount);
	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		years[yearIndex] = timeline.years[yearIndex] ?? 0;
	}

	const pairwiseData = new Uint32Array(pairwiseTable.azimuthBits.length * 2);
	for (let i = 0; i < pairwiseTable.azimuthBits.length; i += 1) {
		pairwiseData[i * 2] = pairwiseTable.azimuthBits[i] ?? 0;
		// distanceRadians stored as f32, but we pack it as u32 bits for storage buffer
		const distBits = new Uint32Array(new Float32Array([pairwiseTable.distanceRadians[i] ?? 0]).buffer)[0];
		pairwiseData[i * 2 + 1] = distBits;
	}

	const modeDense = new Uint32Array(totalEdges);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		modeDense[edgeIndex] = atlas.modeDenseIndexes[edgeIndex] ?? 0;
	}

	const records = new Uint32Array(totalEdges * 3);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		records[edgeIndex * 3] = atlas.records[edgeIndex * 3] ?? 0;
		records[edgeIndex * 3 + 1] = atlas.records[edgeIndex * 3 + 1] ?? 0;
		records[edgeIndex * 3 + 2] = atlas.records[edgeIndex * 3 + 2] ?? 0;
	}

	const yearsArr = new Uint32Array(timeline.years.length);
	for (let yearIndex = 0; yearIndex < timeline.years.length; yearIndex += 1) {
		yearsArr[yearIndex] = timeline.years[yearIndex] ?? 0;
	}

	const pairwiseBuffer = createBuffer(device, 'edge-alpha-phase-pairwise', pairwiseData, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const edgePairIndexesBuffer = createBuffer(device, 'edge-alpha-phase-edge-pair-indexes', atlas.edgePairIndexes, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const modeDenseBuffer = createBuffer(device, 'edge-alpha-phase-mode-dense', modeDense, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const modeAlphaBuffer = createBuffer(device, 'edge-alpha-phase-mode-alpha', modeAlphaTable.table, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const yearsBuffer = createBuffer(device, 'edge-alpha-phase-years', yearsArr, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const recordsBuffer = createBuffer(device, 'edge-alpha-phase-records', records, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const uniformBuffer = createBuffer(device, 'edge-alpha-phase-uniforms', new Uint32Array([yearCount, totalEdges, modeAlphaTable.denseModeCount, atlas.modes.terrestrialModeBits]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const total = yearCount * totalEdges;
	const outputBuffer = createEmptyBuffer(device, 'edge-alpha-phase-output', total * 8);

	const bindGroup = device.createBindGroup({
		label: 'edge-alpha-phase-webgpu-fused',
		layout: prepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: uniformBuffer } },
			{ binding: 1, resource: { buffer: pairwiseBuffer } },
			{ binding: 2, resource: { buffer: edgePairIndexesBuffer } },
			{ binding: 3, resource: { buffer: modeDenseBuffer } },
			{ binding: 4, resource: { buffer: modeAlphaBuffer } },
			{ binding: 5, resource: { buffer: yearsBuffer } },
			{ binding: 6, resource: { buffer: recordsBuffer } },
			{ binding: 7, resource: { buffer: outputBuffer } },
		],
	});

	const totalWorkgroups = Math.ceil(total / PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE);
	const dispatchX = Math.min(totalWorkgroups, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH);
	const dispatchY = Math.ceil(totalWorkgroups / dispatchX);

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'edge-alpha-phase-webgpu-fused' });
	pass.setPipeline(prepared.pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchX, dispatchY, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);

	let gpuResidentChain: GpuResidentAlphaChain | undefined;
	if (options?.gpuResident) {
		const edgePairBuf = createBuffer(device, 'edge-alpha-phase-edge-pair-indexes', atlas.edgePairIndexes, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
		gpuResidentChain = {
			phaseBuffer: outputBuffer,
			edgePairIndexesBuffer: edgePairBuf,
			totalEdges,
			cityCount: atlas.cityRanges.length / 2,
			yearCount,
		};
	}

	if (options?.skipReadback) {
		for (const buffer of [pairwiseBuffer, edgePairIndexesBuffer, modeDenseBuffer, modeAlphaBuffer, yearsBuffer, recordsBuffer, uniformBuffer]) {
			buffer.destroy();
		}
		return { gpuResidentChain };
	}

	const outputBytes = total * 8;
	if (!cachedReadbackBuffer || cachedReadbackSize < outputBytes) {
		cachedReadbackBuffer?.destroy();
		cachedReadbackBuffer = device.createBuffer({ label: 'edge-alpha-phase-readback-persistent', size: outputBytes, usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
		cachedReadbackSize = outputBytes;
	}
	const readback = cachedReadbackBuffer;
	const copyEncoder = device.createCommandEncoder();
	copyEncoder.copyBufferToBuffer(outputBuffer, 0, readback, 0, outputBytes);
	device.queue.submit([copyEncoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = new Float32Array(readback.getMappedRange().slice(0, outputBytes));
	readback.unmap();

	for (const buffer of [pairwiseBuffer, edgePairIndexesBuffer, modeDenseBuffer, modeAlphaBuffer, yearsBuffer, recordsBuffer, uniformBuffer]) {
		buffer.destroy();
	}
	if (!options?.gpuResident) {
		outputBuffer.destroy();
	}

	const phase = assemblePhaseOutput(result, atlas, timeline);
	return { phase, gpuResidentChain };
}

export function disposeEdgeAlphaPhaseWebGpuFused(_prepared: PreparedEdgeAlphaPhaseFused): void {
	(_prepared.pipeline as { destroy?: () => void }).destroy?.();
	cachedReadbackBuffer?.destroy();
	cachedReadbackBuffer = null;
	cachedReadbackSize = 0;
}

// ── GPU-resident filter phase ────────────────────────────────────────────────

/** Filter output buffers produced by prepareFilterPhaseWebGpu, consumed by runFilterPhaseWebGpu. */
export interface FilterOutputBuffers {
	readonly terrestrialLinks: GPUBuffer;
	readonly cityLinkRanges: GPUBuffer;
	readonly counterBuffer: GPUBuffer;
}

/** Pre-allocate filter output buffers. Call once per dataset. */
export function prepareFilterOutputBuffers(
	device: GPUDevice,
	totalEdges: number,
	cityCount: number,
): FilterOutputBuffers {
	const terrestrialLinks = device.createBuffer({
		label: 'filter-terrestrial-links',
		size: Math.max(4, totalEdges * 2 * 4),
		usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST,
	});
	const cityLinkRanges = device.createBuffer({
		label: 'filter-city-link-ranges',
		size: Math.max(4, cityCount * 2 * 4),
		usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST,
	});
	const counterBuffer = device.createBuffer({
		label: 'filter-counter',
		size: Math.max(4, cityCount * 4),
		usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST,
	});
	return { terrestrialLinks, cityLinkRanges, counterBuffer };
}

export function disposeFilterOutputBuffers(buffers: FilterOutputBuffers): void {
	buffers.terrestrialLinks.destroy();
	buffers.cityLinkRanges.destroy();
	buffers.counterBuffer.destroy();
}

export async function prepareFilterPhaseWebGpu(device: GPUDevice): Promise<PreparedFilterPhase> {
	const shaderModule = device.createShaderModule({ label: 'filter-phase-webgpu', code: filterPhaseWebGpuSource });

	const bindGroupLayout = device.createBindGroupLayout({
		label: 'filter-phase-bind-group-layout',
		entries: [
			{ binding: 0, visibility: 0x4, buffer: { type: 'uniform' } },
			{ binding: 1, visibility: 0x4, buffer: { type: 'read-only-storage' } },
			{ binding: 2, visibility: 0x4, buffer: { type: 'read-only-storage' } },
			{ binding: 3, visibility: 0x4, buffer: { type: 'storage' } },
			{ binding: 4, visibility: 0x4, buffer: { type: 'storage' } },
			{ binding: 5, visibility: 0x4, buffer: { type: 'storage' } },
		],
	});

	const pipelineLayout = device.createPipelineLayout({
		label: 'filter-phase-pipeline-layout',
		bindGroupLayouts: [bindGroupLayout],
	});

	const countPipeline = await device.createComputePipelineAsync({
		label: 'filter-phase-count',
		layout: pipelineLayout,
		compute: { module: shaderModule, entryPoint: 'count_pass' },
	});
	const prefixSumPipeline = await device.createComputePipelineAsync({
		label: 'filter-phase-prefix-sum',
		layout: pipelineLayout,
		compute: { module: shaderModule, entryPoint: 'prefix_sum_pass' },
	});
	const scatterPipeline = await device.createComputePipelineAsync({
		label: 'filter-phase-scatter',
		layout: pipelineLayout,
		compute: { module: shaderModule, entryPoint: 'scatter_pass' },
	});

	return { countPipeline, prefixSumPipeline, scatterPipeline, bindGroupLayout };
}

export function disposeFilterPhaseWebGpu(prepared: PreparedFilterPhase): void {
	(prepared.countPipeline as { destroy?: () => void }).destroy?.();
	(prepared.prefixSumPipeline as { destroy?: () => void }).destroy?.();
	(prepared.scatterPipeline as { destroy?: () => void }).destroy?.();
}

/**
 * Run the 3-pass GPU filter for one year.
 * Pass 1 (count): count active edges per city → counterBuffer
 * Pass 2 (prefix sum): compute offsets → cityLinkRanges, init cursors → counterBuffer
 * Pass 3 (scatter): write terrestrial links → terrestrialLinks buffer
 *
 * All outputs are GPU buffers — no CPU readback needed.
 *
 * @param encoder Optional external command encoder. When provided, filter passes are added to it
 *   without submitting — the caller owns the encoder lifecycle and must destroy the returned buffer.
 *   When omitted, this function creates its own encoder, submits, and cleans up internally.
 * @returns The filter uniform buffer when an external encoder is provided (caller must destroy after submit),
 *   or void when the function manages its own encoder.
 */
export function runFilterPhaseWebGpu(
	device: GPUDevice,
	prepared: PreparedFilterPhase,
	gpuResident: GpuResidentAlphaChain,
	yearIndex: number,
	outputs: FilterOutputBuffers,
	encoder?: GPUCommandEncoder,
): GPUBuffer | void {
	const { phaseBuffer, edgePairIndexesBuffer, totalEdges, cityCount } = gpuResident;
	console.log('[SNIFFER] runFilterPhaseWebGpu yearIndex=', yearIndex, 'edges=', totalEdges, 'cities=', cityCount);

	const uniformData = new Uint32Array([yearIndex, totalEdges, cityCount, 0]);
	const uniformBuffer = createBuffer(device, 'filter-uniforms', uniformData, GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST);

	const bindGroup = device.createBindGroup({
		label: 'filter-phase-webgpu',
		layout: prepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: uniformBuffer } },
			{ binding: 1, resource: { buffer: phaseBuffer } },
			{ binding: 2, resource: { buffer: edgePairIndexesBuffer } },
			{ binding: 3, resource: { buffer: outputs.counterBuffer } },
			{ binding: 4, resource: { buffer: outputs.cityLinkRanges } },
			{ binding: 5, resource: { buffer: outputs.terrestrialLinks } },
		],
	});

	const ownEncoder = encoder ?? device.createCommandEncoder();

	// Zero counter buffer before count pass
	device.queue.writeBuffer(outputs.counterBuffer, 0, new Uint32Array(Math.ceil(outputs.counterBuffer.size / 4)));

	const countWg = Math.ceil(totalEdges / 64);

	// Pass 1: count
	const countPass = ownEncoder.beginComputePass({ label: 'filter-count' });
	countPass.setPipeline(prepared.countPipeline);
	countPass.setBindGroup(0, bindGroup);
	countPass.dispatchWorkgroups(Math.min(countWg, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH), Math.ceil(countWg / MAX_WEBGPU_WORKGROUPS_PER_DISPATCH), 1);
	countPass.end();

	// Pass 2: prefix sum (single thread)
	const prefixPass = ownEncoder.beginComputePass({ label: 'filter-prefix-sum' });
	prefixPass.setPipeline(prepared.prefixSumPipeline);
	prefixPass.setBindGroup(0, bindGroup);
	prefixPass.dispatchWorkgroups(1, 1, 1);
	prefixPass.end();

	// Pass 3: scatter
	const scatterPass = ownEncoder.beginComputePass({ label: 'filter-scatter' });
	scatterPass.setPipeline(prepared.scatterPipeline);
	scatterPass.setBindGroup(0, bindGroup);
	scatterPass.dispatchWorkgroups(Math.min(countWg, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH), Math.ceil(countWg / MAX_WEBGPU_WORKGROUPS_PER_DISPATCH), 1);
	scatterPass.end();

	if (encoder) {
		// External encoder: caller owns lifecycle. Return uniform buffer for post-submit cleanup.
		return uniformBuffer;
	}
	// Own encoder: submit and clean up.
	device.queue.submit([ownEncoder.finish()]);
	uniformBuffer.destroy();
}

// ── WebGL2 prepare/run pattern ──────────────────────────────────────────────

export interface PreparedEdgeAlphaPhaseWebGl2 {
	readonly _brand?: 'edge-alpha-phase-webgl2';
}

export function prepareEdgeAlphaPhaseWebGl2(_gl: WebGL2RenderingContext): PreparedEdgeAlphaPhaseWebGl2 {
	return {};
}

export function runEdgeAlphaPhaseWebGl2(
	gl: WebGL2RenderingContext,
	_prepared: PreparedEdgeAlphaPhaseWebGl2,
	inputs: EdgeAlphaPhaseInputs,
): EdgeAlphaPhaseOutput {
	const { atlas, modeAlphaTable, timeline } = inputs;
	const { records, modeDenseIndexes, totalEdges } = atlas;
	const yearCount = timeline.years.length;
	const years = new Uint32Array(yearCount);
	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		years[yearIndex] = timeline.years[yearIndex] ?? 0;
	}

	const recordsPadded = new Uint32Array(totalEdges * 4);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		recordsPadded[edgeIndex * 4] = records[edgeIndex * 3] ?? 0;
		recordsPadded[edgeIndex * 4 + 1] = records[edgeIndex * 3 + 1] ?? 0;
		recordsPadded[edgeIndex * 4 + 2] = records[edgeIndex * 3 + 2] ?? 0;
	}
	const modeDense = new Uint32Array(totalEdges);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		modeDense[edgeIndex] = modeDenseIndexes[edgeIndex] ?? 0;
	}

	const maxTexSize: number = gl.getParameter(gl.MAX_TEXTURE_SIZE);
	const recordsTexWidth = Math.min(totalEdges, maxTexSize);
	const recordsTexHeight = Math.max(1, Math.ceil(totalEdges / recordsTexWidth));
	const modeDenseTexWidth = recordsTexWidth;
	const modeDenseTexHeight = recordsTexHeight;

	const recordsPaddedFull = recordsPadded.length >= recordsTexWidth * recordsTexHeight * 4
		? recordsPadded
		: new Uint32Array(recordsTexWidth * recordsTexHeight * 4);
	recordsPaddedFull.set(recordsPadded);
	const modeDensePadded = modeDense.length >= modeDenseTexWidth * modeDenseTexHeight
		? modeDense
		: new Uint32Array(modeDenseTexWidth * modeDenseTexHeight);
	modeDensePadded.set(modeDense);

	const recordsTexture = createWebGl2UintTexture2D(gl, gl.RGBA32UI, gl.RGBA_INTEGER, recordsTexWidth, recordsTexHeight, recordsPaddedFull);
	const modeDenseTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, modeDenseTexWidth, modeDenseTexHeight, modeDensePadded);
	const yearsTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, yearCount, 1, years);

	const alphaW = modeAlphaTable.denseModeCount;
	const alphaH = yearCount;
	const modeAlphaDataUint = new Uint32Array(alphaW * alphaH);
	for (let i = 0; i < alphaW * alphaH; i += 1) {
		modeAlphaDataUint[i] = new Uint32Array(new Float32Array([modeAlphaTable.table[i]]).buffer)[0];
	}
	const modeAlphaTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, alphaW, alphaH, modeAlphaDataUint);

	const vertSrc = composeWebGl2ShaderSourceWithVersion(edgeAlphaPhaseWebGl2TfSource);
	const fragSrc = composeWebGl2ShaderSourceWithVersion(
		'#version 300 es\nprecision highp float;\nout vec4 dummy;\nvoid main() { dummy = vec4(0.0); }\n',
	);
	const program = createWebGl2Program(gl, vertSrc, fragSrc, ['outPhase']);

	const dummyBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW, new Float32Array([0, 0, 0, 0]));
	const vertexArray = createWebGl2VertexArray(gl);
	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) throw new Error('WebGL2: failed to create transform feedback object');

	const outputBuffer = gl.createBuffer();
	if (!outputBuffer) throw new Error('WebGL2: failed to create TF output buffer');
	gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
	const outputByteLength = totalEdges * yearCount * 4 * Float32Array.BYTES_PER_ELEMENT;
	gl.bufferData(gl.ARRAY_BUFFER, outputByteLength, gl.DYNAMIC_DRAW);
	gl.bindBuffer(gl.ARRAY_BUFFER, null);

	gl.useProgram(program);
	const uRecords = gl.getUniformLocation(program, 'u_records');
	const uModeDenseIndexes = gl.getUniformLocation(program, 'u_modeDenseIndexes');
	const uYears = gl.getUniformLocation(program, 'u_years');
	const uModeAlphaTable = gl.getUniformLocation(program, 'u_modeAlphaTable');
	const uUniforms = gl.getUniformLocation(program, 'u_uniforms');
	const uTexSize = gl.getUniformLocation(program, 'u_texSize');
	if (!uRecords || !uModeDenseIndexes || !uYears || !uModeAlphaTable || !uUniforms || !uTexSize) {
		throw new Error('WebGL2: missing edge-alpha-phase uniforms');
	}
	gl.uniform4f(uUniforms, totalEdges, yearCount, modeAlphaTable.denseModeCount, atlas.modes.terrestrialModeBits);
	gl.uniform4f(uTexSize, recordsTexWidth, recordsTexHeight, modeDenseTexWidth, modeDenseTexHeight);

	const C = WGL2_CONTRACTS.EDGE_ALPHA_PHASE;
	const textureBindings: WebGl2TextureSamplerBinding[] = [
		{ unit: C.records_unit, texture: recordsTexture, uniformLocation: uRecords },
		{ unit: C.mode_dense_indexes_unit, texture: modeDenseTexture, uniformLocation: uModeDenseIndexes },
		{ unit: C.years_unit, texture: yearsTexture, uniformLocation: uYears },
		{ unit: C.mode_alpha_table_unit, texture: modeAlphaTexture, uniformLocation: uModeAlphaTable },
	];
	bindWebGl2TextureSamplers(gl, textureBindings);

	const phaseValues = new Float32Array(yearCount * totalEdges * 2);

	const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
	const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
	const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);

	gl.bindVertexArray(vertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, dummyBuffer);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

	gl.enable(gl.RASTERIZER_DISCARD);
	gl.beginTransformFeedback(gl.POINTS);
	gl.drawArrays(gl.POINTS, 0, totalEdges * yearCount);
	gl.endTransformFeedback();
	gl.disable(gl.RASTERIZER_DISCARD);

	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback as WebGLTransformFeedback | null);
	gl.useProgram(savedProgram as WebGLProgram | null);
	gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

	const outputData = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, outputBuffer, totalEdges * yearCount * 4);
	for (let i = 0; i < totalEdges * yearCount; i += 1) {
		phaseValues[i * 2] = outputData[i * 4];
		phaseValues[i * 2 + 1] = outputData[i * 4 + 1];
	}

	gl.deleteTransformFeedback(transformFeedback);
	gl.deleteBuffer(outputBuffer);
	gl.deleteBuffer(dummyBuffer);
	gl.deleteVertexArray(vertexArray);
	gl.deleteTexture(recordsTexture);
	gl.deleteTexture(modeDenseTexture);
	gl.deleteTexture(yearsTexture);
	gl.deleteTexture(modeAlphaTexture);
	gl.deleteProgram(program);

	return assemblePhaseOutput(phaseValues, atlas, timeline);
}

export function disposeEdgeAlphaPhaseWebGl2(_prepared: PreparedEdgeAlphaPhaseWebGl2): void {
	// WebGL2 resources are released inside run(); nothing persistent to dispose.
}

// ── Fused WebGL2 edge-alpha phase (pairwise table + atlas + phase in one TF pass) ────────────────

import edgeAlphaPhaseWebGl2FusedTfSource from '$lib/compute/kernels/edge-alpha-phase/webgl2-tf-fused.vert?raw';

export interface PreparedEdgeAlphaPhaseWebGl2Fused {
	readonly _brand?: 'edge-alpha-phase-webgl2-fused';
}

export function prepareEdgeAlphaPhaseWebGl2Fused(_gl: WebGL2RenderingContext): PreparedEdgeAlphaPhaseWebGl2Fused {
	return {};
}

export interface FusedEdgeAlphaPhaseInputsWebGl2 {
	readonly pairwiseTable: {
		readonly azimuthBits: Uint32Array;
		readonly distanceRadians: Float32Array;
	};
	readonly edgePairIndexes: Uint32Array;
	readonly atlas: EdgeAlphaAtlas;
	readonly modeAlphaTable: ModeAlphaTable;
	readonly timeline: ScientificDatasetTimeline;
}

export function runEdgeAlphaPhaseWebGl2Fused(
	gl: WebGL2RenderingContext,
	_prepared: PreparedEdgeAlphaPhaseWebGl2Fused,
	inputs: FusedEdgeAlphaPhaseInputsWebGl2,
): EdgeAlphaPhaseOutput {
	const { pairwiseTable, edgePairIndexes, atlas, modeAlphaTable, timeline } = inputs;
	const { records, modeDenseIndexes, totalEdges } = atlas;
	const yearCount = timeline.years.length;
	const years = new Uint32Array(yearCount);
	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		years[yearIndex] = timeline.years[yearIndex] ?? 0;
	}

	const recordsPadded = new Uint32Array(totalEdges * 4);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		recordsPadded[edgeIndex * 4] = records[edgeIndex * 3] ?? 0;
		recordsPadded[edgeIndex * 4 + 1] = records[edgeIndex * 3 + 1] ?? 0;
		recordsPadded[edgeIndex * 4 + 2] = records[edgeIndex * 3 + 2] ?? 0;
	}
	const modeDense = new Uint32Array(totalEdges);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		modeDense[edgeIndex] = modeDenseIndexes[edgeIndex] ?? 0;
	}

	const maxTexSize: number = gl.getParameter(gl.MAX_TEXTURE_SIZE);
	const recordsTexWidth = Math.min(totalEdges, maxTexSize);
	const recordsTexHeight = Math.max(1, Math.ceil(totalEdges / recordsTexWidth));
	const modeDenseTexWidth = recordsTexWidth;
	const modeDenseTexHeight = recordsTexHeight;

	const recordsPaddedFull = recordsPadded.length >= recordsTexWidth * recordsTexHeight * 4
		? recordsPadded
		: new Uint32Array(recordsTexWidth * recordsTexHeight * 4);
	recordsPaddedFull.set(recordsPadded);
	const modeDensePadded = modeDense.length >= modeDenseTexWidth * modeDenseTexHeight
		? modeDense
		: new Uint32Array(modeDenseTexWidth * modeDenseTexHeight);
	modeDensePadded.set(modeDense);

	const recordsTexture = createWebGl2UintTexture2D(gl, gl.RGBA32UI, gl.RGBA_INTEGER, recordsTexWidth, recordsTexHeight, recordsPaddedFull);
	const modeDenseTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, modeDenseTexWidth, modeDenseTexHeight, modeDensePadded);
	const yearsTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, yearCount, 1, years);

	const alphaW = modeAlphaTable.denseModeCount;
	const alphaH = yearCount;
	const modeAlphaDataUint = new Uint32Array(alphaW * alphaH);
	for (let i = 0; i < alphaW * alphaH; i += 1) {
		modeAlphaDataUint[i] = new Uint32Array(new Float32Array([modeAlphaTable.table[i]]).buffer)[0];
	}
	const modeAlphaTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, alphaW, alphaH, modeAlphaDataUint);

	// Pairwise table buffer texture (azimuth_bits, distance_radians_as_u32)
	const pairwiseData = new Uint32Array(pairwiseTable.azimuthBits.length * 2);
	for (let i = 0; i < pairwiseTable.azimuthBits.length; i += 1) {
		pairwiseData[i * 2] = pairwiseTable.azimuthBits[i] ?? 0;
		const distBits = new Uint32Array(new Float32Array([pairwiseTable.distanceRadians[i] ?? 0]).buffer)[0];
		pairwiseData[i * 2 + 1] = distBits;
	}
	const pairwiseTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, pairwiseTable.azimuthBits.length, 2, pairwiseData);

	// Edge pair indexes buffer texture
	const edgePairIndexesTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, edgePairIndexes.length, 1, edgePairIndexes);

	const vertSrc = composeWebGl2ShaderSourceWithVersion(edgeAlphaPhaseWebGl2FusedTfSource);
	const fragSrc = composeWebGl2ShaderSourceWithVersion(
		'#version 300 es\nprecision highp float;\nout vec4 dummy;\nvoid main() { dummy = vec4(0.0); }\n',
	);
	const program = createWebGl2Program(gl, vertSrc, fragSrc, ['outPhase']);

	const dummyBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW, new Float32Array([0, 0, 0, 0]));
	const vertexArray = createWebGl2VertexArray(gl);
	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) throw new Error('WebGL2: failed to create transform feedback object');

	const outputBuffer = gl.createBuffer();
	if (!outputBuffer) throw new Error('WebGL2: failed to create TF output buffer');
	gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
	const outputByteLength = totalEdges * yearCount * 4 * Float32Array.BYTES_PER_ELEMENT;
	gl.bufferData(gl.ARRAY_BUFFER, outputByteLength, gl.DYNAMIC_DRAW);
	gl.bindBuffer(gl.ARRAY_BUFFER, null);

	gl.useProgram(program);
	const uRecords = gl.getUniformLocation(program, 'u_records');
	const uModeDenseIndexes = gl.getUniformLocation(program, 'u_modeDenseIndexes');
	const uYears = gl.getUniformLocation(program, 'u_years');
	const uModeAlphaTable = gl.getUniformLocation(program, 'u_modeAlphaTable');
	const uUniforms = gl.getUniformLocation(program, 'u_uniforms');
	const uTexSize = gl.getUniformLocation(program, 'u_texSize');
	const uPairwiseTable = gl.getUniformLocation(program, 'u_pairwiseTable');
	const uEdgePairIndexes = gl.getUniformLocation(program, 'u_edgePairIndexes');
	if (!uRecords || !uModeDenseIndexes || !uYears || !uModeAlphaTable || !uUniforms || !uTexSize || !uPairwiseTable || !uEdgePairIndexes) {
		throw new Error('WebGL2: missing fused edge-alpha-phase uniforms');
	}
	gl.uniform4f(uUniforms, totalEdges, yearCount, modeAlphaTable.denseModeCount, atlas.modes.terrestrialModeBits);
	gl.uniform4f(uTexSize, recordsTexWidth, recordsTexHeight, recordsTexWidth, recordsTexHeight);

	// Use manifest constants for texture units
	const C = WGL2_CONTRACTS.EDGE_ALPHA_PHASE; // reuse existing units for shared textures
	const textureBindings: WebGl2TextureSamplerBinding[] = [
		{ unit: 0, texture: recordsTexture, uniformLocation: uRecords },
		{ unit: 1, texture: modeDenseTexture, uniformLocation: uModeDenseIndexes },
		{ unit: 2, texture: yearsTexture, uniformLocation: uYears },
		{ unit: 3, texture: modeAlphaTexture, uniformLocation: uModeAlphaTable },
		{ unit: 4, texture: pairwiseTexture, uniformLocation: uPairwiseTable }, // new unit for pairwise table
		{ unit: 5, texture: edgePairIndexesTexture, uniformLocation: uEdgePairIndexes }, // new unit for edge pair indexes
	];
	bindWebGl2TextureSamplers(gl, textureBindings);

	const phaseValues = new Float32Array(yearCount * totalEdges * 2);

	const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
	const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
	const savedTransformFeedback = gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);

	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);

	gl.bindVertexArray(vertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, dummyBuffer);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

	gl.enable(gl.RASTERIZER_DISCARD);
	gl.beginTransformFeedback(gl.POINTS);
	gl.drawArrays(gl.POINTS, 0, totalEdges * yearCount);
	gl.endTransformFeedback();
	gl.disable(gl.RASTERIZER_DISCARD);

	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, savedTransformFeedback as WebGLTransformFeedback | null);
	gl.useProgram(savedProgram as WebGLProgram | null);
	gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);

	const outputData = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, outputBuffer, totalEdges * yearCount * 4);
	for (let i = 0; i < totalEdges * yearCount; i += 1) {
		phaseValues[i * 2] = outputData[i * 4];
		phaseValues[i * 2 + 1] = outputData[i * 4 + 1];
	}

	gl.deleteTransformFeedback(transformFeedback);
	gl.deleteBuffer(outputBuffer);
	gl.deleteBuffer(dummyBuffer);
	gl.deleteVertexArray(vertexArray);
	gl.deleteTexture(recordsTexture);
	gl.deleteTexture(modeDenseTexture);
	gl.deleteTexture(yearsTexture);
	gl.deleteTexture(modeAlphaTexture);
	gl.deleteTexture(pairwiseTexture);
	gl.deleteTexture(edgePairIndexesTexture);
	gl.deleteProgram(program);

	return assemblePhaseOutput(phaseValues, atlas, timeline);
}

export function disposeEdgeAlphaPhaseWebGl2Fused(_prepared: PreparedEdgeAlphaPhaseWebGl2Fused): void {
	// WebGL2 resources are released inside run(); nothing persistent to dispose.
}

// ── Backward-compatible one-shot wrappers ───────────────────────────────────

export async function extractEdgeAlphaPhaseWithWebGpu(
	engine: { _device: GPUDevice },
	inputs: EdgeAlphaPhaseInputs,
): Promise<EdgeAlphaPhaseOutput> {
	const device = (engine as { _device: GPUDevice })._device;
	const prepared = await prepareEdgeAlphaPhaseWebGpu(device);
	try {
		const result = await runEdgeAlphaPhaseWebGpu(device, prepared, inputs);
		if (!result.phase) throw new Error('extractEdgeAlphaPhaseWithWebGpu: expected phase data');
		return result.phase;
	} finally {
		disposeEdgeAlphaPhaseWebGpu(prepared);
	}
}

export function extractEdgeAlphaPhaseWithWebGl2(
	gl: WebGL2RenderingContext,
	inputs: EdgeAlphaPhaseInputs,
): EdgeAlphaPhaseOutput {
	const prepared = prepareEdgeAlphaPhaseWebGl2(gl);
	try {
		return runEdgeAlphaPhaseWebGl2(gl, prepared, inputs);
	} finally {
		disposeEdgeAlphaPhaseWebGl2(prepared);
	}
}