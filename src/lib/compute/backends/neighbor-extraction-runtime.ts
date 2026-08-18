// Browser-only: requires Vite ?raw imports for WGSL/GLSL shader sources.
// Replaces the per-pair trigonometry of the static-town sector pass with reads
// from the pairwise table (azimuthBits + distance).
import neighborExtractionWebGpuSource from '$lib/compute/kernels/neighbor-extraction/webgpu.wgsl?raw';
import neighborExtractionWebGl2Source from '$lib/compute/kernels/neighbor-extraction/webgl2.vert?raw';
import {
	composeWebGl2FragmentShaderSource,
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2Buffer,
	createWebGl2FramebufferForTexture,
	createWebGl2FullscreenQuadBuffer,
	createWebGl2Program,
	createWebGl2Texture2D,
	createWebGl2VertexArray,
	ensureWebGl2FloatRenderTargets,
	readBackWebGl2Float32Texture,
	readBackWebGl2Uint32Buffer,
	runWebGl2TransformFeedbackPass,
	WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE,
} from '$lib/compute/webgl2/pass-utils';

const MAX_SECTORS = 36;
const MAX_DEPTH = 34;
const EARTH_RADIUS_METERS = 6_371_000;

const TF_MINIMAL_FRAGMENT = `#version 300 es
precision highp float;
void main() { discard; }
`;

const GPU_BUFFER_USAGE = {
	MAP_READ: 1,
	COPY_SRC: 4,
	COPY_DST: 8,
	STORAGE: 128,
	UNIFORM: 64,
} as const;
const GPU_MAP_MODE_READ = 1;

// ── WebGPU compose pass (unchanged from the static-town selection) ──────────

const COMPOSE_SHADER_SOURCE = `
struct Uniforms {
	cityCount: u32,
	sectorCount: u32,
	maxNeighbors: u32,
	depthLimit: u32,
	stride: u32,
	_pad0: u32,
	_pad1: u32,
	_pad2: u32,
	_pad3: u32,
};

@group(0) @binding(0) var<storage, read> sectorCandidates: array<u32>;
@group(0) @binding(1) var<storage, read> sectorCandidateCounts: array<u32>;
@group(0) @binding(2) var<storage, read_write> overlapCandidates: array<u32>;
@group(0) @binding(3) var<storage, read_write> overlapCandidateCounts: array<u32>;
@group(0) @binding(4) var<uniform> uniforms: Uniforms;

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) globalId: vec3<u32>) {
	let originCityIndex = globalId.x;
	if (originCityIndex >= uniforms.cityCount) {
		return;
	}

	let sectorCount = min(uniforms.sectorCount, ${MAX_SECTORS}u);
	let depthLimit = min(uniforms.depthLimit, ${MAX_DEPTH}u);
	if (sectorCount == 0u || depthLimit == 0u) {
		return;
	}

	let writeBase = originCityIndex * uniforms.stride;
	var emitted = 0u;
	for (var depth = 0u; depth < depthLimit; depth += 1u) {
		if (emitted >= uniforms.maxNeighbors) {
			break;
		}
		for (var sector = 0u; sector < sectorCount; sector += 1u) {
			if (emitted >= uniforms.maxNeighbors) {
				break;
			}
			let count = sectorCandidateCounts[sector * uniforms.cityCount + originCityIndex];
			if (depth < count) {
				let sourceOffset = (sector * uniforms.cityCount + originCityIndex) * uniforms.depthLimit;
				let destination = sectorCandidates[sourceOffset + depth];
				if (destination != 4294967295u) {
					overlapCandidates[writeBase + emitted] = destination;
					emitted += 1u;
				}
			}
		}
	}
	for (var slot = emitted; slot < uniforms.stride; slot += 1u) {
		overlapCandidates[writeBase + slot] = 0u;
	}
	overlapCandidateCounts[originCityIndex] = emitted;
}
`;

const DERIVE_SHADER_SOURCE = `
@group(0) @binding(0) var<storage, read> max_distance_bits: atomic<u32>;
@group(0) @binding(1) var<storage, read_write> cone_length_meters: array<f32>;

@compute @workgroup_size(1, 1, 1)
fn main(@builtin(global_invocation_id) globalId: vec3<u32>) {
	if (globalId.x != 0u || globalId.y != 0u || globalId.z != 0u) {
		return;
	}
	let maxDistance = bitcast<f32>(atomicLoad(&max_distance_bits));
	cone_length_meters[0] = ${EARTH_RADIUS_METERS}.0 * min(0.99, 2.0 * maxDistance);
}
`;

// ── WebGL2 max bisection reduction (unchanged from static-town selection) ──

const REDUCE_FRAGMENT_SHADER_SOURCE = `
uniform sampler2D u_prev;
uniform int u_prevWidth;
uniform int u_prevHeight;
uniform int u_axis;
uniform int u_srcChannel;
uniform int u_derive;

out vec4 outValue;

float sampleValue(ivec2 coord) {
	vec4 texel = texelFetch(u_prev, coord, 0);
	return u_srcChannel == 0 ? texel.b : texel.r;
}

void main() {
	int x = int(gl_FragCoord.x);
	int y = int(gl_FragCoord.y);
	float value;
	if (u_axis == 0) {
		value = sampleValue(ivec2(x * 2, y));
		if (x * 2 + 1 < u_prevWidth) {
			value = max(value, sampleValue(ivec2(x * 2 + 1, y)));
		}
	} else {
		value = sampleValue(ivec2(x, y * 2));
		if (y * 2 + 1 < u_prevHeight) {
			value = max(value, sampleValue(ivec2(x, y * 2 + 1)));
		}
	}
	if (u_derive == 1) {
		value = ${EARTH_RADIUS_METERS}.0 * min(0.99, 2.0 * value);
	}
	outValue = vec4(value, 0.0, 0.0, 0.0);
}
`;

// ── WebGL2 select pass B (unchanged from static-town selection) ─────────────

const SELECT_VERTEX_SHADER_SOURCE = `
uniform sampler2D u_depthList;
uniform int u_cityCount;
uniform int u_sectorCount;
uniform int u_depthLimit;
uniform int u_stride;
uniform int u_maxNeighbors;

flat out uint o_value;

void main() {
	int perOrigin = u_stride + 1;
	int i = gl_VertexID / perOrigin;
	int k = gl_VertexID % perOrigin;

	if (k == u_stride) {
		uint emitted = 0u;
		for (int slot = 0; slot < u_maxNeighbors; slot++) {
			int sector = slot % u_sectorCount;
			int depth = slot / u_sectorCount;
			if (depth < u_depthLimit) {
				vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
				if (texel.r < 1e30) {
					emitted++;
				}
			}
		}
		o_value = emitted;
		return;
	}

	if (k < u_maxNeighbors) {
		int sector = k % u_sectorCount;
		int depth = k / u_sectorCount;
		if (depth < u_depthLimit) {
			vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
			if (texel.r < 1e30) {
				o_value = uint(texel.g);
				return;
			}
		}
	}
	o_value = 0u;
}
`;

// ── WebGPU runner ───────────────────────────────────────────────────────────

export interface NeighborExtractionGpuResult {
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
	readonly coneLengthMeters: number;
}

export interface PairwiseTableGpuInput {
	/** GPU buffer of array<vec2<u32>>: x = azimuthBits, y = bitcast distance. */
	readonly pairTableBuffer: GPUBuffer;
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

function createEmptyBuffer(device: GPUDevice, label: string, byteLength: number, usage: GPUBufferUsageFlags): GPUBuffer {
	return device.createBuffer({ label, size: Math.max(4, byteLength), usage });
}

async function readBuffer(device: GPUDevice, source: GPUBuffer, byteLength: number): Promise<ArrayBuffer> {
	const readback = device.createBuffer({ label: 'neighbor-extraction-readback', size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.destroy();
	return result;
}

export async function createNeighborExtractionGpuRunner(device: GPUDevice): Promise<{
	run(
		input: PairwiseTableGpuInput,
		options: { cityCount: number; sectorCount: number; neighborLimit: number },
	): Promise<NeighborExtractionGpuResult>;
	dispose(): void;
}> {
	const extractionModule = device.createShaderModule({ label: 'neighbor-extraction', code: neighborExtractionWebGpuSource });
	const composeModule = device.createShaderModule({ label: 'neighbor-extraction-compose', code: COMPOSE_SHADER_SOURCE });
	const deriveModule = device.createShaderModule({ label: 'neighbor-extraction-derive', code: DERIVE_SHADER_SOURCE });
	const extractionPipeline = await device.createComputePipelineAsync({ label: 'neighbor-extraction', layout: 'auto', compute: { module: extractionModule, entryPoint: 'main' } });
	const composePipeline = await device.createComputePipelineAsync({ label: 'neighbor-extraction-compose', layout: 'auto', compute: { module: composeModule, entryPoint: 'main' } });
	const derivePipeline = await device.createComputePipelineAsync({ label: 'neighbor-extraction-derive', layout: 'auto', compute: { module: deriveModule, entryPoint: 'main' } });

	return {
		async run(input, options) {
			const { cityCount, sectorCount, neighborLimit } = options;
			const sectorCountClamped = Math.max(1, Math.min(MAX_SECTORS, sectorCount));
			const maxNeighbors = Math.min(Math.max(cityCount - 1, 0), Math.max(0, neighborLimit));
			const stride = Math.max(0, neighborLimit);
			const depthLimit = Math.max(1, Math.min(MAX_DEPTH, Math.ceil(maxNeighbors / sectorCountClamped)));
			if (cityCount === 0) {
				return { overlapCandidates: new Uint32Array(0), overlapCandidateCounts: new Uint32Array(0), coneLengthMeters: 0 };
			}

			const sectorCandidatesByteLength = Math.max(4, cityCount * sectorCountClamped * depthLimit * Uint32Array.BYTES_PER_ELEMENT);
			const sectorCountsByteLength = Math.max(4, cityCount * sectorCountClamped * Uint32Array.BYTES_PER_ELEMENT);
			const overlapCandidatesByteLength = Math.max(4, cityCount * stride * Uint32Array.BYTES_PER_ELEMENT);
			const overlapCountsByteLength = Math.max(4, cityCount * Uint32Array.BYTES_PER_ELEMENT);
			const uniformByteLength = 9 * Uint32Array.BYTES_PER_ELEMENT;

			const sectorCandidatesBuffer = createEmptyBuffer(device, 'neighbor-extraction-sector-candidates', sectorCandidatesByteLength, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST);
			const sectorCountsBuffer = createEmptyBuffer(device, 'neighbor-extraction-sector-counts', sectorCountsByteLength, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST);
			const overlapCandidatesBuffer = createEmptyBuffer(device, 'neighbor-extraction-overlap-candidates', overlapCandidatesByteLength, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST);
			const overlapCountsBuffer = createEmptyBuffer(device, 'neighbor-extraction-overlap-counts', overlapCountsByteLength, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST);
			const uniformBuffer = createBuffer(device, 'neighbor-extraction-uniforms', new Uint32Array([cityCount, sectorCountClamped, maxNeighbors, depthLimit, stride, 0, 0, 0, 0]), GPU_BUFFER_USAGE.UNIFORM | GPU_BUFFER_USAGE.COPY_DST);
			const maxDistanceBitsBuffer = createBuffer(device, 'neighbor-extraction-max-distance-bits', new Uint32Array([0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
			const coneLengthBuffer = createEmptyBuffer(device, 'neighbor-extraction-cone-length', Float32Array.BYTES_PER_ELEMENT, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC | GPU_BUFFER_USAGE.COPY_DST);

			const extractionBindGroup = device.createBindGroup({
				label: 'neighbor-extraction',
				layout: extractionPipeline.getBindGroupLayout(0),
				entries: [
					{ binding: 0, resource: { buffer: input.pairTableBuffer } },
					{ binding: 1, resource: { buffer: uniformBuffer } },
					{ binding: 2, resource: { buffer: sectorCandidatesBuffer } },
					{ binding: 3, resource: { buffer: sectorCountsBuffer } },
					{ binding: 4, resource: { buffer: maxDistanceBitsBuffer } },
				],
			});
			const composeBindGroup = device.createBindGroup({
				label: 'neighbor-extraction-compose',
				layout: composePipeline.getBindGroupLayout(0),
				entries: [
					{ binding: 0, resource: { buffer: sectorCandidatesBuffer } },
					{ binding: 1, resource: { buffer: sectorCountsBuffer } },
					{ binding: 2, resource: { buffer: overlapCandidatesBuffer } },
					{ binding: 3, resource: { buffer: overlapCountsBuffer } },
					{ binding: 4, resource: { buffer: uniformBuffer } },
				],
			});
			const deriveBindGroup = device.createBindGroup({
				label: 'neighbor-extraction-derive',
				layout: derivePipeline.getBindGroupLayout(0),
				entries: [
					{ binding: 0, resource: { buffer: maxDistanceBitsBuffer } },
					{ binding: 1, resource: { buffer: coneLengthBuffer } },
				],
			});

			const workgroupCount = Math.max(1, Math.ceil(cityCount / 64));
			const encoder = device.createCommandEncoder();
			{
				const pass = encoder.beginComputePass({ label: 'neighbor-extraction' });
				pass.setPipeline(extractionPipeline);
				pass.setBindGroup(0, extractionBindGroup);
				pass.dispatchWorkgroups(workgroupCount, sectorCountClamped, 1);
				pass.end();
			}
			if (maxNeighbors > 0) {
				const pass = encoder.beginComputePass({ label: 'neighbor-extraction-compose' });
				pass.setPipeline(composePipeline);
				pass.setBindGroup(0, composeBindGroup);
				pass.dispatchWorkgroups(workgroupCount, 1, 1);
				pass.end();
			}
			{
				const pass = encoder.beginComputePass({ label: 'neighbor-extraction-derive' });
				pass.setPipeline(derivePipeline);
				pass.setBindGroup(0, deriveBindGroup);
				pass.dispatchWorkgroups(1, 1, 1);
				pass.end();
			}
			device.queue.submit([encoder.finish()]);
			await device.queue.onSubmittedWorkDone();

			const coneLengthMeters = new Float32Array(await readBuffer(device, coneLengthBuffer, Float32Array.BYTES_PER_ELEMENT))[0] ?? 0;
			let overlapCandidates = new Uint32Array(0);
			let overlapCandidateCounts = new Uint32Array(cityCount);
			if (maxNeighbors > 0) {
				overlapCandidates = new Uint32Array(await readBuffer(device, overlapCandidatesBuffer, overlapCandidatesByteLength));
				overlapCandidateCounts = new Uint32Array(await readBuffer(device, overlapCountsBuffer, overlapCountsByteLength));
			}

			for (const buffer of [sectorCandidatesBuffer, sectorCountsBuffer, overlapCandidatesBuffer, overlapCountsBuffer, uniformBuffer, maxDistanceBitsBuffer, coneLengthBuffer]) {
				buffer.destroy();
			}

			return {
				overlapCandidates: overlapCandidates.subarray(0, cityCount * stride),
				overlapCandidateCounts: overlapCandidateCounts.subarray(0, cityCount),
				coneLengthMeters,
			};
		},
		dispose(): void {
			(extractionModule as { destroy?: () => void }).destroy?.();
			(composeModule as { destroy?: () => void }).destroy?.();
			(deriveModule as { destroy?: () => void }).destroy?.();
			(extractionPipeline as { destroy?: () => void }).destroy?.();
			(composePipeline as { destroy?: () => void }).destroy?.();
			(derivePipeline as { destroy?: () => void }).destroy?.();
		},
	};
}

// ── WebGL2 runner ───────────────────────────────────────────────────────────

export interface NeighborExtractionWebGl2Input {
	/** RG32F texture of size cityCount x cityCount: R = distance, G = azimuthBits. */
	readonly pairTableTexture: WebGLTexture;
	readonly azimuthBits: Uint32Array;
	readonly distanceRadians: Float32Array;
}

export function createNeighborExtractionWebGl2Runner(gl: WebGL2RenderingContext): {
	run(
		input: NeighborExtractionWebGl2Input,
		options: { cityCount: number; sectorCount: number; neighborLimit: number },
	): NeighborExtractionWebGl2Result;
	dispose(): void;
} {
	return {
		run(input, options) {
			return runNeighborExtractionWebGl2(gl, input, options);
		},
		dispose(): void {
			// WebGL2 passes are synchronous; per-run resources are released inside run().
		},
	};
}

export interface NeighborExtractionWebGl2Result {
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
	readonly coneLengthMeters: number;
}

function runNeighborExtractionWebGl2(
	gl: WebGL2RenderingContext,
	input: NeighborExtractionWebGl2Input,
	options: { cityCount: number; sectorCount: number; neighborLimit: number },
): NeighborExtractionWebGl2Result {
	const { cityCount, sectorCount, neighborLimit } = options;
	const sectorCountClamped = Math.max(1, Math.min(MAX_SECTORS, sectorCount));
	const maxNeighbors = Math.min(Math.max(cityCount - 1, 0), Math.max(0, neighborLimit));
	const stride = Math.max(0, neighborLimit);
	const depthLimit = Math.max(1, Math.min(MAX_DEPTH, Math.ceil(maxNeighbors / sectorCountClamped)));
	if (cityCount === 0) {
		return { overlapCandidates: new Uint32Array(0), overlapCandidateCounts: new Uint32Array(0), coneLengthMeters: 0 };
	}

	ensureWebGl2FloatRenderTargets(gl);

	const savedProgram = gl.getParameter(gl.CURRENT_PROGRAM);
	const savedVertexArray = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
	const savedFramebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
	const savedViewport = gl.getParameter(gl.VIEWPORT);

	const depthListWidth = cityCount;
	const depthListHeight = sectorCountClamped * depthLimit;
	const depthListTexture = createWebGl2Texture2D(gl, gl.RGBA32F, depthListWidth, depthListHeight, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
	const quadBuffer = createWebGl2FullscreenQuadBuffer(gl);
	const quadVertexArray = createWebGl2VertexArray(gl);
	gl.bindVertexArray(quadVertexArray);
	gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	gl.bindVertexArray(null);

	try {
		// ── Pass A: per-sector depth-sorted candidate lists read from the table ──
		const sectorProgram = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE),
			composeWebGl2FragmentShaderSource(neighborExtractionWebGl2Source),
		);
		const depthListFramebuffer = createWebGl2FramebufferForTexture(gl, depthListTexture);
		const uPairTable = gl.getUniformLocation(sectorProgram, 'u_pairTable');
		const uCityCount = gl.getUniformLocation(sectorProgram, 'u_cityCount');
		const uSectorCount = gl.getUniformLocation(sectorProgram, 'u_sectorCount');
		const uDepthLimit = gl.getUniformLocation(sectorProgram, 'u_depthLimit');
		if (!uPairTable || !uCityCount || !uSectorCount || !uDepthLimit) {
			throw new Error('WebGL2: missing neighbor-extraction sector uniforms');
		}
		gl.useProgram(sectorProgram);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, input.pairTableTexture);
		gl.uniform1i(uPairTable, 0);
		gl.uniform1i(uCityCount, cityCount);
		gl.uniform1i(uSectorCount, sectorCountClamped);
		gl.uniform1i(uDepthLimit, depthLimit);
		gl.bindFramebuffer(gl.FRAMEBUFFER, depthListFramebuffer);
		gl.viewport(0, 0, depthListWidth, depthListHeight);
		gl.bindVertexArray(quadVertexArray);
		gl.drawArrays(gl.TRIANGLES, 0, 6);
		gl.bindVertexArray(null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);

		// ── Max bisection reduction over the pass-A max channel; derive last ──
		const reduceProgram = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(WEBGL2_FULLSCREEN_VERTEX_SHADER_SOURCE),
			composeWebGl2FragmentShaderSource(REDUCE_FRAGMENT_SHADER_SOURCE),
		);
		const uPrev = gl.getUniformLocation(reduceProgram, 'u_prev');
		const uPrevWidth = gl.getUniformLocation(reduceProgram, 'u_prevWidth');
		const uPrevHeight = gl.getUniformLocation(reduceProgram, 'u_prevHeight');
		const uAxis = gl.getUniformLocation(reduceProgram, 'u_axis');
		const uSrcChannel = gl.getUniformLocation(reduceProgram, 'u_srcChannel');
		const uDerive = gl.getUniformLocation(reduceProgram, 'u_derive');
		if (!uPrev || !uPrevWidth || !uPrevHeight || !uAxis || !uSrcChannel || !uDerive) {
			throw new Error('WebGL2: missing neighbor-extraction reduce uniforms');
		}

		const pingTexture = createWebGl2Texture2D(gl, gl.RGBA32F, depthListWidth, depthListHeight, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		const pongTexture = createWebGl2Texture2D(gl, gl.RGBA32F, depthListWidth, depthListHeight, gl.RGBA, gl.FLOAT, null as unknown as Float32Array);
		const pingFramebuffer = createWebGl2FramebufferForTexture(gl, pingTexture);
		const pongFramebuffer = createWebGl2FramebufferForTexture(gl, pongTexture);

		let srcTexture = depthListTexture;
		let srcChannel = 0;
		let w = depthListWidth;
		let h = depthListHeight;
		let step = 0;
		let finalTexture: WebGLTexture = pingTexture;
		let coneFramebuffer: WebGLFramebuffer = pingFramebuffer;

		do {
			const axis = w > 1 ? 0 : 1;
			const nextW = axis === 0 ? Math.ceil(w / 2) : w;
			const nextH = axis === 0 ? h : Math.ceil(h / 2);
			const isLast = nextW === 1 && nextH === 1;
			const outFramebuffer = (step % 2 === 0) ? pongFramebuffer : pingFramebuffer;
			const outTexture = (step % 2 === 0) ? pongTexture : pingTexture;

			gl.useProgram(reduceProgram);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, srcTexture);
			gl.uniform1i(uPrev, 0);
			gl.uniform1i(uPrevWidth, w);
			gl.uniform1i(uPrevHeight, h);
			gl.uniform1i(uAxis, axis);
			gl.uniform1i(uSrcChannel, srcChannel);
			gl.uniform1i(uDerive, isLast ? 1 : 0);
			gl.bindFramebuffer(gl.FRAMEBUFFER, outFramebuffer);
			gl.viewport(0, 0, nextW, nextH);
			gl.bindVertexArray(quadVertexArray);
			gl.drawArrays(gl.TRIANGLES, 0, 6);
			gl.bindVertexArray(null);
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);

			srcTexture = outTexture;
			srcChannel = 1;
			w = nextW;
			h = nextH;
			finalTexture = outTexture;
			coneFramebuffer = (step % 2 === 0) ? pongFramebuffer : pingFramebuffer;
			step++;
		} while (w > 1 || h > 1);
		const coneLengthMeters = readBackWebGl2Float32Texture(gl, coneFramebuffer, 0, 1, 1)[0] ?? 0;

		// ── Pass B: round-robin selection over the per-sector lists → TF ──
		const perOrigin = stride + 1;
		const totalVertices = cityCount * perOrigin;
		const selectionBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_COPY, new Uint32Array(totalVertices));
		const selectProgram = createWebGl2Program(
			gl,
			composeWebGl2ShaderSourceWithVersion(SELECT_VERTEX_SHADER_SOURCE),
			TF_MINIMAL_FRAGMENT,
			['o_value'],
			gl.SEPARATE_ATTRIBS,
		);
		const selectVertexArray = createWebGl2VertexArray(gl);
		const selectTransformFeedback = gl.createTransformFeedback();
		if (!selectTransformFeedback) throw new Error('WebGL2: failed to create transform feedback');

		gl.useProgram(selectProgram);
		const uDepthList = gl.getUniformLocation(selectProgram, 'u_depthList');
		const uSelectCityCount = gl.getUniformLocation(selectProgram, 'u_cityCount');
		const uSelectSectorCount = gl.getUniformLocation(selectProgram, 'u_sectorCount');
		const uSelectDepthLimit = gl.getUniformLocation(selectProgram, 'u_depthLimit');
		const uSelectStride = gl.getUniformLocation(selectProgram, 'u_stride');
		const uSelectMaxNeighbors = gl.getUniformLocation(selectProgram, 'u_maxNeighbors');
		if (!uDepthList || !uSelectCityCount || !uSelectSectorCount || !uSelectDepthLimit || !uSelectStride || !uSelectMaxNeighbors) {
			throw new Error('WebGL2: missing neighbor-extraction select uniforms');
		}
		gl.uniform1i(uDepthList, 0);
		gl.uniform1i(uSelectCityCount, cityCount);
		gl.uniform1i(uSelectSectorCount, sectorCountClamped);
		gl.uniform1i(uSelectDepthLimit, depthLimit);
		gl.uniform1i(uSelectStride, stride);
		gl.uniform1i(uSelectMaxNeighbors, maxNeighbors);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, depthListTexture);
		gl.bindVertexArray(selectVertexArray);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, selectTransformFeedback);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, selectionBuffer);
		gl.enable(gl.RASTERIZER_DISCARD);
		gl.beginTransformFeedback(gl.POINTS);
		gl.drawArrays(gl.POINTS, 0, totalVertices);
		gl.endTransformFeedback();
		gl.disable(gl.RASTERIZER_DISCARD);
		gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
		gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
		gl.bindVertexArray(null);

		const selection = readBackWebGl2Uint32Buffer(gl, gl.ARRAY_BUFFER, selectionBuffer, totalVertices);
		const overlapCandidates = selection.subarray(0, cityCount * stride);
		const overlapCandidateCounts = new Uint32Array(cityCount);
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			overlapCandidateCounts[cityIndex] = selection[cityIndex * perOrigin + stride] ?? 0;
		}

		gl.deleteBuffer(selectionBuffer);
		gl.deleteProgram(selectProgram);
		gl.deleteTransformFeedback(selectTransformFeedback);
		gl.deleteVertexArray(selectVertexArray);
		gl.deleteFramebuffer(depthListFramebuffer);
		gl.deleteFramebuffer(pingFramebuffer);
		gl.deleteFramebuffer(pongFramebuffer);
		gl.deleteTexture(depthListTexture);
		gl.deleteTexture(pingTexture);
		gl.deleteTexture(pongTexture);
		gl.deleteProgram(sectorProgram);
		gl.deleteProgram(reduceProgram);
		gl.deleteBuffer(quadBuffer);
		gl.deleteVertexArray(quadVertexArray);

		return { overlapCandidates, overlapCandidateCounts, coneLengthMeters };
	} finally {
		gl.useProgram(savedProgram as WebGLProgram | null);
		gl.bindVertexArray(savedVertexArray as WebGLVertexArrayObject | null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, savedFramebuffer as WebGLFramebuffer | null);
		gl.viewport(savedViewport[0] ?? 0, savedViewport[1] ?? 0, savedViewport[2] ?? 0, savedViewport[3] ?? 0);
	}
}