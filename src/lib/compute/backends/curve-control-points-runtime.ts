// Browser-only: requires Vite ?raw imports for WGSL/GLSL shader sources.
import curveControlPointsWebGpuShaderSource from '$lib/compute/kernels/curve-control-points/webgpu.wgsl?raw';
import curveControlPointsWebGl2TfVertexSource from '$lib/compute/kernels/curve-control-points/webgl2-tf.vert?raw';
import heightKernelWebGpuShaderSource from '$lib/compute/kernels/curve-control-points/height-kernel/webgpu.wgsl?raw';
import {
	CURVE_CONTROL_POINTS_WEBGPU_WORKGROUP_SIZE,
	EARTH_RADIUS_METERS,
} from '$lib/compute/shared';
import {
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2FloatTexture2D,
	createWebGl2Program,
	ensureWebGl2FloatRenderTargets,
	readBackWebGl2Float32Buffer,
	stripWebGl2VersionDirective,
} from '$lib/compute/webgl2/pass-utils';

const GPU_BUFFER_USAGE = {
	MAP_READ: 1,
	COPY_SRC: 4,
	COPY_DST: 8,
	STORAGE: 128,
} as const;
const GPU_MAP_MODE_READ = 1;
const MAX_WEBGPU_WORKGROUPS_PER_DISPATCH = 65_535;

/** Edge pairs payload: interleaved (origin, destination) city indexes. */
export type CurveControlPointEdgePairs = Uint32Array;

/**
 * Interleaves the collected edge (origin, destination) city indexes into the
 * flat pair layout consumed by the kernels. The edge ordering must match
 * `collectCurveInvariantEdges` so per-edge outputs align with the atlas.
 */
export function buildCurveControlPointEdgePairs(
	originIndexes: readonly number[],
	destIndexes: readonly number[],
): CurveControlPointEdgePairs {
	const edgeCount = originIndexes.length;
	if (destIndexes.length !== edgeCount) {
		throw new Error('buildCurveControlPointEdgePairs: mismatched edge index arrays');
	}
	const edgePairs = new Uint32Array(edgeCount * 2);
	for (let edgeIndex = 0; edgeIndex < edgeCount; edgeIndex += 1) {
		edgePairs[edgeIndex * 2 + 0] = originIndexes[edgeIndex] ?? 0;
		edgePairs[edgeIndex * 2 + 1] = destIndexes[edgeIndex] ?? 0;
	}
	return edgePairs;
}

/** Total float count of a curve-control payload: 16 floats per edge ([A, P, Q, B]). */
export function getCurveControlPointFloatCount(edgeCount: number): number {
	return edgeCount * 16;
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
	const readback = device.createBuffer({ label: 'curve-control-points-readback', size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.destroy();
	return result;
}

// ── WebGPU prepare/run pattern ──────────────────────────────────────────────

export interface PreparedCurveControlPointsWebGpu {
	readonly pipeline: GPUComputePipeline;
	readonly bindGroupLayout: GPUBindGroupLayout;
}

export async function prepareCurveControlPointsWebGpu(device: GPUDevice): Promise<PreparedCurveControlPointsWebGpu> {
	const shaderModule = device.createShaderModule({ label: 'curve-control-points-webgpu', code: curveControlPointsWebGpuShaderSource });
	const pipeline = await device.createComputePipelineAsync({ label: 'curve-control-points-webgpu', layout: 'auto', compute: { module: shaderModule, entryPoint: 'main' } });
	const bindGroupLayout = pipeline.getBindGroupLayout(0);
	return { pipeline, bindGroupLayout };
}

/**
 * Computes the cubic Bezier control points [A, P, Q, B] for every edge on the
 * GPU. `edgePairs` must be interleaved (origin, destination) city indexes and
 * be produced by the same ordering contract as `collectCurveInvariantEdges`.
 */
export async function runCurveControlPointsWebGpu(
	device: GPUDevice,
	prepared: PreparedCurveControlPointsWebGpu,
	cityNed2EcefMatrices: Float32Array,
	edgePairs: CurveControlPointEdgePairs,
): Promise<Float32Array> {
	const cityCount = cityNed2EcefMatrices.length / 16;
	const edgeCount = edgePairs.length / 2;

	const matrixBuffer = createBuffer(device, 'curve-control-points-city-matrices', cityNed2EcefMatrices, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const edgePairsBuffer = createBuffer(device, 'curve-control-points-edge-pairs', edgePairs, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const uniformBuffer = createBuffer(device, 'curve-control-points-uniforms', new Uint32Array([edgeCount, 0, 0, 0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const controlsBuffer = createEmptyBuffer(device, 'curve-control-points-controls', getCurveControlPointFloatCount(edgeCount) * Float32Array.BYTES_PER_ELEMENT);
	const bindGroup = device.createBindGroup({
		label: 'curve-control-points-webgpu',
		layout: prepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: matrixBuffer } },
			{ binding: 1, resource: { buffer: edgePairsBuffer } },
			{ binding: 2, resource: { buffer: uniformBuffer } },
			{ binding: 3, resource: { buffer: controlsBuffer } },
		],
	});

	const totalWorkgroups = Math.ceil(edgeCount / CURVE_CONTROL_POINTS_WEBGPU_WORKGROUP_SIZE);
	const dispatchX = Math.min(Math.max(totalWorkgroups, 1), MAX_WEBGPU_WORKGROUPS_PER_DISPATCH);
	const dispatchY = Math.ceil(totalWorkgroups / dispatchX);
	const dispatchStride = dispatchX * CURVE_CONTROL_POINTS_WEBGPU_WORKGROUP_SIZE;
	const radiusBits = new Uint32Array(new Float32Array([EARTH_RADIUS_METERS]).buffer)[0] ?? 0;
	device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([edgeCount, radiusBits, dispatchStride, 0]));

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'curve-control-points-webgpu' });
	pass.setPipeline(prepared.pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchX, dispatchY, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	const controlBytes = await readBuffer(device, controlsBuffer, getCurveControlPointFloatCount(edgeCount) * Float32Array.BYTES_PER_ELEMENT);
	for (const buffer of [matrixBuffer, edgePairsBuffer, uniformBuffer, controlsBuffer]) {
		buffer.destroy();
	}

	return new Float32Array(controlBytes);
}

export function disposeCurveControlPointsWebGpu(_prepared: PreparedCurveControlPointsWebGpu): void {
	(_prepared.pipeline as { destroy?: () => void }).destroy?.();
}

const TF_MINIMAL_FRAGMENT = `#version 300 es\nprecision highp float;\nvoid main() { discard; }`;

// ── WebGL2 prepare/run pattern ──────────────────────────────────────────────

export interface PreparedCurveControlPointsWebGl2 {
	readonly program: WebGLProgram;
	readonly uniformLocation: WebGLUniformLocation;
	readonly cityMatricesLocation: WebGLUniformLocation;
	readonly edgePairLocation: number;
}

export function prepareCurveControlPointsWebGl2(gl: WebGL2RenderingContext): PreparedCurveControlPointsWebGl2 {
	const program = createWebGl2Program(
		gl,
		composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(curveControlPointsWebGl2TfVertexSource)),
		TF_MINIMAL_FRAGMENT,
		['outControlA', 'outControlP', 'outControlQ', 'outControlB'],
		gl.INTERLEAVED_ATTRIBS,
	);
	const uniformLocation = gl.getUniformLocation(program, 'u_uniforms');
	const cityMatricesLocation = gl.getUniformLocation(program, 'u_cityMatrices');
	const edgePairLocation = gl.getAttribLocation(program, 'a_edgePair');
	if (!uniformLocation || !cityMatricesLocation) throw new Error('WebGL2: missing curve-control-points TF uniforms');
	if (edgePairLocation < 0) throw new Error('WebGL2: missing curve-control-points attribute a_edgePair');
	return { program, uniformLocation, cityMatricesLocation, edgePairLocation };
}

/** Computes the cubic Bezier control points [A, P, Q, B] per edge via WebGL2 transform feedback. */
export function runCurveControlPointsWebGl2(
	gl: WebGL2RenderingContext,
	prepared: PreparedCurveControlPointsWebGl2,
	cityNed2EcefMatrices: Float32Array,
	edgePairs: CurveControlPointEdgePairs,
): Float32Array {
	ensureWebGl2FloatRenderTargets(gl);
	const cityCount = cityNed2EcefMatrices.length / 16;
	const edgeCount = edgePairs.length / 2;

	const matrixFloats = cityCount * 4 * 4;
	const matrixTextureData = new Float32Array(matrixFloats);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const base = cityIndex * 16;
		for (let row = 0; row < 4; row += 1) {
			matrixTextureData[row * cityCount * 4 + cityIndex * 4 + 0] = cityNed2EcefMatrices[base + row * 4 + 0];
			matrixTextureData[row * cityCount * 4 + cityIndex * 4 + 1] = cityNed2EcefMatrices[base + row * 4 + 1];
			matrixTextureData[row * cityCount * 4 + cityIndex * 4 + 2] = cityNed2EcefMatrices[base + row * 4 + 2];
			matrixTextureData[row * cityCount * 4 + cityIndex * 4 + 3] = cityNed2EcefMatrices[base + row * 4 + 3];
		}
	}
	const matrixTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, cityCount, 4, matrixTextureData);

	const edgePairFloats = new Float32Array(edgeCount * 2);
	for (let edgeIndex = 0; edgeIndex < edgeCount; edgeIndex += 1) {
		edgePairFloats[edgeIndex * 2 + 0] = edgePairs[edgeIndex * 2];
		edgePairFloats[edgeIndex * 2 + 1] = edgePairs[edgeIndex * 2 + 1];
	}
	const edgePairBuffer = gl.createBuffer();
	if (!edgePairBuffer) throw new Error('WebGL2: failed to create curve-control-points edge pair buffer');
	gl.bindBuffer(gl.ARRAY_BUFFER, edgePairBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, edgePairFloats, gl.STATIC_DRAW);
	gl.bindBuffer(gl.ARRAY_BUFFER, null);

	const outputBuffer = gl.createBuffer();
	if (!outputBuffer) throw new Error('WebGL2: failed to create curve-control-points output buffer');
	gl.bindBuffer(gl.ARRAY_BUFFER, outputBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, getCurveControlPointFloatCount(edgeCount) * 4, gl.STATIC_DRAW);
	gl.bindBuffer(gl.ARRAY_BUFFER, null);

	const transformFeedback = gl.createTransformFeedback();
	if (!transformFeedback) throw new Error('WebGL2: failed to create curve-control-points TF');
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, outputBuffer);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);

	const vertexArray = gl.createVertexArray();
	if (!vertexArray) throw new Error('WebGL2: failed to create curve-control-points vertex array');
	gl.bindVertexArray(vertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, edgePairBuffer);
	gl.enableVertexAttribArray(prepared.edgePairLocation);
	gl.vertexAttribPointer(prepared.edgePairLocation, 2, gl.FLOAT, false, 0, 0);

	gl.useProgram(prepared.program);
	gl.uniform4f(prepared.uniformLocation, edgeCount, EARTH_RADIUS_METERS, 0, 0);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, matrixTexture);
	const uCityMatrices = prepared.cityMatricesLocation;
	gl.uniform1i(uCityMatrices, 0);

	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, transformFeedback);
	gl.enable(gl.RASTERIZER_DISCARD);
	gl.beginTransformFeedback(gl.POINTS);
	gl.drawArrays(gl.POINTS, 0, edgeCount);
	gl.endTransformFeedback();
	gl.disable(gl.RASTERIZER_DISCARD);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);

	const controlPoints = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, outputBuffer, getCurveControlPointFloatCount(edgeCount));

	gl.bindVertexArray(null);
	gl.deleteVertexArray(vertexArray);
	gl.deleteBuffer(edgePairBuffer);
	gl.deleteBuffer(outputBuffer);
	gl.deleteTexture(matrixTexture);
	gl.deleteTransformFeedback(transformFeedback);
	gl.deleteProgram(prepared.program);

	return controlPoints;
}

export function disposeCurveControlPointsWebGl2(_prepared: PreparedCurveControlPointsWebGl2): void {
	// WebGL2 resources are released inside run(); nothing persistent to dispose.
}

// ── Height Kernel (S2+S3 fused) ──────────────────────────────────────────────

export interface PreparedHeightKernelWebGpu {
	readonly pipeline: GPUComputePipeline;
	readonly bindGroupLayout: GPUBindGroupLayout;
}

export async function prepareHeightKernelWebGpu(device: GPUDevice): Promise<PreparedHeightKernelWebGpu> {
	const shaderModule = device.createShaderModule({ label: 'height-kernel-webgpu', code: heightKernelWebGpuShaderSource });
	const pipeline = await device.createComputePipelineAsync({ label: 'height-kernel-webgpu', layout: 'auto', compute: { module: shaderModule, entryPoint: 'main' } });
	const bindGroupLayout = pipeline.getBindGroupLayout(0);
	return { pipeline, bindGroupLayout };
}

/**
 * Computes final control points with height h for each edge.
 * Vmode is per-edge, provided via vmodeBuffer.
 * Outputs hBuffer with elevated P and Q control points.
 */
export async function runHeightKernelWebGpu(
	device: GPUDevice,
	prepared: PreparedHeightKernelWebGpu,
	curveControls: GPUBuffer,
	vmodeBuffer: GPUBuffer,
	vmaxMps: number,
	thetaRad: number,
	edgeCount: number,
): Promise<GPUBuffer> {
	const hBuffer = device.createBuffer({
		label: 'height-kernel-hBuffer',
		size: edgeCount * 16 * Float32Array.BYTES_PER_ELEMENT,
		usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST,
	});

	const uniformBuffer = device.createBuffer({
		label: 'height-kernel-uniforms',
		size: 8,
		usage: GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST,
	});

	const uniforms = new Float32Array([vmaxMps, thetaRad, 0, 0]);
	device.queue.writeBuffer(uniformBuffer, 0, uniforms);

	const bindGroup = device.createBindGroup({
		label: 'height-kernel-webgpu',
		layout: prepared.bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: curveControls } },
			{ binding: 1, resource: { buffer: uniformBuffer } },
			{ binding: 2, resource: { buffer: uniformBuffer } }, // u_theta is in same buffer at offset
			{ binding: 3, resource: { buffer: vmodeBuffer } },
			{ binding: 4, resource: { buffer: hBuffer } },
		],
	});

	const workgroups = Math.ceil(edgeCount / 64);
	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'height-kernel-webgpu' });
	pass.setPipeline(prepared.pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(workgroups, 1, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	uniformBuffer.destroy();
	return hBuffer;
}

export function disposeHeightKernelWebGpu(_prepared: PreparedHeightKernelWebGpu): void {
	(_prepared.pipeline as { destroy?: () => void }).destroy?.();
}