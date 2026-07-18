import staticTownWebGpuShaderSource from '$lib/compute/kernels/static-town/webgpu.wgsl?raw';
import staticTownWebGl2VertexSource from '$lib/compute/kernels/static-town/webgl2.vert?raw';
import { assembleStaticTownPrecompute } from '$lib/domain/precompute/static-town-assembly';
import type { PreparedDataset } from '$lib/domain/data';
import type { StaticTownPrecompute } from '$lib/domain/precompute';
import {
	composeWebGl2ShaderSourceWithVersion,
	createWebGl2Buffer,
	createWebGl2FloatTexture2D,
	createWebGl2Program,
	createWebGl2VertexArray,
	readBackWebGl2Float32Buffer,
	stripWebGl2VersionDirective,
} from '$lib/compute/webgl2/pass-utils';
import { getStaticTownCurveControlFloatCount, getStaticTownMatrixFloatCount, getStaticTownPairInvariantFloatCount, getStaticTownSectorIndexCount, STATIC_TOWN_WEBGPU_WORKGROUP_SIZE } from '$lib/compute/shared';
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
const TWO_PI = Math.PI * 2;
const TF_MINIMAL_FRAGMENT = `#version 300 es
precision highp float;
void main() { discard; }
`;

function createBuffer(device: GPUDevice, label: string, data: BufferSource, usage: GPUBufferUsageFlags): GPUBuffer {
	const source = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
	const size = Math.max(4, Math.ceil(source.byteLength / 4) * 4);
	const buffer = device.createBuffer({ label, size, usage, mappedAtCreation: true });
	new Uint8Array(buffer.getMappedRange()).set(source);
	buffer.unmap();
	return buffer;
}

function createEmptyBuffer(device: GPUDevice, label: string, byteLength: number): GPUBuffer {
	return device.createBuffer({ label, size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC });
}

async function readBuffer(device: GPUDevice, source: GPUBuffer, byteLength: number): Promise<ArrayBuffer> {
	const readback = device.createBuffer({ label: 'static-town-readback', size: Math.max(4, byteLength), usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ });
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.unmap();
	readback.destroy();
	return result;
}

function deriveSectors(pairInvariants: Float32Array, sectorCount: number): Uint32Array {
	const sectors = new Uint32Array(pairInvariants.length / 4);
	for (let pairIndex = 0; pairIndex < sectors.length; pairIndex += 1) {
		const azimuth = pairInvariants[pairIndex * 4] ?? 0;
		sectors[pairIndex] = Math.min(sectorCount - 1, Math.floor((azimuth * sectorCount) / TWO_PI));
	}
	return sectors;
}

function composeCityMatrices(interleaved: Float32Array, cityCount: number): Float32Array {
	const result = new Float32Array(cityCount * 16);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const sourceOffset = cityIndex * 20;
		const targetOffset = cityIndex * 16;
		result.set(interleaved.subarray(sourceOffset + 0, sourceOffset + 4), targetOffset + 0);
		result.set(interleaved.subarray(sourceOffset + 4, sourceOffset + 8), targetOffset + 4);
		result.set(interleaved.subarray(sourceOffset + 8, sourceOffset + 12), targetOffset + 8);
		result.set(interleaved.subarray(sourceOffset + 12, sourceOffset + 16), targetOffset + 12);
	}
	return result;
}

function composePairInvariants(interleaved: Float32Array, pairCount: number): Float32Array {
	const result = new Float32Array(pairCount * 4);
	for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
		result.set(interleaved.subarray(pairIndex * 20 + 16, pairIndex * 20 + 20), pairIndex * 4);
	}
	return result;
}

function composeCurveControls(interleaved: Float32Array, pairCount: number): Float32Array {
	const result = new Float32Array(pairCount * 16);
	for (let pairIndex = 0; pairIndex < pairCount; pairIndex += 1) {
		const sourceOffset = pairIndex * 16;
		const targetOffset = pairIndex * 16;
		result.set(interleaved.subarray(sourceOffset + 0, sourceOffset + 4), targetOffset + 0);
		result.set(interleaved.subarray(sourceOffset + 4, sourceOffset + 8), targetOffset + 4);
		result.set(interleaved.subarray(sourceOffset + 8, sourceOffset + 12), targetOffset + 8);
		result.set(interleaved.subarray(sourceOffset + 12, sourceOffset + 16), targetOffset + 12);
	}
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
	const invariantFloats = getStaticTownPairInvariantFloatCount(cityCount);
	const sectorIndexes = getStaticTownSectorIndexCount(cityCount);
	const curveFloats = getStaticTownCurveControlFloatCount(cityCount);
	const cityLonLatBuffer = createBuffer(device, 'static-town-city-lon-lat', cityLonLat, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
	const radiusBits = new Uint32Array(new Float32Array([STATIC_TOWN_EARTH_RADIUS_METERS]).buffer)[0] ?? 0;
	const uniformBuffer = createBuffer(
		device,
		'static-town-uniforms',
		new Uint32Array([cityCount, radiusBits, sectorCount, 0]),
		GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST,
	);
	const matrixBuffer = createEmptyBuffer(device, 'static-town-city-matrices', matrixFloats * Float32Array.BYTES_PER_ELEMENT);
	const invariantBuffer = createEmptyBuffer(device, 'static-town-pair-invariants', invariantFloats * Float32Array.BYTES_PER_ELEMENT);
	const sectorBuffer = createEmptyBuffer(device, 'static-town-pair-sectors', sectorIndexes * Uint32Array.BYTES_PER_ELEMENT);
	const curveBuffer = createEmptyBuffer(device, 'static-town-curve-controls', curveFloats * Float32Array.BYTES_PER_ELEMENT);

	const shaderModule = device.createShaderModule({ label: 'static-town-runtime-webgpu', code: staticTownWebGpuShaderSource });
	const pipeline = await device.createComputePipelineAsync({ label: 'static-town-runtime-webgpu', layout: 'auto', compute: { module: shaderModule, entryPoint: 'main' } });
	const bindGroup = device.createBindGroup({
		label: 'static-town-runtime-webgpu',
		layout: pipeline.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: cityLonLatBuffer } },
			{ binding: 1, resource: { buffer: uniformBuffer } },
			{ binding: 2, resource: { buffer: matrixBuffer } },
			{ binding: 3, resource: { buffer: invariantBuffer } },
			{ binding: 4, resource: { buffer: sectorBuffer } },
			{ binding: 5, resource: { buffer: curveBuffer } },
		],
	});

	const pairCount = cityCount * cityCount;
	const totalWorkgroups = Math.ceil(pairCount / STATIC_TOWN_WEBGPU_WORKGROUP_SIZE);
	const dispatchX = Math.min(totalWorkgroups, MAX_WEBGPU_WORKGROUPS_PER_DISPATCH);
	const dispatchY = Math.ceil(totalWorkgroups / dispatchX);
	const dispatchStride = dispatchX * STATIC_TOWN_WEBGPU_WORKGROUP_SIZE;
	device.queue.writeBuffer(
		uniformBuffer,
		0,
		new Uint32Array([cityCount, radiusBits, sectorCount, dispatchStride]),
	);

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass({ label: 'static-town-runtime-webgpu' });
	pass.setPipeline(pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(dispatchX, dispatchY, 1);
	pass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	const gpuMatrices = new Float32Array(await readBuffer(device, matrixBuffer, matrixFloats * Float32Array.BYTES_PER_ELEMENT));
	const gpuInvariants = new Float32Array(await readBuffer(device, invariantBuffer, invariantFloats * Float32Array.BYTES_PER_ELEMENT));
	const gpuSectors = new Uint32Array(await readBuffer(device, sectorBuffer, sectorIndexes * Uint32Array.BYTES_PER_ELEMENT));
	const gpuCurves = new Float32Array(await readBuffer(device, curveBuffer, curveFloats * Float32Array.BYTES_PER_ELEMENT));

	for (const buffer of [cityLonLatBuffer, uniformBuffer, matrixBuffer, invariantBuffer, sectorBuffer, curveBuffer]) {
		buffer.destroy();
	}

	return assembleStaticTownPrecompute(preparedDataset.datasetKey, cityCount, sectorCount, neighborLimit, {
		cityNed2EcefMatrices: gpuMatrices,
		cityPairInvariants: gpuInvariants,
		cityPairSectorIndexes: gpuSectors,
		cityPairCurveControlsEcef: gpuCurves,
	});
}

export function computeStaticTownPrecomputeWithWebGl2(
	gl: WebGL2RenderingContext,
	preparedDataset: PreparedDataset,
	sectorCount: number,
	neighborLimit: number,
): StaticTownPrecompute {
	const cityCount = preparedDataset.cities.length;
	const pairCount = cityCount * cityCount;
	const cityLonLat = new Float32Array(cityCount * 4);
	for (const city of preparedDataset.cities) {
		cityLonLat[city.cityIndex * 4 + 0] = city.longitudeRadians;
		cityLonLat[city.cityIndex * 4 + 1] = city.latitudeRadians;
	}
	const cityLonLatTexture = createWebGl2FloatTexture2D(gl, gl.RGBA32F, gl.RGBA, cityCount, 1, cityLonLat);
	const program = createWebGl2Program(
		gl,
		composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(staticTownWebGl2VertexSource)),
		TF_MINIMAL_FRAGMENT,
		['outCityMatrix0', 'outCityMatrix1', 'outCityMatrix2', 'outCityMatrix3', 'outPairInvariant'],
		gl.INTERLEAVED_ATTRIBS,
	);
	const curveProgram = createWebGl2Program(
		gl,
		composeWebGl2ShaderSourceWithVersion(stripWebGl2VersionDirective(staticTownWebGl2VertexSource)),
		TF_MINIMAL_FRAGMENT,
		['outCurveA', 'outCurveP', 'outCurveQ', 'outCurveB'],
		gl.INTERLEAVED_ATTRIBS,
	);
	const vertexArray = createWebGl2VertexArray(gl);
	const cityTransformFeedback = gl.createTransformFeedback();
	const curveTransformFeedback = gl.createTransformFeedback();
	if (!cityTransformFeedback || !curveTransformFeedback) throw new Error('WebGL2: failed to create transform feedback');
	const cityPassBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_COPY, new Float32Array(pairCount * 20));
	const curvePassBuffer = createWebGl2Buffer(gl, gl.ARRAY_BUFFER, gl.DYNAMIC_COPY, new Float32Array(pairCount * 16));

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
	gl.drawArrays(gl.POINTS, 0, pairCount);
	gl.endTransformFeedback();
	gl.disable(gl.RASTERIZER_DISCARD);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);

	const cityPass = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, cityPassBuffer, pairCount * 20);
	const gpuMatrices = composeCityMatrices(cityPass, cityCount);
	const gpuInvariants = composePairInvariants(cityPass, pairCount);
	const gpuSectors = deriveSectors(gpuInvariants, sectorCount);

	gl.useProgram(curveProgram);
	const curveUniforms = gl.getUniformLocation(curveProgram, 'u_uniforms');
	const curveCityLonLatLocation = gl.getUniformLocation(curveProgram, 'u_cityLonLat');
	if (!curveUniforms || !curveCityLonLatLocation) throw new Error('WebGL2: missing static-town curve uniforms');
	gl.uniform4f(curveUniforms, cityCount, 6_371_000, sectorCount, 0);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, cityLonLatTexture);
	gl.uniform1i(curveCityLonLatLocation, 0);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, curveTransformFeedback);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, curvePassBuffer);
	gl.enable(gl.RASTERIZER_DISCARD);
	gl.beginTransformFeedback(gl.POINTS);
	gl.drawArrays(gl.POINTS, 0, pairCount);
	gl.endTransformFeedback();
	gl.disable(gl.RASTERIZER_DISCARD);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
	gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
	gl.bindVertexArray(null);

	const cityCurves = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, curvePassBuffer, pairCount * 16);
	const gpuCurves = composeCurveControls(cityCurves, pairCount);

	gl.deleteBuffer(cityPassBuffer);
	gl.deleteBuffer(curvePassBuffer);
	gl.deleteTexture(cityLonLatTexture);
	gl.deleteTransformFeedback(cityTransformFeedback);
	gl.deleteTransformFeedback(curveTransformFeedback);
	gl.deleteVertexArray(vertexArray);
	gl.deleteProgram(program);
	gl.deleteProgram(curveProgram);

	return assembleStaticTownPrecompute(preparedDataset.datasetKey, cityCount, sectorCount, neighborLimit, {
		cityNed2EcefMatrices: gpuMatrices,
		cityPairInvariants: gpuInvariants,
		cityPairSectorIndexes: gpuSectors,
		cityPairCurveControlsEcef: gpuCurves,
	});
}
