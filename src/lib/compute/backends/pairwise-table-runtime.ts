// Browser-only: requires Vite ?raw imports for WGSL/GLSL shader sources.
import pairwiseTableWebGpuShaderSource from '$lib/compute/kernels/pairwise-table/webgpu.wgsl?raw';
import pairwiseTableWebGl2FragmentSource from '$lib/compute/kernels/pairwise-table/webgl2.vert?raw';
import type { PreparedDataset } from '$lib/domain/dataset';
import {
	AZIMUTH_CELL_COUNT,
	buildModeDenseIndexTable,
} from '$lib/domain/topology';
import {
	composeWebGl2FragmentShaderSource,
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2FloatTexture2D,
	createWebGl2FramebufferForTexture,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2Program,
	createWebGl2Texture2D,
	createWebGl2VertexArray,
	ensureWebGl2FloatRenderTargets,
	readBackWebGl2Float32TextureRG,
	WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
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

// ── WebGL2 prepare/run pattern ──────────────────────────────────────────────

export interface PreparedPairwiseTableWebGl2 {
	readonly _brand?: 'pairwise-table-webgl2';
}

export function preparePairwiseTableWebGl2(_gl: WebGL2RenderingContext): PreparedPairwiseTableWebGl2 {
	return {};
}

export function runPairwiseTableWebGl2(
	gl: WebGL2RenderingContext,
	_prepared: PreparedPairwiseTableWebGl2,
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

	const pairTexture = createWebGl2Texture2D(gl, gl.RG32F, cityCount, cityCount, gl.RG, gl.FLOAT, null as unknown as Float32Array);
	const pairFramebuffer = createWebGl2FramebufferForTexture(gl, pairTexture);
	const program = createWebGl2Program(
		gl,
		composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE),
		composeWebGl2FragmentShaderSource(pairwiseTableWebGl2FragmentSource),
	);
	const quadBuffer = createWebGl2FullscreenQuadBuffer(gl);
	const vertexArray = createWebGl2VertexArray(gl);

	gl.useProgram(program);
	const loc = {
		u_uniforms: gl.getUniformLocation(program, 'u_uniforms'),
		u_cityLonLat: gl.getUniformLocation(program, 'u_cityLonLat'),
	};
	if (!loc.u_uniforms || !loc.u_cityLonLat) throw new Error('WebGL2: missing pairwise-table uniforms');
	gl.uniform4f(loc.u_uniforms, cityCount, AZIMUTH_CELL_COUNT, cityCount, 0);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, cityLonLatTexture);
	gl.uniform1i(loc.u_cityLonLat, 0);
	gl.bindFramebuffer(gl.FRAMEBUFFER, pairFramebuffer);
	gl.viewport(0, 0, cityCount, cityCount);
	gl.bindVertexArray(vertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	gl.drawArrays(gl.TRIANGLES, 0, 6);
	gl.bindVertexArray(null);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);

	const pairData = readBackWebGl2Float32TextureRG(gl, pairFramebuffer, 0, cityCount, cityCount);
	const azimuthBits = new Uint32Array(pairCount);
	const distanceRadians = new Float32Array(pairCount);
	for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
		const originIndex = Math.floor(pairIndex / cityCount);
		const destinationIndex = pairIndex % cityCount;
		const texelIndex = originIndex * cityCount + destinationIndex;
		distanceRadians[pairIndex] = pairData[texelIndex * 2] ?? 0;
		azimuthBits[pairIndex] = Math.round(pairData[texelIndex * 2 + 1] ?? 0);
	}

	gl.deleteTexture(pairTexture);
	gl.deleteTexture(cityLonLatTexture);
	gl.deleteFramebuffer(pairFramebuffer);
	gl.deleteProgram(program);
	gl.deleteBuffer(quadBuffer);
	gl.deleteVertexArray(vertexArray);

	return { azimuthBits, distanceRadians };
}

export function disposePairwiseTableWebGl2(_prepared: PreparedPairwiseTableWebGl2): void {
	// WebGL2 resources are released inside run(); nothing persistent to dispose.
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