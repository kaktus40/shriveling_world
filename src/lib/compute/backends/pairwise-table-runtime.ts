// Browser-only: requires Vite ?raw imports for WGSL/GLSL shader sources.
import pairwiseTableWebGpuShaderSource from '$lib/compute/kernels/pairwise-table/webgpu.wgsl?raw';
import pairwiseTableWebGl2TfVertexSource from '$lib/compute/kernels/pairwise-table/webgl2-tf.vert?raw';
import type { PreparedDataset } from '$lib/domain/dataset';
import {
	AZIMUTH_CELL_COUNT,
	buildModeDenseIndexTable,
} from '$lib/domain/topology';
import {
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2FloatTexture2D,
	createWebGl2Program,
	ensureWebGl2FloatRenderTargets,
	readBackWebGl2Float32Buffer,
	stripWebGl2VersionDirective,
} from '$lib/compute/webgl2/pass-utils';
import { PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE } from '$lib/compute/shared';

const GPU_BUFFER_USAGE = {
	MAP_READ: 1,
	COPY_SRC: 4,
	COPY_DST: 8,
	STORAGE: 128,
} as const;
const GPU_MAP_MODE_READ = 1;
const MAX_WEBGPU_WORKGROUPS_PER_DISPATCH = 65_535;

/** Pairwise table payload: per-pair azimuthBits (u32) and distance radians (f32). */
export interface PairwiseTablePayload {
	readonly azimuthBits: Uint32Array;
	readonly distanceRadians: Float32Array;
}

function createBuffer(device: GPUDevice, label: string, data: ArrayBuffer | ArrayBufferView<ArrayBufferLike>, usage: GPUBufferUsageFlags): GPUBuffer {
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
	const readback = device.createBuffer({ label: 'pairwise-table-readback', size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.destroy();
	return result;
}

function buildCityLonLat(preparedDataset: PreparedDataset): Float32Array {
	const cityCount = preparedDataset.cities.length;
	const cityLonLat = new Float32Array(cityCount * 2);
	for (const city of preparedDataset.cities) {
		cityLonLat[city.cityIndex * 2] = city.longitudeRadians;
		cityLonLat[city.cityIndex * 2 + 1] = city.latitudeRadians;
	}
	return cityLonLat;
}

// ── WebGPU prepare/run pattern ──────────────────────────────────────────────

export interface PreparedPairwiseTable {
	readonly pipeline: GPUComputePipeline;
	readonly bindGroupLayout: GPUBindGroupLayout;
}

export async function preparePairwiseTableWebGpu(device: GPUDevice): Promise<PreparedPairwiseTable> {
	const shaderModule = device.createShaderModule({ label: 'pairwise-table-webgpu', code: pairwiseTableWebGpuShaderSource });
	const pipeline = await device.createComputePipelineAsync({ label: 'pairwise-table-webgpu', layout: 'auto', compute: { module: shaderModule, entryPoint: 'main' } });
	const bindGroupLayout = pipeline.getBindGroupLayout(0);
	return { pipeline, bindGroupLayout };
}

export async function runPairwiseTableWebGpu(
	device: GPUDevice,
	prepared: PreparedPairwiseTable,
	preparedDataset: PreparedDataset,
): Promise<PairwiseTablePayload> {
	const cityCount = preparedDataset.cities.length;
	const pairCount = cityCount * cityCount;

	const cityLonLatBuffer = createBuffer(device, 'pairwise-table-city-lon-lat', buildCityLonLat(preparedDataset), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const uniformBuffer = createBuffer(device, 'pairwise-table-uniforms', new Uint32Array([cityCount, AZIMUTH_CELL_COUNT, 0, 0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const pairTableBuffer = createEmptyBuffer(device, 'pairwise-table-pairs', pairCount * 8);
	const bindGroup = device.createBindGroup({
		label: 'pairwise-table-webgpu',
		layout: prepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: cityLonLatBuffer } },
			{ binding: 1, resource: { buffer: uniformBuffer } },
			{ binding: 2, resource: { buffer: pairTableBuffer } },
		],
	});

	const totalWorkgroups = Math.ceil(pairCount / PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE);
	const dispatchX = Math.min(totalWorkgroups, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH);
	const dispatchY = Math.ceil(totalWorkgroups / dispatchX);
	const dispatchStride = dispatchX * PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE;
	device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([cityCount, AZIMUTH_CELL_COUNT, dispatchStride, 0]));

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'pairwise-table-webgpu' });
	pass.setPipeline(prepared.pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchX, dispatchY, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	const pairBytes = await readBuffer(device, pairTableBuffer, pairCount * 8);
	const pairWords = new Uint32Array(pairBytes);
	const azimuthBits = new Uint32Array(pairCount);
	const distanceRadians = new Float32Array(pairCount);
	const distanceWords = new Uint32Array(pairCount);
	for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
		azimuthBits[pairIndex] = pairWords[pairIndex * 2] ?? 0;
		distanceWords[pairIndex] = pairWords[pairIndex * 2 + 1] ?? 0;
	}
	distanceRadians.set(new Float32Array(distanceWords.buffer));

	for (const buffer of [cityLonLatBuffer, uniformBuffer, pairTableBuffer]) {
		buffer.destroy();
	}

	return { azimuthBits, distanceRadians };
}

export function disposePairwiseTableWebGpu(_prepared: PreparedPairwiseTable): void {
	(_prepared.pipeline as { destroy?: () => void }).destroy?.();
}

export interface PairwiseGpuBufferWebGpu {
	readonly buffer: GPUBuffer;
	readonly cityCount: number;
	readonly pairCount: number;
}

export async function readbackPairwiseTableGpuBuffer(
	device: GPUDevice,
	gpuBuffer: PairwiseGpuBufferWebGpu,
): Promise<PairwiseTablePayload> {
	const pairBytes = await readBuffer(device, gpuBuffer.buffer, gpuBuffer.pairCount * 8);
	const pairWords = new Uint32Array(pairBytes);
	const azimuthBits = new Uint32Array(gpuBuffer.pairCount);
	const distanceRadians = new Float32Array(gpuBuffer.pairCount);
	const distanceWords = new Uint32Array(gpuBuffer.pairCount);
	for (let pairIndex = 0; pairIndex < gpuBuffer.pairCount; pairIndex += 1) {
		azimuthBits[pairIndex] = pairWords[pairIndex * 2] ?? 0;
		distanceWords[pairIndex] = pairWords[pairIndex * 2 + 1] ?? 0;
	}
	distanceRadians.set(new Float32Array(distanceWords.buffer));
	return { azimuthBits, distanceRadians };
}

export async function runPairwiseTableWebGpuGpuResident(
	device: GPUDevice,
	prepared: PreparedPairwiseTable,
	preparedDataset: PreparedDataset,
): Promise<PairwiseGpuBufferWebGpu> {
	const cityCount = preparedDataset.cities.length;
	const pairCount = cityCount * cityCount;

	const cityLonLatBuffer = createBuffer(device, 'pairwise-table-city-lon-lat', buildCityLonLat(preparedDataset), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const uniformBuffer = createBuffer(device, 'pairwise-table-uniforms', new Uint32Array([cityCount, AZIMUTH_CELL_COUNT, 0, 0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const pairTableBuffer = createEmptyBuffer(device, 'pairwise-table-pairs-gpu-resident', pairCount * 8);
	const bindGroup = device.createBindGroup({
		label: 'pairwise-table-webgpu-gpu-resident',
		layout: prepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: cityLonLatBuffer } },
			{ binding: 1, resource: { buffer: uniformBuffer } },
			{ binding: 2, resource: { buffer: pairTableBuffer } },
		],
	});

	const totalWorkgroups = Math.ceil(pairCount / PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE);
	const dispatchX = Math.min(totalWorkgroups, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH);
	const dispatchY = Math.ceil(totalWorkgroups / dispatchX);
	const dispatchStride = dispatchX * PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE;
	device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([cityCount, AZIMUTH_CELL_COUNT, dispatchStride, 0]));

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'pairwise-table-webgpu-gpu-resident' });
	pass.setPipeline(prepared.pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchX, dispatchY, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	cityLonLatBuffer.destroy();
	uniformBuffer.destroy();

	return { buffer: pairTableBuffer, cityCount, pairCount };
}

const TF_MINIMAL_FRAGMENT = `#version 300 es\nprecision highp float;\nvoid main() { discard; }`;

// ── WebGL2 prepare/run pattern ──────────────────────────────────────────────

export interface PreparedPairwiseTableWebGl2 {
	readonly program: WebGLProgram;
	readonly cityLonLatLocation: WebGLUniformLocation;
	readonly uniformsLocation: WebGLUniformLocation;
}

export function preparePairwiseTableWebGl2(gl: WebGL2RenderingContext): PreparedPairwiseTableWebGl2 {
	const program = createWebGl2Program(
		gl,
		composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(pairwiseTableWebGl2TfVertexSource)),
		TF_MINIMAL_FRAGMENT,
		['outPair'],
	);
	const cityLonLatLocation = gl.getUniformLocation(program, 'u_cityLonLat');
	const uniformsLocation = gl.getUniformLocation(program, 'u_uniforms');
	if (!cityLonLatLocation || !uniformsLocation) throw new Error('WebGL2: missing pairwise-table TF uniforms');
	return { program, cityLonLatLocation, uniformsLocation };
}

export function runPairwiseTableWebGl2(
	gl: WebGL2RenderingContext,
	prepared: PreparedPairwiseTableWebGl2,
	preparedDataset: PreparedDataset,
): PairwiseTablePayload {
	ensureWebGl2FloatRenderTargets(gl);
	const cityCount = preparedDataset.cities.length;
	const pairCount = cityCount * cityCount;

	const cityLonLat = new Float32Array(cityCount * 4);
	for (const city of preparedDataset.cities) {
		cityLonLat[city.cityIndex * 4 + 0] = city.longitudeRadians;
		cityLonLat[city.cityIndex * 4 + 1] = city.latitudeRadians;
	}
	const cityLonLatTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, cityCount, 1, cityLonLat);

	// TF-based pairwise table: writes to a buffer (not FBO texture) — avoids the
	// 190 MB cityCount×cityCount RGBA32F texture that causes context loss on iGPU.
	const outputBuffer = gl.createBuffer();
	if (!outputBuffer) throw new Error('WebGL2: failed to create pairwise table buffer');
	gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, pairCount * 8, gl.STATIC_DRAW);
	gl.bindBuffer(gl.ARRAY_BUFFER, null);

	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) throw new Error('WebGL2: failed to create pairwise TF');
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);

	gl.bindVertexArray(null);
	gl.useProgram(prepared.program);
	gl.uniform4f(prepared.uniformsLocation, cityCount, AZIMUTH_CELL_COUNT, 0, 0);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, cityLonLatTexture);
	gl.uniform1i(prepared.cityLonLatLocation, 0);

	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
	gl.enable(gl.RASTERIZER_DISCARD);
	gl.beginTransformFeedback(gl.POINTS);
	gl.drawArrays(gl.POINTS, 0, pairCount);
	gl.endTransformFeedback();
	gl.disable(gl.RASTERIZER_DISCARD);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);

	const pairData = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, outputBuffer, pairCount * 2);
	const azimuthBits = new Uint32Array(pairCount);
	const distanceRadians = new Float32Array(pairCount);
	for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
		azimuthBits[pairIndex] = Math.round(pairData[pairIndex * 2 + 1] ?? 0);
		distanceRadians[pairIndex] = pairData[pairIndex * 2] ?? 0;
	}

	gl.deleteBuffer(outputBuffer);
	gl.deleteTexture(cityLonLatTexture);
	gl.deleteTransformFeedback(transformFeedback);
	gl.deleteProgram(prepared.program);

	return { azimuthBits, distanceRadians };
}

export function disposePairwiseTableWebGl2(prepared: PreparedPairwiseTableWebGl2): void {
	// WebGL2 resources are released inside run(); nothing persistent to dispose.
}

export interface PairwiseGpuBufferWebGl2 {
	readonly buffer: WebGLBuffer;
	readonly cityCount: number;
	readonly pairCount: number;
}

export function runPairwiseTableWebGl2GpuResident(
	gl: WebGL2RenderingContext,
	prepared: PreparedPairwiseTableWebGl2,
	preparedDataset: PreparedDataset,
): PairwiseGpuBufferWebGl2 {
	ensureWebGl2FloatRenderTargets(gl);
	const cityCount = preparedDataset.cities.length;
	const pairCount = cityCount * cityCount;

	const cityLonLat = new Float32Array(cityCount * 4);
	for (const city of preparedDataset.cities) {
		cityLonLat[city.cityIndex * 4 + 0] = city.longitudeRadians;
		cityLonLat[city.cityIndex * 4 + 1] = city.latitudeRadians;
	}
	const cityLonLatTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, cityCount, 1, cityLonLat);

	const outputBuffer = gl.createBuffer();
	if (!outputBuffer) throw new Error('WebGL2: failed to create pairwise table buffer');
	gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, pairCount * 8, gl.STATIC_DRAW);
	gl.bindBuffer(gl.ARRAY_BUFFER, null);

	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) throw new Error('WebGL2: failed to create pairwise TF');
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);

	gl.bindVertexArray(null);
	gl.useProgram(prepared.program);
	gl.uniform4f(prepared.uniformsLocation, cityCount, AZIMUTH_CELL_COUNT, 0, 0);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, cityLonLatTexture);
	gl.uniform1i(prepared.cityLonLatLocation, 0);

	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
	gl.enable(gl.RASTERIZER_DISCARD);
	gl.beginTransformFeedback(gl.POINTS);
	gl.drawArrays(gl.POINTS, 0, pairCount);
	gl.endTransformFeedback();
	gl.disable(gl.RASTERIZER_DISCARD);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);

	gl.deleteTexture(cityLonLatTexture);
	gl.deleteTransformFeedback(transformFeedback);

	return { buffer: outputBuffer, cityCount, pairCount };
}

// ── Backward-compatible one-shot wrappers (used by tests) ───────────────────

export async function computePairwiseTableWithWebGpu(
	engine: { _device: GPUDevice },
	preparedDataset: PreparedDataset,
): Promise<PairwiseTablePayload> {
	const device = (engine as { _device: GPUDevice })._device;
	const prepared = await preparePairwiseTableWebGpu(device);
	try {
		return await runPairwiseTableWebGpu(device, prepared, preparedDataset);
	} finally {
		disposePairwiseTableWebGpu(prepared);
	}
}

export function computePairwiseTableWithWebGl2(
	gl: WebGL2RenderingContext,
	preparedDataset: PreparedDataset,
): PairwiseTablePayload {
	const prepared = preparePairwiseTableWebGl2(gl);
	try {
		return runPairwiseTableWebGl2(gl, prepared, preparedDataset);
	} finally {
		disposePairwiseTableWebGl2(prepared);
	}
}

export function buildPairwiseTableModes(preparedDataset: PreparedDataset & { scientificDataset?: import('$lib/domain/dataset').MergedScientificDataset }): import('$lib/domain/topology').ModeDenseIndexTable {
	const dataset = preparedDataset.scientificDataset;
	if (!dataset) {
		return { denseIndexByCode: new Map(), codeByDenseIndex: [], modeCount: 0, terrestrialModeBits: 0 };
	}
	return buildModeDenseIndexTable(dataset);
}