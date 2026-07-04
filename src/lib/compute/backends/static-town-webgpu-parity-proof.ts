import staticTownShaderSource from '$lib/compute/kernels/static-town/webgpu.wgsl?raw';
import { ingestDataset, prepareDataset } from '$lib/domain/data';
import { computeStaticTownPrecomputeCpu } from '$lib/domain/precompute/cpu';
import {
	getStaticTownCurveControlFloatCount,
	getStaticTownMatrixFloatCount,
	getStaticTownPairInvariantFloatCount,
	getStaticTownSectorIndexCount,
	STATIC_TOWN_WEBGPU_WORKGROUP_SIZE,
} from '$lib/compute/shared';

interface StaticTownWebGpuParityProofResult {
	readonly success: boolean;
	readonly skipped?: boolean;
	readonly error?: string;
	readonly phases?: Record<string, unknown>;
	readonly maxMatrixDelta?: number;
	readonly maxPairInvariantDelta?: number;
	readonly maxCurveControlDelta?: number;
	readonly mismatchedSectorIndexes?: number;
}

const FLOAT_TOLERANCE = 1.25;
const ANGLE_TOLERANCE = 1e-4;
const GPU_BUFFER_USAGE = {
	MAP_READ: 1,
	COPY_SRC: 4,
	COPY_DST: 8,
	STORAGE: 128,
} as const;
const GPU_MAP_MODE_READ = 1;

function createFixture() {
	return prepareDataset(
		ingestDataset({
			datasetKey: 'static-town-webgpu-proof',
			cities: [
				{ code: 'A', name: 'A', latitudeDegrees: 0, longitudeDegrees: 0 },
				{ code: 'B', name: 'B', latitudeDegrees: 0, longitudeDegrees: 90 },
			],
			edges: [],
		}),
	);
}

function maxDelta(left: ArrayLike<number>, right: ArrayLike<number>): number {
	let result = 0;
	const length = Math.min(left.length, right.length);
	for (let index = 0; index < length; index += 1) {
		result = Math.max(result, Math.abs((left[index] ?? 0) - (right[index] ?? 0)));
	}
	return result;
}

function countMismatches(left: ArrayLike<number>, right: ArrayLike<number>): number {
	let result = 0;
	const length = Math.min(left.length, right.length);
	for (let index = 0; index < length; index += 1) {
		if (left[index] !== right[index]) result += 1;
	}
	return result + Math.abs(left.length - right.length);
}

function createBuffer(device: GPUDevice, label: string, data: BufferSource, usage: GPUBufferUsageFlags): GPUBuffer {
	const source = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
	const size = Math.max(4, Math.ceil(source.byteLength / 4) * 4);
	const buffer = device.createBuffer({ label, size, usage, mappedAtCreation: true });
	new Uint8Array(buffer.getMappedRange()).set(source);
	buffer.unmap();
	return buffer;
}

function createEmptyBuffer(device: GPUDevice, label: string, byteLength: number): GPUBuffer {
	return device.createBuffer({
		label,
		size: Math.max(4, byteLength),
		usage: GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_SRC,
	});
}

async function readBuffer(device: GPUDevice, source: GPUBuffer, byteLength: number): Promise<ArrayBuffer> {
	const readback = device.createBuffer({
		label: 'static-town-readback',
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

export async function runStaticTownWebGpuParityProof(): Promise<StaticTownWebGpuParityProofResult> {
	const phases: Record<string, unknown> = {};
	try {
		const adapter = await navigator.gpu?.requestAdapter();
		phases.adapterFound = adapter ? 'yes' : 'no';
		if (!adapter) return { success: false, skipped: true, error: 'WebGPU adapter unavailable', phases };
		const device = await adapter.requestDevice();
		phases.deviceReady = 'yes';

		const prepared = createFixture();
		const cityCount = prepared.cities.length;
		const sectorCount = 4;
		const cpu = computeStaticTownPrecomputeCpu(prepared, { sectorCount, neighborLimit: 2 });
		const cityLonLat = new Float32Array(cityCount * 2);
		for (const city of prepared.cities) {
			cityLonLat[city.cityIndex * 2] = city.longitudeRadians;
			cityLonLat[city.cityIndex * 2 + 1] = city.latitudeRadians;
		}

		const matrixFloats = getStaticTownMatrixFloatCount(cityCount);
		const invariantFloats = getStaticTownPairInvariantFloatCount(cityCount);
		const sectorIndexes = getStaticTownSectorIndexCount(cityCount);
		const curveFloats = getStaticTownCurveControlFloatCount(cityCount);
		const cityLonLatBuffer = createBuffer(device, 'static-town-city-lon-lat', cityLonLat, GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
		const uniformBuffer = createBuffer(device, 'static-town-uniforms', new Float32Array([cityCount, 6_371_000, sectorCount, 0]), GPU_BUFFER_USAGE.STORAGE | GPU_BUFFER_USAGE.COPY_DST);
		const matrixBuffer = createEmptyBuffer(device, 'static-town-city-matrices', matrixFloats * Float32Array.BYTES_PER_ELEMENT);
		const invariantBuffer = createEmptyBuffer(device, 'static-town-pair-invariants', invariantFloats * Float32Array.BYTES_PER_ELEMENT);
		const sectorBuffer = createEmptyBuffer(device, 'static-town-pair-sectors', sectorIndexes * Uint32Array.BYTES_PER_ELEMENT);
		const curveBuffer = createEmptyBuffer(device, 'static-town-curve-controls', curveFloats * Float32Array.BYTES_PER_ELEMENT);

		const shaderModule = device.createShaderModule({ label: 'static-town-webgpu-proof', code: staticTownShaderSource });
		const pipeline = await device.createComputePipelineAsync({
			label: 'static-town-webgpu-proof',
			layout: 'auto',
			compute: { module: shaderModule, entryPoint: 'main' },
		});
		phases.pipelineReady = 'yes';

		const bindGroup = device.createBindGroup({
			label: 'static-town-webgpu-proof',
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

		const encoder = device.createCommandEncoder();
		const pass = encoder.beginComputePass({ label: 'static-town-webgpu-proof' });
		pass.setPipeline(pipeline);
		pass.setBindGroup(0, bindGroup);
		pass.dispatchWorkgroups(Math.ceil((cityCount * cityCount) / STATIC_TOWN_WEBGPU_WORKGROUP_SIZE));
		pass.end();
		device.queue.submit([encoder.finish()]);
		await device.queue.onSubmittedWorkDone();
		phases.dispatchDone = 'yes';

		const gpuMatrices = new Float32Array(await readBuffer(device, matrixBuffer, matrixFloats * Float32Array.BYTES_PER_ELEMENT));
		const gpuInvariants = new Float32Array(await readBuffer(device, invariantBuffer, invariantFloats * Float32Array.BYTES_PER_ELEMENT));
		const gpuSectors = new Uint32Array(await readBuffer(device, sectorBuffer, sectorIndexes * Uint32Array.BYTES_PER_ELEMENT));
		const gpuCurves = new Float32Array(await readBuffer(device, curveBuffer, curveFloats * Float32Array.BYTES_PER_ELEMENT));

		const maxMatrixDelta = maxDelta(gpuMatrices, cpu.cityNed2EcefMatrices);
		const maxPairInvariantDelta = maxDelta(gpuInvariants, cpu.cityPairInvariants);
		const maxCurveControlDelta = maxDelta(gpuCurves, cpu.cityPairCurveControlsEcef);
		const mismatchedSectorIndexes = countMismatches(gpuSectors, cpu.cityPairSectorIndexes);

		for (const buffer of [cityLonLatBuffer, uniformBuffer, matrixBuffer, invariantBuffer, sectorBuffer, curveBuffer]) {
			buffer.destroy();
		}
		device.destroy();

		return {
			success:
				maxMatrixDelta <= FLOAT_TOLERANCE &&
				maxPairInvariantDelta <= ANGLE_TOLERANCE &&
				maxCurveControlDelta <= FLOAT_TOLERANCE &&
				mismatchedSectorIndexes === 0,
			phases,
			maxMatrixDelta,
			maxPairInvariantDelta,
			maxCurveControlDelta,
			mismatchedSectorIndexes,
		};
	} catch (error) {
		return { success: false, error: error instanceof Error ? error.message : String(error), phases };
	}
}
