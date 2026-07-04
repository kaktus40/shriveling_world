import rawConesShaderSource from '$lib/compute/kernels/raw-cones/webgpu.wgsl?raw';
import { computeRawConePrecomputeCpu } from '$lib/domain/precompute/cpu/raw-cone-cpu';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/precompute';
import { WebGl2ConeGpuEngine } from './webgl2-cone';

interface RawConesParityResult {
	readonly success: boolean;
	readonly skipped?: boolean;
	readonly error?: string;
	readonly maxDelta?: number;
	readonly phases?: Record<string, unknown>;
}

const GPU_BUFFER_USAGE = {
	MAP_READ: 1,
	COPY_SRC: 4,
	COPY_DST: 8,
	STORAGE: 128,
} as const;
const GPU_MAP_MODE_READ = 1;
const CITY_COUNT = 2;
const AZIMUTH_SAMPLE_COUNT = 36;
const CONE_LENGTH_METERS = 1_000;
const ROAD_ALPHA = 0.8;
const FAST_ALPHA = 0.2;
const ATTENUATION_RADIANS = Math.PI / 3;

function buildStaticTown(): StaticTownPrecompute {
	const cityNed2EcefMatrices = new Float32Array(CITY_COUNT * 16);
	for (let cityIndex = 0; cityIndex < CITY_COUNT; cityIndex += 1) {
		const offset = cityIndex * 16;
		cityNed2EcefMatrices[offset] = 1;
		cityNed2EcefMatrices[offset + 5] = 1;
		cityNed2EcefMatrices[offset + 10] = 1;
		cityNed2EcefMatrices[offset + 12] = cityIndex * 1_000;
		cityNed2EcefMatrices[offset + 15] = 1;
	}
	return {
		datasetKey: 'raw-cones-parity',
		cityCount: CITY_COUNT,
		sectorCount: 4,
		neighborLimit: 1,
		cityNed2EcefMatrices,
		cityPairInvariants: new Float32Array(CITY_COUNT * CITY_COUNT * 4),
		cityPairSectorIndexes: new Uint32Array(CITY_COUNT * CITY_COUNT),
		cityPairCurveControlsEcef: new Float32Array(CITY_COUNT * CITY_COUNT * 16),
		overlapCandidates: new Uint32Array(CITY_COUNT),
		overlapCandidateCounts: new Uint32Array(CITY_COUNT),
	};
}

function buildDynamicTown(): DynamicTownPrecompute {
	const seam = Math.PI / 18;
	return {
		datasetKey: 'raw-cones-parity',
		year: 2000,
		roadAlpha: ROAD_ALPHA,
		roadAlphaRadians: new Float32Array([ROAD_ALPHA, ROAD_ALPHA]),
		citiesDict: new Float32Array([0, 1, -1, -1]),
		cityLinks: new Float32Array([seam, FAST_ALPHA, 2 * Math.PI - seam, FAST_ALPHA]),
		cityLinkOffsets: new Uint32Array([0, 2]),
		cityLinkCounts: new Uint32Array([2, 0]),
		cityLinkDestinationIndexes: new Uint32Array([1, 1]),
		cityLinkAzimuthRadians: new Float32Array([seam, 2 * Math.PI - seam]),
		cityLinkAlphaRadians: new Float32Array([FAST_ALPHA, FAST_ALPHA]),
		cityFastestTerrestrialAlphaRadians: new Float32Array([FAST_ALPHA, ROAD_ALPHA]),
	};
}

function maxDelta(left: ArrayLike<number>, right: ArrayLike<number>): number {
	let result = 0;
	for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
		result = Math.max(result, Math.abs((left[index] ?? 0) - (right[index] ?? 0)));
	}
	return result;
}

function createBuffer(
	device: GPUDevice,
	label: string,
	data: ArrayBufferLike | ArrayBufferView<ArrayBufferLike>,
	usage: GPUBufferUsageFlags,
): GPUBuffer {
	const source = isArrayBufferLike(data)
		? new Uint8Array(data)
		: new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
	const size = Math.max(4, Math.ceil(source.byteLength / 4) * 4);
	const buffer = device.createBuffer({ label, size, usage, mappedAtCreation: true });
	new Uint8Array(buffer.getMappedRange()).set(source);
	buffer.unmap();
	return buffer;
}

function isArrayBufferLike(value: ArrayBufferLike | ArrayBufferView<ArrayBufferLike>): value is ArrayBufferLike {
	return value instanceof ArrayBuffer || (typeof SharedArrayBuffer !== 'undefined' && value instanceof SharedArrayBuffer);
}

async function readGpuBuffer(device: GPUDevice, source: GPUBuffer, byteLength: number): Promise<ArrayBuffer> {
	const readback = device.createBuffer({
		label: 'raw-cones-readback',
		size: Math.max(4, byteLength),
		usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ,
	});
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(GPU_MAP_MODE_READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.unmap();
	readback.destroy();
	return result;
}

function buildCpuRawCones() {
	const staticTown = buildStaticTown();
	const dynamicTown = buildDynamicTown();
	return {
		staticTown,
		dynamicTown,
		cpu: computeRawConePrecomputeCpu(staticTown, dynamicTown, {
			shape: 'complex',
			azimuthSampleCount: AZIMUTH_SAMPLE_COUNT,
			coneLengthMeters: CONE_LENGTH_METERS,
			attenuationRadians: ATTENUATION_RADIANS,
		}),
	};
}

export async function runRawConesWebGl2ParityProof(canvas: HTMLCanvasElement): Promise<RawConesParityResult> {
	const phases: Record<string, unknown> = {};
	try {
		const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, desynchronized: true });
		if (!gl) return { success: false, skipped: true, error: 'WebGL2 unavailable', phases };
		phases.context = 'webgl2';
		const { staticTown, dynamicTown, cpu } = buildCpuRawCones();
		const engine = new WebGl2ConeGpuEngine(null as never, gl);
		await engine.prepareRawCones(CITY_COUNT, AZIMUTH_SAMPLE_COUNT, CONE_LENGTH_METERS);
		const gpu = await engine.dispatchRawCones(
			staticTown.cityNed2EcefMatrices,
			dynamicTown.roadAlpha,
			dynamicTown.citiesDict,
			dynamicTown.cityLinks,
			ATTENUATION_RADIANS,
		);
		engine.dispose();
		const delta = maxDelta(cpu.rawConeRimEcef, gpu.rawConeRimEcef);
		return { success: delta <= 0.5, maxDelta: delta, phases };
	} catch (error) {
		return { success: false, error: error instanceof Error ? error.message : String(error), phases };
	}
}

export async function runRawConesWebGpuParityProof(): Promise<RawConesParityResult> {
	const phases: Record<string, unknown> = {};
	try {
		const adapter = await navigator.gpu?.requestAdapter();
		if (!adapter) return { success: false, skipped: true, error: 'WebGPU unavailable', phases };
		const device = await adapter.requestDevice();
		phases.device = 'ready';
		const { staticTown, dynamicTown, cpu } = buildCpuRawCones();
		const totalRays = CITY_COUNT * AZIMUTH_SAMPLE_COUNT;
		const outputByteLength = totalRays * 4 * Float32Array.BYTES_PER_ELEMENT;
		const matricesBuffer = createBuffer(device, 'raw-cones-matrices', staticTown.cityNed2EcefMatrices, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
		const dictBuffer = createBuffer(device, 'raw-cones-dict', dynamicTown.citiesDict, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
		const linksBuffer = createBuffer(device, 'raw-cones-links', dynamicTown.cityLinks, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
		const uniformsBuffer = createBuffer(device, 'raw-cones-uniforms', new Float32Array([
			totalRays,
			CITY_COUNT,
			AZIMUTH_SAMPLE_COUNT,
			CONE_LENGTH_METERS,
			dynamicTown.roadAlpha,
			ATTENUATION_RADIANS,
			0,
			0,
		]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
		const outputBuffer = device.createBuffer({
			label: 'raw-cones-output',
			size: outputByteLength,
			usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC,
		});

		const pipeline = await device.createComputePipelineAsync({
			layout: 'auto',
			compute: { module: device.createShaderModule({ code: rawConesShaderSource }), entryPoint: 'main' },
		});
		const bindGroup = device.createBindGroup({
			layout: pipeline.getBindGroupLayout(0),
			entries: [
				{ binding: 0, resource: { buffer: matricesBuffer } },
				{ binding: 1, resource: { buffer: dictBuffer } },
				{ binding: 2, resource: { buffer: linksBuffer } },
				{ binding: 3, resource: { buffer: uniformsBuffer } },
				{ binding: 4, resource: { buffer: outputBuffer } },
			],
		});
		const encoder = device.createCommandEncoder();
		const pass = encoder.beginComputePass();
		pass.setPipeline(pipeline);
		pass.setBindGroup(0, bindGroup);
		pass.dispatchWorkgroups(Math.ceil(totalRays / 64));
		pass.end();
		device.queue.submit([encoder.finish()]);
		await device.queue.onSubmittedWorkDone();
		const gpu = new Float32Array(await readGpuBuffer(device, outputBuffer, outputByteLength));
		for (const buffer of [matricesBuffer, dictBuffer, linksBuffer, uniformsBuffer, outputBuffer]) buffer.destroy();
		device.destroy();
		const delta = maxDelta(cpu.rawConeRimEcef, gpu);
		return { success: delta <= 0.5, maxDelta: delta, phases };
	} catch (error) {
		return { success: false, error: error instanceof Error ? error.message : String(error), phases };
	}
}
