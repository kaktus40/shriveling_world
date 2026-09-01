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

// ── CPU Reference implementations for testing ─────────────────────────────────

const R_M = 6371000.0;
const KM_TO_M = 1000.0;
const DISTANCE_THRESHOLD_M = 2000.0 * KM_TO_M; // 2000 km in meters

/** 
 * Compute Vmodel according to section 3.9 (2000km rule)
 * All inputs in SI units: Vmode in m/s, theta in radians
 * Returns Vmodel in m/s
 */
export function computeVmodel(theta: number, Vmode: number): number {
	const dist_m = R_M * theta; // arc length in meters
	if (dist_m <= DISTANCE_THRESHOLD_M) {
		return (R_M * theta * Vmode) / DISTANCE_THRESHOLD_M;
	}
	return Vmode;
}

/** 
 * Compute speedRatio according to section 3.6
 * All inputs in SI units: Vmax in m/s, Vmodel in m/s, theta in radians
 * Returns dimensionless speedRatio
 */
export function computeSpeedRatio(Vmax: number, theta: number, Vmodel: number): number {
	return (Vmax * theta) / (2.0 * Vmodel);
}

/** Bezier derivative at parameter t - CORRECTED
 * B'(t) = 3(1-t)²(P-A) + 6(1-t)t(Q-P) + 3t²(B-Q)
 */
function bezierDerivative(
	A: [number, number, number],
	P: [number, number, number],
	Q: [number, number, number],
	B: [number, number, number],
	t: number
): [number, number, number] {
	const u = 1.0 - t;
	const term1 = [
		3 * u * u * (P[0] - A[0]),
		3 * u * u * (P[1] - A[1]),
		3 * u * u * (P[2] - A[2]),
	];
	const term2 = [
		6 * u * t * (Q[0] - P[0]),
		6 * u * t * (Q[1] - P[1]),
		6 * u * t * (Q[2] - P[2]),
	];
	const term3 = [
		3 * t * t * (B[0] - Q[0]),
		3 * t * t * (B[1] - Q[1]),
		3 * t * t * (B[2] - Q[2]),
	];
	return [
		term1[0] + term2[0] + term3[0],
		term1[1] + term2[1] + term3[1],
		term1[2] + term2[2] + term3[2],
	];
}

/** Gauss-Legendre 5-point integration for arc length */
function gaussLegendre5(
	A: [number, number, number],
	P: [number, number, number],
	Q: [number, number, number],
	B: [number, number, number]
): number {
	const nodes = [0.046910077, 0.230765345, 0.5, 0.769234655, 0.953089923];
	const weights = [0.118463443, 0.239314335, 0.284444444, 0.239314335, 0.118463443];
	
	let length = 0.0;
	for (let i = 0; i < 5; i++) {
		const t = nodes[i];
		const w = weights[i];
		const deriv = bezierDerivative(A, P, Q, B, t);
		const derivLen = Math.sqrt(deriv[0] * deriv[0] + deriv[1] * deriv[1] + deriv[2] * deriv[2]);
		length += w * derivLen;
	}
	return length;
}

/** Compute arc length of cubic Bezier curve */
export function bezierArcLength(
	A: [number, number, number],
	P: [number, number, number],
	Q: [number, number, number],
	B: [number, number, number]
): number {
	return gaussLegendre5(A, P, Q, B);
}

/**
 * Secant method for faster convergence (using previous 2 iterations)
 * Uses approximate derivative from secant slope instead of binary division
 */
export function findHeightForTargetLengthSecant(
	A: [number, number, number],
	P0: [number, number, number],
	Q0: [number, number, number],
	B: [number, number, number],
	theta: number,
	Vmax: number,
	Vmode: number,
	options: { toleranceM?: number; maxIterations?: number; returnIterations?: boolean } = {}
): number | { h: number; iterations: number } {
	const { toleranceM = 10.0, maxIterations = 30, returnIterations = false } = options;
	const Vmodel = computeVmodel(theta, Vmode);
	const speedRatio = computeSpeedRatio(Vmax, theta, Vmodel);
	const R_M = 6371000.0;
	
	const lenP0 = Math.sqrt(P0[0] * P0[0] + P0[1] * P0[1] + P0[2] * P0[2]);
	const lenQ0 = Math.sqrt(Q0[0] * Q0[0] + Q0[1] * Q0[1] + Q0[2] * Q0[2]);
	const P_dir: [number, number, number] = [P0[0] / lenP0, P0[1] / lenP0, P0[2] / lenP0];
	const Q_dir: [number, number, number] = [Q0[0] / lenQ0, Q0[1] / lenQ0, Q0[2] / lenQ0];
	
	const L_target = theta * R_M * speedRatio;
	
	// Initial guesses
	let h_prev = 0;
	let h_curr = theta * R_M * 0.5 * Math.max(1, speedRatio - 1); // initial estimate
	let L_prev = bezierArcLength(A, [
		P_dir[0] * (R_M + h_prev), P_dir[1] * (R_M + h_prev), P_dir[2] * (R_M + h_prev)
	], [
		Q_dir[0] * (R_M + h_prev), Q_dir[1] * (R_M + h_prev), Q_dir[2] * (R_M + h_prev)
	], B);
	let L_curr = bezierArcLength(A, [
		P_dir[0] * (RR_M + h_curr), P_dir[1] * (R_M + h_curr), P_dir[2] * (RR_M + h_curr)
	], [
		Q_dir[0] * (RR_M + h_curr), Q_dir[1] * (RR_M + h_curr), Q_dir[2] * (RR_M + h_curr)
	], B);
	
	let h = h_curr;
	let found = false;
	
	for (let iter = 0; iter < maxIterations; iter++) {
		if (Math.abs(L_curr - L_target) < toleranceM) {
			h = h_curr;
			found = true;
			if (returnIterations) return { h, iterations: iter };
			break;
		}
		
		// Secant update: use previous 2 points to approximate slope
		const slope = (L_curr - L_prev) / (h_curr - h_prev); // dL/dh ≈
		if (Math.abs(slope) < 1e-6) {
			h = h_curr; // avoid division by near-zero
			found = true;
			if (returnIterations) return { h, iterations: iter };
			break;
		}
		const h_next = h_curr - (L_curr - L_target) / slope;
		
		// Update for next iteration
		h_prev = h_curr;
		L_prev = L_curr;
		h_curr = h_next;
		L_curr = bezierArcLength(A, 
			[P_dir[0] * (RR_M + h_curr), P_dir[1] * (R_M +h_curr), P_dir[2] * (RR_M + h_curr)],
			[Q_dir[0] * (RR_M + h_curr), Q_dir[1] * (RR_M + h_curr), Q_dir[2] * (RR_M + h_curr)],
			B
		);
	}
	
	if (!found) {
		h = h_curr;
	}
	
	if (returnIterations) return { h, iterations: (found ? iter : maxIterations) };
	return h;
}


export function findHeightForTargetLength(
	A: [number, number, number],
	P0: [number, number, number],
	Q0: [number, number, number],
	B: [number, number, number],
	theta: number,
	Vmax: number,
	Vmode: number,
	options: { toleranceM?: number; maxIterations?: number; returnIterations?: boolean } = {}
): number | { h: number; iterations: number } {
	const { toleranceM = 10.0, maxIterations = 50, returnIterations = false } = options;
	const Vmodel = computeVmodel(theta, Vmode);
	const speedRatio = computeSpeedRatio(Vmax, theta, Vmodel);
	const R_M = 6371000.0;

	if (speedRatio <= 1.0) {
		if (returnIterations) return { h: 0.0, iterations: 0 };
		return 0.0;
	}

	const lenP0 = Math.sqrt(P0[0] * P0[0] + P0[1] * P0[1] + P0[2] * P0[2]);
	const lenQ0 = Math.sqrt(Q0[0] * Q0[0] + Q0[1] * Q0[1] + Q0[2] * Q0[2]);
	const P_dir: [number, number, number] = [P0[0] / lenP0, P0[1] / lenP0, P0[2] / lenP0];
	const Q_dir: [number, number, number] = [Q0[0] / lenQ0, Q0[1] / lenQ0, Q0[2] / lenQ0];

	const L_target = theta * R_M * speedRatio;

	const h0 = 0.0;
	const h1 = theta * R_M * Math.max(1.0, speedRatio - 1.0) * 0.5;

	const P0_h = [P_dir[0] * (R_M + h0), P_dir[1] * (R_M + h0), P_dir[2] * (R_M + h0)];
	const Q0_h = [Q_dir[0] * (R_M + h0), Q_dir[1] * (R_M + h0), Q_dir[2] * (R_M + h0)];
	const L0 = bezierArcLength(A, P0_h, Q0_h, B);

	if (Math.abs(L0 - L_target) < toleranceM) {
		if (returnIterations) return { h: h0, iterations: 0 };
		return h0;
	}

	const P1_h = [P_dir[0] * (R_M + h1), P_dir[1] * (R_M + h1), P_dir[2] * (R_M + h1)];
	const Q1_h = [Q_dir[0] * (R_M + h1), Q_dir[1] * (R_M + h1), Q_dir[2] * (R_M + h1)];
	const L1 = bezierArcLength(A, P1_h, Q1_h, B);

	if (Math.abs(L1 - L_target) < toleranceM) {
		if (returnIterations) return { h: h1, iterations: 1 };
		return h1;
	}

	let h_prev = h0;
	let h_curr = h1;
	let L_prev = L0;
	let L_curr = L1;
	let h = h1;
	let found = false;

	for (let iter = 0; iter < maxIterations; iter++) {
		const slope = (L_curr - L_prev) / (h_curr - h_prev);
		if (Math.abs(slope) < 1e-6) {
			h = h_curr;
			found = true;
			if (returnIterations) return { h, iterations: iter };
			break;
		}
		let h_next = h_curr - (L_curr - L_target) / slope;
		if (h_next < 0.0) { h_next = 0.0; }

		const P_next = [P_dir[0] * (R_M + h_next), P_dir[1] * (R_M + h_next), P_dir[2] * (R_M + h_next)];
		const Q_next = [Q_dir[0] * (R_M + h_next), Q_dir[1] * (R_M + h_next), Q_dir[2] * (R_M + h_next)];
		const L_next = bezierArcLength(A, P_next, Q_next, B);

		if (Math.abs(L_next - L_target) < toleranceM) {
			h = h_next;
			found = true;
			if (returnIterations) return { h, iterations: iter + 1 };
			break;
		}

		h_prev = h_curr;
		L_prev = L_curr;
		h_curr = h_next;
		L_curr = L_next;
	}

	if (!found) { h = h_curr; }
	if (returnIterations) return { h, iterations: found ? iter : maxIterations };
	return h;
}
