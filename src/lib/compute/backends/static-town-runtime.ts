// Browser-only: requires Vite ?raw imports for WGSL/GLSL shader sources.
// Deno contexts should use WebGpuRawConeEngine.computeStaticTown() instead.
import staticTownWebGpuShaderSource from '$lib/compute/kernels/static-town/webgpu.wgsl?raw';
import staticTownWebGl2VertexSource from '$lib/compute/kernels/static-town/webgl2.vert?raw';
import type { PreparedDataset, PreparedDatasetWithTimeline } from '$lib/domain/data';
import type { StaticTownPrecompute } from '$lib/domain/precompute';
import { buildCurveInvariantAtlas } from '$lib/domain/precompute/curve-invariant-atlas';
import {
	preparePairwiseTableWebGpu,
	runPairwiseTableWebGpu,
	disposePairwiseTableWebGpu,
	preparePairwiseTableWebGl2,
	runPairwiseTableWebGl2,
	disposePairwiseTableWebGl2,
} from '$lib/compute/backends/pairwise-table-runtime';
import {
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2Buffer,
	createWebGl2FloatTexture2D,
	createWebGl2Program,
	createWebGl2VertexArray,
	readBackWebGl2Float32Buffer,
	stripWebGl2VersionDirective,
} from '$lib/compute/webgl2/pass-utils';
import { getStaticTownMatrixFloatCount, STATIC_TOWN_WEBGPU_WORKGROUP_SIZE } from '$lib/compute/shared';
import { createStaticTownSelectionGpuRunner } from './static-town-selection-gpu';
import { createStaticTownSelectionWebGl2Runner } from './static-town-selection-webgl2';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';

const GPU_BUFFER_USAGE = {
	MAP_READ: 1,
	COPY_SRC: 4,
	COPY_DST: 8,
	STORAGE: 128,
} as const;
const GPU_MAP_MODE_READ = 1;
const MAX_WEBGPU_WORKGROUPS_PER_DISPATCH = 65_535;
const STATIC_TOWN_EARTH_RADIUS_METERS = 6_371_000;
const TF_MINIMAL_FRAGMENT = `#version 300 es
precision highp float;
void main() { discard; }
`;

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
	const readback = device.createBuffer({ label: 'static-town-readback', size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.destroy();
	return result;
}

export async function computeStaticTownPrecomputeWithWebGpu(
	engine: WebGPUEngine,
	preparedDataset: PreparedDataset,
	sectorCount: number,
	neighborLimit: number,
): Promise<StaticTownPrecompute> {
	const device = (engine as WebGPUEngine & { _device: GPUDevice })._device;
	const cityCount = preparedDataset.cities.length;
	const cityLonLat = new Float32Array(cityCount * 2);
	for (const city of preparedDataset.cities) {
		cityLonLat[city.cityIndex * 2] = city.longitudeRadians;
		cityLonLat[city.cityIndex * 2 + 1] = city.latitudeRadians;
	}

	const matrixFloats = getStaticTownMatrixFloatCount(cityCount);
	const cityLonLatBuffer = createBuffer(device, 'static-town-city-lon-lat', cityLonLat, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const radiusBits = new Uint32Array(new Float32Array([STATIC_TOWN_EARTH_RADIUS_METERS]).buffer)[0] ?? 0;
	const uniformBuffer = createBuffer(device, 'static-town-uniforms', new Uint32Array([cityCount, radiusBits, sectorCount, 0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const matrixBuffer = createEmptyBuffer(device, 'static-town-city-matrices', matrixFloats * Float32Array.BYTES_PER_ELEMENT);
	const shaderModule = device.createShaderModule({ label: 'static-town-runtime-webgpu', code: staticTownWebGpuShaderSource });
	const pipeline = await device.createComputePipelineAsync({ label: 'static-town-runtime-webgpu', layout: 'auto', compute: { module: shaderModule, entryPoint: 'main' } });
	const bindGroup = device.createBindGroup({
		label: 'static-town-runtime-webgpu',
		layout: pipeline.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: cityLonLatBuffer } },
			{ binding: 1, resource: { buffer: uniformBuffer } },
			{ binding: 2, resource: { buffer: matrixBuffer } },
		],
	});

	const totalWorkgroups = Math.ceil(cityCount / STATIC_TOWN_WEBGPU_WORKGROUP_SIZE);
	const dispatchX = Math.min(totalWorkgroups, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH);
	const dispatchStride = dispatchX * STATIC_TOWN_WEBGPU_WORKGROUP_SIZE;
	device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([cityCount, radiusBits, sectorCount, dispatchStride]));

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'static-town-runtime-webgpu' });
	pass.setPipeline(pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchX, 1, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	const gpuMatrices = new Float32Array(await readBuffer(device, matrixBuffer, matrixFloats * Float32Array.BYTES_PER_ELEMENT));
	for (const buffer of [cityLonLatBuffer, uniformBuffer, matrixBuffer]) {
		buffer.destroy();
	}

	const pairwisePrepared = await preparePairwiseTableWebGpu(device);
	let pairwiseTable: Awaited<ReturnType<typeof runPairwiseTableWebGpu>> | undefined;
	try {
		pairwiseTable = await runPairwiseTableWebGpu(device, pairwisePrepared, preparedDataset);
	} finally {
		disposePairwiseTableWebGpu(pairwisePrepared);
	}

	const scientificDataset = (preparedDataset as PreparedDatasetWithTimeline).scientificDataset;
	const curveInvariantAtlas = scientificDataset
		? buildCurveInvariantAtlas(pairwiseTable, preparedDataset, scientificDataset)
		: undefined;

	const selectionRunner = await createStaticTownSelectionGpuRunner(device);
	try {
		const selection = await selectionRunner.run({ cityCount, sectorCount }, pairwiseTable, neighborLimit);
		return {
			datasetKey: preparedDataset.datasetKey,
			cityCount,
			sectorCount,
			neighborLimit,
			cityNed2EcefMatrices: gpuMatrices,
			overlapCandidates: selection.overlapCandidates,
			overlapCandidateCounts: selection.overlapCandidateCounts,
			coneLengthMeters: selection.coneLengthMeters,
			pairwiseTable,
			curveInvariantAtlas,
		};
	} finally {
		selectionRunner.dispose();
	}
}

export function computeStaticTownPrecomputeWithWebGl2(
	gl: WebGL2RenderingContext,
	preparedDataset: PreparedDataset,
	sectorCount: number,
	neighborLimit: number,
): StaticTownPrecompute {
	const cityCount = preparedDataset.cities.length;
	const cityLonLat = new Float32Array(cityCount * 4);
	for (const city of preparedDataset.cities) {
		cityLonLat[city.cityIndex * 4 + 0] = city.longitudeRadians;
		cityLonLat[city.cityIndex * 4 + 1] = city.latitudeRadians;
	}
	const cityLonLatTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, cityCount, 1, cityLonLat);
	const program = createWebGl2Program(gl, composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(staticTownWebGl2VertexSource)), TF_MINIMAL_FRAGMENT, ['outCityMatrix0', 'outCityMatrix1', 'outCityMatrix2', 'outCityMatrix3'], gl.INTERLEAVED_ATTRIBS);
	const vertexArray = createWebGl2VertexArray(gl);
	const cityTransformFeedback = gl.createTransformFeedback();
	if (!cityTransformFeedback) throw new Error('WebGL2: failed to create transform feedback');
	const cityPassBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_COPY, new Float32Array(cityCount * 16));

	gl.useProgram(program);
	const uniforms = gl.getUniformLocation(program, 'u_uniforms');
	const cityLonLatLocation = gl.getUniformLocation(program, 'u_cityLonLat');
	if (!uniforms || !cityLonLatLocation) throw new Error('WebGL2: missing static-town uniforms');
	gl.uniform4f(uniforms, cityCount, 6_371_000, sectorCount, 0);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, cityLonLatTexture);
	gl.uniform1i(cityLonLatLocation, 0);
	gl.bindVertexArray(vertexArray);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, cityTransformFeedback);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, cityPassBuffer);
	gl.enable(gl.RASTERIZER_DISCARD);
	gl.beginTransformFeedback(gl.POINTS);
	gl.drawArrays(gl.POINTS, 0, cityCount);
	gl.endTransformFeedback();
	gl.disable(gl.RASTERIZER_DISCARD);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);

	const cityPass = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, cityPassBuffer, cityCount * 16);
	const gpuMatrices = cityPass;
	gl.bindVertexArray(null);

	gl.deleteBuffer(cityPassBuffer);
	gl.deleteTexture(cityLonLatTexture);
	gl.deleteTransformFeedback(cityTransformFeedback);
	gl.deleteVertexArray(vertexArray);
	gl.deleteProgram(program);

	const pairwisePrepared = preparePairwiseTableWebGl2(gl);
	let pairwiseTable: ReturnType<typeof runPairwiseTableWebGl2> | undefined;
	try {
		pairwiseTable = runPairwiseTableWebGl2(gl, pairwisePrepared, preparedDataset);
	} finally {
		disposePairwiseTableWebGl2(pairwisePrepared);
	}

	const scientificDataset = (preparedDataset as PreparedDatasetWithTimeline).scientificDataset;
	const curveInvariantAtlas = scientificDataset
		? buildCurveInvariantAtlas(pairwiseTable, preparedDataset, scientificDataset)
		: undefined;

	const selectionRunner = createStaticTownSelectionWebGl2Runner(gl);
	try {
		const selection = selectionRunner.run({ cityCount, sectorCount }, pairwiseTable, neighborLimit);
		return {
			datasetKey: preparedDataset.datasetKey,
			cityCount,
			sectorCount,
			neighborLimit,
			cityNed2EcefMatrices: gpuMatrices,
			overlapCandidates: selection.overlapCandidates,
			overlapCandidateCounts: selection.overlapCandidateCounts,
			coneLengthMeters: selection.coneLengthMeters,
			pairwiseTable,
			curveInvariantAtlas,
		};
	} finally {
		selectionRunner.dispose();
	}
}
