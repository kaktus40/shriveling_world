// Browser-only: requires Vite ?raw imports for WGSL/GLSL shader sources.
import atlasExtractionWebGpuSource from '$lib/compute/kernels/atlas-extraction/webgpu.wgsl?raw';
import atlasExtractionWebGl2Source from '$lib/compute/kernels/atlas-extraction/webgl2.vert?raw';
import {
	composeWebGl2FragmentShaderSource,
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2FloatTexture2D,
	createWebGl2FramebufferForTexture,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2Program,
	createWebGl2Texture2D,
	createWebGl2UintTexture2D,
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

export interface AtlasExtractionPayload {
	readonly azimuthBits: Uint32Array;
	readonly distanceRadians: Float32Array;
	readonly edgePairIndexes: Uint32Array;
	readonly totalEdges: number;
	readonly cityCount: number;
}

export interface AtlasExtractionResult {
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
	const readback = device.createBuffer({ label: 'atlas-extraction-readback', size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.destroy();
	return result;
}

// ── WebGPU prepare/run pattern ──────────────────────────────────────────────

export interface PreparedAtlasExtraction {
	readonly pipeline: GPUComputePipeline;
	readonly bindGroupLayout: GPUBindGroupLayout;
}

export async function prepareAtlasExtractionWebGpu(device: GPUDevice): Promise<PreparedAtlasExtraction> {
	const shaderModule = device.createShaderModule({ label: 'atlas-extraction-webgpu', code: atlasExtractionWebGpuSource });
	const pipeline = await device.createComputePipelineAsync({ label: 'atlas-extraction-webgpu', layout: 'auto', compute: { module: shaderModule, entryPoint: 'main' } });
	const bindGroupLayout = pipeline.getBindGroupLayout(0);
	return { pipeline, bindGroupLayout };
}

export async function runAtlasExtractionWebGpu(
	device: GPUDevice,
	prepared: PreparedAtlasExtraction,
	payload: AtlasExtractionPayload,
): Promise<AtlasExtractionResult> {
	const { azimuthBits, distanceRadians, edgePairIndexes, totalEdges, cityCount } = payload;

	const pairCount = cityCount * cityCount;
	const pairWords = new Uint32Array(pairCount * 2);
	for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
		pairWords[pairIndex * 2] = azimuthBits[pairIndex] ?? 0;
		const distanceView = new Float32Array([distanceRadians[pairIndex] ?? 0]);
		pairWords[pairIndex * 2 + 1] = new Uint32Array(distanceView.buffer)[0];
	}

	const pairTableBuffer = createBuffer(device, 'atlas-extraction-pair-table', pairWords, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const pairIndexBuffer = createBuffer(device, 'atlas-extraction-pair-indexes', edgePairIndexes, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const uniformBuffer = createBuffer(device, 'atlas-extraction-uniforms', new Uint32Array([cityCount, totalEdges, 0, 0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const outputBuffer = createEmptyBuffer(device, 'atlas-extraction-output', totalEdges * 8);

	const bindGroup = device.createBindGroup({
		label: 'atlas-extraction-webgpu',
		layout: prepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: pairTableBuffer } },
			{ binding: 1, resource: { buffer: pairIndexBuffer } },
			{ binding: 2, resource: { buffer: uniformBuffer } },
			{ binding: 3, resource: { buffer: outputBuffer } },
		],
	});

	const totalWorkgroups = Math.ceil(totalEdges / PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE);
	const dispatchX = Math.min(totalWorkgroups, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH);
	const dispatchY = Math.ceil(totalWorkgroups / dispatchX);
	const dispatchStride = dispatchX * PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE;
	device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([cityCount, totalEdges, dispatchStride, 0]));

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'atlas-extraction-webgpu' });
	pass.setPipeline(prepared.pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchX, dispatchY, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	const outputBytes = await readBuffer(device, outputBuffer, totalEdges * 8);
	const outputWords = new Uint32Array(outputBytes);
	const outputAzimuthBits = new Uint32Array(totalEdges);
	const outputDistanceRadians = new Float32Array(totalEdges);
	const distanceWords = new Uint32Array(totalEdges);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		outputAzimuthBits[edgeIndex] = outputWords[edgeIndex * 2] ?? 0;
		distanceWords[edgeIndex] = outputWords[edgeIndex * 2 + 1] ?? 0;
	}
	outputDistanceRadians.set(new Float32Array(distanceWords.buffer));

	for (const buffer of [pairTableBuffer, pairIndexBuffer, uniformBuffer, outputBuffer]) {
		buffer.destroy();
	}

	return { azimuthBits: outputAzimuthBits, distanceRadians: outputDistanceRadians };
}

export function disposeAtlasExtractionWebGpu(_prepared: PreparedAtlasExtraction): void {
	(_prepared.pipeline as { destroy?: () => void }).destroy?.();
}

// ── WebGPU: GPU-resident table variant (production chain) ───────────────────

export interface AtlasExtractionFromGpuTableInput {
	/** GPU-resident pairwise table buffer (array<vec2<u32>>: x=azimuthBits, y=bitcast distance). */
	readonly pairTableBuffer: GPUBuffer;
	/** CPU array of edge pair indexes (origin * cityCount + destination) per edge. */
	readonly edgePairIndexes: Uint32Array;
	readonly totalEdges: number;
	readonly cityCount: number;
}

export async function runAtlasExtractionFromGpuTable(
	device: GPUDevice,
	prepared: PreparedAtlasExtraction,
	input: AtlasExtractionFromGpuTableInput,
): Promise<AtlasExtractionResult> {
	const { pairTableBuffer, edgePairIndexes, totalEdges, cityCount } = input;

	const pairIndexBuffer = createBuffer(device, 'atlas-extraction-pair-indexes', edgePairIndexes, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const uniformBuffer = createBuffer(device, 'atlas-extraction-uniforms', new Uint32Array([cityCount, totalEdges, 0, 0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const outputBuffer = createEmptyBuffer(device, 'atlas-extraction-output', totalEdges * 8);

	const bindGroup = device.createBindGroup({
		label: 'atlas-extraction-from-gpu-table',
		layout: prepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: pairTableBuffer } },
			{ binding: 1, resource: { buffer: pairIndexBuffer } },
			{ binding: 2, resource: { buffer: uniformBuffer } },
			{ binding: 3, resource: { buffer: outputBuffer } },
		],
	});

	const totalWorkgroups = Math.ceil(totalEdges / PAIRWISE_TABLE_WEBGPU_WORKGROUP_SIZE);
	const dispatchX = Math.min(totalWorkgroups, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH);
	const dispatchY = Math.ceil(totalWorkgroups / dispatchX);
	device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([cityCount, totalEdges, 0, 0]));

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'atlas-extraction-from-gpu-table' });
	pass.setPipeline(prepared.pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchX, dispatchY, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	const outputBytes = await readBuffer(device, outputBuffer, totalEdges * 8);
	const outputWords = new Uint32Array(outputBytes);
	const outputAzimuthBits = new Uint32Array(totalEdges);
	const outputDistanceRadians = new Float32Array(totalEdges);
	const distanceWords = new Uint32Array(totalEdges);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		outputAzimuthBits[edgeIndex] = outputWords[edgeIndex * 2] ?? 0;
		distanceWords[edgeIndex] = outputWords[edgeIndex * 2 + 1] ?? 0;
	}
	outputDistanceRadians.set(new Float32Array(distanceWords.buffer));

	for (const buffer of [pairIndexBuffer, uniformBuffer, outputBuffer]) {
		buffer.destroy();
	}

	return { azimuthBits: outputAzimuthBits, distanceRadians: outputDistanceRadians };
}

// ── WebGL2 prepare/run pattern ──────────────────────────────────────────────

export interface PreparedAtlasExtractionWebGl2 {
	readonly _brand?: 'atlas-extraction-webgl2';
}

export function prepareAtlasExtractionWebGl2(_gl: WebGL2RenderingContext): PreparedAtlasExtractionWebGl2 {
	return {};
}

export function runAtlasExtractionWebGl2(
	gl: WebGL2RenderingContext,
	_prepared: PreparedAtlasExtractionWebGl2,
	payload: AtlasExtractionPayload,
): AtlasExtractionResult {
	ensureWebGl2FloatRenderTargets(gl);
	const { azimuthBits, distanceRadians, edgePairIndexes, totalEdges, cityCount } = payload;

	const pairCount = cityCount * cityCount;
	const pairData = new Float32Array(pairCount * 2);
	for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
		pairData[pairIndex * 2] = distanceRadians[pairIndex] ?? 0;
		pairData[pairIndex * 2 + 1] = azimuthBits[pairIndex] ?? 0;
	}
	const pairTableTexture = createWebGl2Texture2D(gl, gl.RG32F, cityCount, cityCount, gl.RG, gl.FLOAT, pairData);

	const edgeSquare = Math.max(1, Math.ceil(Math.sqrt(totalEdges)));
	const edgeData = new Uint32Array(edgeSquare * edgeSquare);
	edgeData.set(edgePairIndexes.subarray(0, totalEdges));
	const edgePairIndexesTexture = createWebGl2UintTexture2D(gl, gl.R32UI, gl.RED_INTEGER, edgeSquare, edgeSquare, edgeData);

	const outputTexture = createWebGl2Texture2D(gl, gl.RG32F, edgeSquare, edgeSquare, gl.RG, gl.FLOAT, null as unknown as Float32Array);
	const outputFramebuffer = createWebGl2FramebufferForTexture(gl, outputTexture);

	const program = createWebGl2Program(
		gl,
		composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE),
		composeWebGl2FragmentShaderSource(atlasExtractionWebGl2Source),
	);
	const quadBuffer = createWebGl2FullscreenQuadBuffer(gl);
	const vertexArray = createWebGl2VertexArray(gl);

	gl.useProgram(program);
	const uPairTable = gl.getUniformLocation(program, 'u_pairTable');
	const uEdgePairIndexes = gl.getUniformLocation(program, 'u_edgePairIndexes');
	const uUniforms = gl.getUniformLocation(program, 'u_uniforms');
	if (!uPairTable || !uEdgePairIndexes || !uUniforms) {
		throw new Error('WebGL2: missing atlas-extraction uniforms');
	}
	gl.uniform4f(uUniforms, edgeSquare, totalEdges, cityCount, 0);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, pairTableTexture);
	gl.uniform1i(uPairTable, 0);
	gl.activeTexture(gl.TEXTURE1);
	gl.bindTexture(gl.TEXTURE_2D, edgePairIndexesTexture);
	gl.uniform1i(uEdgePairIndexes, 1);
	gl.bindFramebuffer(gl.FRAMEBUFFER, outputFramebuffer);
	gl.viewport(0, 0, edgeSquare, edgeSquare);
	gl.bindVertexArray(vertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	gl.drawArrays(gl.TRIANGLES, 0, 6);
	gl.bindVertexArray(null);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);

	const outputData = readBackWebGl2Float32TextureRG(gl, outputFramebuffer, 0, edgeSquare, edgeSquare);
	const outputAzimuthBits = new Uint32Array(totalEdges);
	const outputDistanceRadians = new Float32Array(totalEdges);
	for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
		const texelIndex = edgeIndex;
		outputDistanceRadians[edgeIndex] = outputData[texelIndex * 2] ?? 0;
		outputAzimuthBits[edgeIndex] = Math.round(outputData[texelIndex * 2 + 1] ?? 0);
	}

	gl.deleteTexture(pairTableTexture);
	gl.deleteTexture(edgePairIndexesTexture);
	gl.deleteTexture(outputTexture);
	gl.deleteFramebuffer(outputFramebuffer);
	gl.deleteProgram(program);
	gl.deleteBuffer(quadBuffer);
	gl.deleteVertexArray(vertexArray);

	return { azimuthBits: outputAzimuthBits, distanceRadians: outputDistanceRadians };
}

export function disposeAtlasExtractionWebGl2(_prepared: PreparedAtlasExtractionWebGl2): void {
	// WebGL2 resources are released inside run(); nothing persistent to dispose.
}

// ── Backward-compatible one-shot wrappers ───────────────────────────────────

export async function extractAtlasWithWebGpu(
	engine: { _device: GPUDevice },
	payload: AtlasExtractionPayload,
): Promise<AtlasExtractionResult> {
	const device = (engine as { _device: GPUDevice })._device;
	const prepared = await prepareAtlasExtractionWebGpu(device);
	try {
		return await runAtlasExtractionWebGpu(device, prepared, payload);
	} finally {
		disposeAtlasExtractionWebGpu(prepared);
	}
}

export function extractAtlasWithWebGl2(
	gl: WebGL2RenderingContext,
	payload: AtlasExtractionPayload,
): AtlasExtractionResult {
	const prepared = prepareAtlasExtractionWebGl2(gl);
	try {
		return runAtlasExtractionWebGl2(gl, prepared, payload);
	} finally {
		disposeAtlasExtractionWebGl2(prepared);
	}
}