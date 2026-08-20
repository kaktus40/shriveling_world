// Browser-only: requires Vite ?raw imports for WGSL/GLSL shader sources.
import edgeAlphaPhaseWebGpuSource from '$lib/compute/kernels/edge-alpha-phase/webgpu.wgsl?raw';
import edgeAlphaPhaseWebGl2Source from '$lib/compute/kernels/edge-alpha-phase/webgl2.vert?raw';
import {
	unpackYearBegin,
	unpackYearEnd,
	type EdgeAlphaAtlas,
	type EdgeAlphaPhaseOutput,
} from '$lib/domain/precompute/edge-alpha-atlas';
import { buildModeAlphaTable, type ModeAlphaTable } from '$lib/domain/precompute/edge-alpha-phase';
import type { ScientificDatasetTimeline } from '$lib/domain/data';
import {
	composeWebGl2FragmentShaderSource,
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2FramebufferForTexture,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2Program,
	createWebGl2Texture2D,
	createWebGl2UintTexture2D,
	createWebGl2VertexArray,
	ensureWebGl2FloatRenderTargets,
	readBackWebGl2Float32TextureRG,
	WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
	bindWebGl2TextureSamplers,
	type WebGl2TextureSamplerBinding,
} from '$lib/compute/webgl2/pass-utils';
import { WGL2_CONTRACTS } from '$lib/compute/gpu/manifests/webgl2.manifest';
import { PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE } from '$lib/compute/shared';

const GPU_BUFFER_USAGE = { MAP_READ: 1, COPY_SRC: 4, COPY_DST: 8, STORAGE: 128 } as const;
const GPU_MAP_MODE_READ = 1;
const MAX_WEBGPU_WORKGROUPS_PER_DISPATCH = 65_535;

export interface EdgeAlphaPhaseInputs {
	readonly atlas: EdgeAlphaAtlas;
	readonly modeAlphaTable: ModeAlphaTable;
	readonly timeline: ScientificDatasetTimeline;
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
				const origin = ((edgePairIndexes[edgeIndex] ?? 0) / cityCount) | 0;
				allPerOriginCounts[yearIndex * cityCount + origin] += 1;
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
	const roadAlphaTable = new Float32Array(yearCount);

	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		const year = timeline.years[yearIndex] ?? 0;
		const base = yearOffsets[yearIndex];
		let cursor = base;
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			cityRanges[yearIndex * cityCount * 2 + cityIndex * 2] = cursor;
			cursor += allPerOriginCounts[yearIndex * cityCount + cityIndex];
		}
		const nextSlot = new Uint32Array(cityCount);
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			nextSlot[cityIndex] = cityRanges[yearIndex * cityCount * 2 + cityIndex * 2] ?? 0;
		}
		for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
			const yearsPacked = records[edgeIndex * 3 + 2] ?? 0;
			const [azimuth, alpha] = get(yearIndex, edgeIndex);
			if (unpackYearBegin(yearsPacked) <= year && year <= unpackYearEnd(yearsPacked) && alpha >= 0) {
				const origin = ((edgePairIndexes[edgeIndex] ?? 0) / cityCount) | 0;
				const slot = nextSlot[origin] ?? 0;
				edgeAzimuthRadians[slot] = azimuth;
				edgeAlphaRadians[slot] = alpha;
				edgeDestinationCityIndexes[slot] = records[edgeIndex * 3] ?? 0;
				edgeTransportModeCodes[slot] = atlas.modes.codeByDenseIndex[modeDenseIndexes[edgeIndex] ?? 0] ?? 0;
				nextSlot[origin] = slot + 1;
			}
		}
		const yearData = timeline.yearlyData.get(year);
		roadAlphaTable[yearIndex] = yearData?.roadAlpha ?? Math.PI / 2;
	}

	return {
		yearOffsets,
		cityRanges,
		edgeAzimuthRadians,
		edgeAlphaRadians,
		edgeDestinationCityIndexes,
		edgeTransportModeCodes,
		roadAlphaTable,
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

export async function runEdgeAlphaPhaseWebGpu(
	device: GPUDevice,
	prepared: PreparedEdgeAlphaPhase,
	inputs: EdgeAlphaPhaseInputs,
): Promise<EdgeAlphaPhaseOutput> {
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

	for (const buffer of [recordsBuffer, modeDenseBuffer, modeAlphaBuffer, yearsBuffer, uniformBuffer, outputBuffer]) {
		buffer.destroy();
	}

	return assemblePhaseOutput(result, atlas, timeline);
}

export function disposeEdgeAlphaPhaseWebGpu(_prepared: PreparedEdgeAlphaPhase): void {
	(_prepared.pipeline as { destroy?: () => void }).destroy?.();
	cachedReadbackBuffer?.destroy();
	cachedReadbackBuffer = null;
	cachedReadbackSize = 0;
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
	ensureWebGl2FloatRenderTargets(gl);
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

	const recordsTexture = createWebGl2UintTexture2D(gl, gl.RGBA32UI, gl.RGBA_INTEGER, totalEdges, 1, recordsPadded);
	const modeDenseTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, totalEdges, 1, modeDense);
	const yearsTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, yearCount, 1, years);

	const alphaW = modeAlphaTable.denseModeCount;
	const alphaH = yearCount;
	const modeAlphaDataUint = new Uint32Array(alphaW * alphaH);
	for (let i = 0; i < alphaW * alphaH; i += 1) {
		modeAlphaDataUint[i] = new Uint32Array(new Float32Array([modeAlphaTable.table[i]]).buffer)[0];
	}
	const modeAlphaTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, alphaW, alphaH, modeAlphaDataUint);

	const maxTexSize: number = gl.getParameter(gl.MAX_TEXTURE_SIZE);
	const tileWidth = Math.min(totalEdges, maxTexSize);
	const tileCount = Math.ceil(totalEdges / tileWidth);

	const fragSrc = composeWebGl2FragmentShaderSource(edgeAlphaPhaseWebGl2Source);
	const vertSrc = composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE);
	const program = createWebGl2Program(gl, vertSrc, fragSrc);

	const quadBuffer = createWebGl2FullscreenQuadBuffer(gl);
	const vertexArray = createWebGl2VertexArray(gl);

	gl.useProgram(program);
	const uRecords = gl.getUniformLocation(program, 'u_records');
	const uModeDenseIndexes = gl.getUniformLocation(program, 'u_modeDenseIndexes');
	const uYears = gl.getUniformLocation(program, 'u_years');
	const uModeAlphaTable = gl.getUniformLocation(program, 'u_modeAlphaTable');
	const uUniforms = gl.getUniformLocation(program, 'u_uniforms');
	const uTile = gl.getUniformLocation(program, 'u_tile');
	if (!uRecords || !uModeDenseIndexes || !uYears || !uModeAlphaTable || !uUniforms || !uTile) {
		throw new Error('WebGL2: missing edge-alpha-phase uniforms');
	}
	gl.uniform4f(uUniforms, totalEdges, yearCount, modeAlphaTable.denseModeCount, atlas.modes.terrestrialModeBits);

	const C = WGL2_CONTRACTS.EDGE_ALPHA_PHASE;
	const textureBindings: WebGl2TextureSamplerBinding[] = [
		{ unit: C.records_unit, texture: recordsTexture, uniformLocation: uRecords },
		{ unit: C.mode_dense_indexes_unit, texture: modeDenseTexture, uniformLocation: uModeDenseIndexes },
		{ unit: C.years_unit, texture: yearsTexture, uniformLocation: uYears },
		{ unit: C.mode_alpha_table_unit, texture: modeAlphaTexture, uniformLocation: uModeAlphaTable },
	];
	bindWebGl2TextureSamplers(gl, textureBindings);

	const phaseValues = new Float32Array(yearCount * totalEdges * 2);

	for (let tileIndex = 0; tileIndex < tileCount; tileIndex += 1) {
		const tileOffset = tileIndex * tileWidth;
		const currentTileWidth = Math.min(tileWidth, totalEdges - tileOffset);

		const outputTexture = createWebGl2Texture2D(gl, gl.RG32F, currentTileWidth, yearCount, gl.RG, gl.FLOAT, null as unknown as Float32Array);
		const outputFramebuffer = createWebGl2FramebufferForTexture(gl, outputTexture);

		gl.uniform4f(uTile, tileOffset, currentTileWidth, 0, 0);
		gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
		gl.viewport(0, 0, currentTileWidth, yearCount);
		gl.bindVertexArray(vertexArray);
		gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.bindVertexArray(null);

		const outputData = readBackWebGl2Float32TextureRG(gl, outputFramebuffer, 0, currentTileWidth, yearCount);

		for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
			const dstBase = (yearIndex * totalEdges + tileOffset) * 2;
			const srcBase = yearIndex * currentTileWidth * 2;
			for (let x = 0; x < currentTileWidth; x += 1) {
				phaseValues[dstBase + x * 2] = outputData[srcBase + x * 2];
				phaseValues[dstBase + x * 2 + 1] = outputData[srcBase + x * 2 + 1];
			}
		}

		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.deleteTexture(outputTexture);
		gl.deleteFramebuffer(outputFramebuffer);
	}

	gl.deleteTexture(recordsTexture);
	gl.deleteTexture(modeDenseTexture);
	gl.deleteTexture(yearsTexture);
	gl.deleteTexture(modeAlphaTexture);
	gl.deleteProgram(program);
	gl.deleteBuffer(quadBuffer);
	gl.deleteVertexArray(vertexArray);

	return assemblePhaseOutput(phaseValues, atlas, timeline);
}

export function disposeEdgeAlphaPhaseWebGl2(_prepared: PreparedEdgeAlphaPhaseWebGl2): void {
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
		return await runEdgeAlphaPhaseWebGpu(device, prepared, inputs);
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