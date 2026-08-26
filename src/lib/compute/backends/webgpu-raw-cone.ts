// Deno / raw-WebGPU port of WebGpuConeGpuEngine.
// Removes the Babylon.js StorageBuffer / ComputeShader wrappers that add 300×
// dispatch overhead. Uses GPUDevice / GPUBuffer / GPUComputePipeline directly.

import type {
	ConeGpuEngine,
	ConeGpuOutput,
	ConeGpuFusedConesOutput,
	ConeGpuFusedConesNativeOutput,
	ConeGpuFusedConesReadbackOutput,
	ConeIntersectionDispatchOptions,
	ComputeOutputMode,
	NativeConeRimHandle,
	TpaysDispatchInput,
} from './cone-compute-backend';
import type { CombinedRawFinalInputUniforms } from '../shared/final-cone-geometry';
import { WGPU_CONTRACTS } from '../gpu/manifests';
import {
	buildConeRawUniformBlock,
	computeCiseledConeBufferByteLength,
	computeFinalConeGeometryByteLength,
	computeFinalConeUvsByteLength,
	computeRawConeBufferByteLength,
	computeRawRimTextureDimensions,
	CONE_INTERSECTION_UNIFORM_FLOAT_COUNT,
	CONE_RAW_UNIFORM_FLOAT_COUNT,
	COMBINED_RAW_FINAL_UNIFORM_FLOAT_COUNT,
	buildConeIntersectionUniformBlock,
	buildCombinedRawFinalUniformBlock,
} from '../shared/final-cone-geometry';
import {
	buildAnnualConeLinks,
	buildConeLinksFromPrecomputed,
	type AnnualConeSamples,
	type DynamicTownPrecompute,
	type StaticTownPrecompute,
} from '$lib/domain/topology';
import type { PreparedDataset } from '$lib/domain/dataset';
import { createStaticTownSelectionGpuRunner } from './static-town-selection-gpu';
import { preparePairwiseTableWebGpu, runPairwiseTableWebGpu, disposePairwiseTableWebGpu } from './pairwise-table-runtime';
import {
	prepareFilterPhaseWebGpu,
	disposeFilterPhaseWebGpu,
	prepareFilterOutputBuffers,
	disposeFilterOutputBuffers,
	runFilterPhaseWebGpu,
	type GpuResidentAlphaChain,
	type PreparedFilterPhase,
	type FilterOutputBuffers,
} from './edge-alpha-phase-runtime';
import { getStaticTownMatrixFloatCount, STATIC_TOWN_WEBGPU_WORKGROUP_SIZE } from '$lib/compute/shared/static-town-layout';

// GPU buffer usage flags (matching WebGPU GPUBufferUsage)
const GPU_USAGE_STORAGE = 0x80;       // GPUBufferUsage.STORAGE = 128
const GPU_USAGE_READ = 0x1;           // GPUBufferUsage.MAP_READ = 1
const GPU_USAGE_COPY_SRC = 0x4;       // GPUBufferUsage.COPY_SRC = 4
const GPU_USAGE_COPY_DST = 0x8;       // GPUBufferUsage.COPY_DST = 8
const GPU_USAGE_QUERY_RESOLVE = 0x200; // GPUBufferUsage.QUERY_RESOLVE = 512
const GPU_MAP_MODE_READ = 1;          // GPUMapMode.READ = 1

const GPU_WAIT_TIMEOUT_MS = 45000;

function withGpuWatchdog<T>(promise: Promise<T>, label: string): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new Error(`WebGPU watchdog: '${label}' sans réponse après ${GPU_WAIT_TIMEOUT_MS}ms — GPU figé suspecté`)),
			GPU_WAIT_TIMEOUT_MS,
		);
		promise.then(
			(value) => { clearTimeout(timer); resolve(value); },
			(error) => { clearTimeout(timer); reject(error); },
		);
	});
}

const STATIC_TOWN_EARTH_RADIUS_METERS = 6_371_000;
const MAX_WEBGPU_WORKGROUPS_PER_DISPATCH = 65_535;

export interface WebGpuRawConeEngineShaders {
	readonly rawCones: string;
	readonly tpays: string;
	readonly coneIntersections: string;
	readonly finalCones: string;
	readonly projection: string;
	readonly staticTown: string;
}

function dispatchX64(rayCount: number): number {
	return Math.max(Math.ceil(rayCount / 64), 1);
}
function dispatchX128(rayCount: number): number {
	return Math.max(Math.ceil(rayCount / 128), 1);
}

function createBuffer(device: GPUDevice, label: string, data: ArrayBuffer | ArrayBufferView, usage: GPUBufferUsageFlags): GPUBuffer {
	const source = data instanceof ArrayBuffer
		? new Uint8Array(data)
		: new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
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
		usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_SRC | GPU_USAGE_COPY_DST,
	});
}

/** Lightweight wrapper around GPUDevice that mimics the minimal Babylon WebGPUEngine surface. */
export class RawGpuDevice {
	readonly _device: GPUDevice;
	private _renderEncoder: GPUCommandEncoder | null = null;
	private _pendingSubmits: GPUCommandBuffer[] = [];
	private _readbackPool: GPUBuffer[] = [];

	constructor(device: GPUDevice) {
		this._device = device;
	}

	get device(): GPUDevice {
		return this._device;
	}

	flush(): void {
		if (this._renderEncoder) {
			this._pendingSubmits.push(this._renderEncoder.finish());
			this._renderEncoder = null;
		}
		if (this._pendingSubmits.length > 0) {
			this._device.queue.submit(this._pendingSubmits);
			this._pendingSubmits = [];
		}
	}

	get renderEncoder(): GPUCommandEncoder {
		if (!this._renderEncoder) {
			this._renderEncoder = this._device.createCommandEncoder();
		}
		return this._renderEncoder;
	}

	private acquireReadbackBuffer(byteLength: number): GPUBuffer {
		const padded = Math.max(32, Math.ceil(byteLength / 4) * 4);
		const buf = this._readbackPool.pop();
		if (buf && buf.size >= padded) return buf;
		return this._device.createBuffer({
			size: padded,
			usage: GPU_USAGE_COPY_DST | GPU_USAGE_READ,
		});
	}

	releaseReadbackBuffer(buf: GPUBuffer): void {
		if (this._readbackPool.length < 4) this._readbackPool.push(buf);
		else buf.destroy();
	}

	async waitForGpuQueue(): Promise<void> {
		await this._device.queue.onSubmittedWorkDone();
	}

	dispose(): void {
		this.flush();
		for (const buf of this._readbackPool) buf.destroy();
		this._readbackPool = [];
	}
}

/** Raw GPUBuffer wrapper that mimics Babylon's StorageBuffer interface. */
export class RawStorageBuffer {
	buffer: GPUBuffer;
	byteLength: number;

	constructor(
		private device: GPUDevice,
		byteLength: number,
		private usage: number,
		private label: string,
	) {
		const padded = Math.max(32, Math.ceil(byteLength / 4) * 4);
		this.byteLength = padded;
		this.buffer = device.createBuffer({ label, size: padded, usage });
	}

	update(data: Float32Array | Uint32Array | ArrayBuffer | ArrayBufferView): void {
		if (data instanceof ArrayBuffer && data.byteLength === 0) return;
		if (data instanceof Float32Array && data.byteLength === 0) return;
		if (data instanceof Uint32Array && data.byteLength === 0) return;
		const view = data instanceof ArrayBuffer
			? new Uint8Array(data)
			: data instanceof Uint32Array ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
			: data instanceof Float32Array ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
			: new Uint8Array((data as ArrayBufferView).buffer, (data as ArrayBufferView).byteOffset, (data as ArrayBufferView).byteLength);
		if (view.byteLength === 0) return;
		if (view.byteLength > this.byteLength) {
			const padded = Math.max(32, Math.ceil(view.byteLength / 4) * 4);
			const previous = this.buffer;
			this.buffer = this.device.createBuffer({ label: this.label, size: padded, usage: this.usage });
			this.byteLength = padded;
			previous.destroy();
		}
		this.device.queue.writeBuffer(this.buffer, 0, view);
	}

	getBuffer(): { underlyingResource: GPUBuffer; capacity: number } {
		return { underlyingResource: this.buffer, capacity: this.byteLength };
	}

	async read(offset: number, size: number, _buffer?: ArrayBufferView, noDelay: boolean = false): Promise<ArrayBufferView<ArrayBufferLike>> {
		const paddedSize = Math.max(32, Math.ceil(size / 4) * 4);
		const readback = this.device.createBuffer({
			size: paddedSize,
			usage: GPU_USAGE_COPY_DST | GPU_USAGE_READ,
		});
		const encoder = this.device.createCommandEncoder();
		encoder.copyBufferToBuffer(this.buffer, offset, readback, 0, paddedSize);
		this.device.queue.submit([encoder.finish()]);
		await withGpuWatchdog(readback.mapAsync(1), 'RawStorageBuffer.read mapAsync');
		const range = readback.getMappedRange(0, size);
		const result = new Uint8Array(range).slice();
		readback.unmap();
		readback.destroy();
		return new Float32Array(result.buffer);
	}

 	dispose(): void {
 		this.buffer.destroy();
 	}
 }

 function createRawResource(device: GPUDevice, label: string, byteLength: number): RawStorageBuffer {
	return new RawStorageBuffer(
		device,
		byteLength,
		GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
		label,
	);
}

function createAndUploadRaw(device: GPUDevice, label: string, data: Float32Array | Uint32Array): RawStorageBuffer {
	const storage = createRawResource(device, label, data.byteLength);
	storage.update(data);
	return storage;
}

function ceilPadded(byteLength: number): number {
	return Math.max(32, Math.ceil(byteLength / 4) * 4);
}

interface RawConesResources {
	readonly pipeline: { pipeline: GPUComputePipeline; bindGroupLayout: GPUBindGroupLayout; shaderModule: GPUShaderModule };
	readonly cityMatrices: RawStorageBuffer;
	readonly cityLinks: RawStorageBuffer;
	readonly cityLinkRanges: RawStorageBuffer;
	readonly outputRawRim: RawStorageBuffer;
	readonly uniforms: RawStorageBuffer;
	readonly prepared: boolean;
	cityCount: number;
	azimuthSampleCount: number;
}

interface IntersectionsResources {
	readonly pipeline: { pipeline: GPUComputePipeline; bindGroupLayout: GPUBindGroupLayout; shaderModule: GPUShaderModule };
	readonly matrices: RawStorageBuffer;
	readonly candidates: RawStorageBuffer;
	readonly candidateCounts: RawStorageBuffer;
	readonly outputFusedCones: RawStorageBuffer;
	readonly uniforms: RawStorageBuffer;
	readonly prepared: boolean;
	readonly includeDebugMetadata: boolean;
	readonly algorithmMode: number;
	cityCount: number;
	azimuthSampleCount: number;
	neighborLimit: number;
}

interface AnnualResources {
	readonly outputFusedCones: RawStorageBuffer;
}

interface CombinedRawFinalResources {
	readonly pipeline: { pipeline: GPUComputePipeline; bindGroupLayout: GPUBindGroupLayout; shaderModule: GPUShaderModule };
	readonly fused: RawStorageBuffer;
	readonly usesSharedFusedStorage: boolean;
	readonly tPays: RawStorageBuffer;
	readonly cityMatrices: RawStorageBuffer;
	readonly uniforms: RawStorageBuffer;
	readonly outputGeometry: RawStorageBuffer;
	readonly outputUvs: RawStorageBuffer;
	readonly prepared: boolean;
	cityCount: number;
	azimuthSampleCount: number;
}

export class WebGpuRawConeEngine implements ConeGpuEngine {
	readonly profile = 'webgpu' as const;
	readonly device: RawGpuDevice;
	readonly shaders: WebGpuRawConeEngineShaders;

	private pipelineCache = new Map<string, { pipeline: GPUComputePipeline; bindGroupLayout: GPUBindGroupLayout; shaderModule: GPUShaderModule }>();
	private rawConesResources: RawConesResources | null = null;
	private intersectionsResources: IntersectionsResources | null = null;
	private combinedResources: CombinedRawFinalResources | null = null;
	private readonly fusedAnnualResources = new Set<AnnualResources>();
	private fusedHandleToResources = new WeakMap<GPUBuffer, AnnualResources>();
	private staticTownPrecompute: StaticTownPrecompute | null = null;
	private filterPrepared: PreparedFilterPhase | null = null;
	private filterOutputs: FilterOutputBuffers | null = null;

	constructor(device: RawGpuDevice, shaders: WebGpuRawConeEngineShaders) {
		this.device = device;
		this.shaders = shaders;
	}

	async setStaticTownPrecompute(staticTown: StaticTownPrecompute): Promise<void> {
		this.staticTownPrecompute = staticTown;
		if (this.rawConesResources) {
			this.rawConesResources.cityMatrices.update(staticTown.cityNed2EcefMatrices);
		}
		if (this.intersectionsResources) {
			this.intersectionsResources.matrices.update(staticTown.cityNed2EcefMatrices);
			this.intersectionsResources.candidates.update(staticTown.overlapCandidates);
			this.intersectionsResources.candidateCounts.update(staticTown.overlapCandidateCounts);
		}
		if (this.combinedResources) {
			this.combinedResources.cityMatrices.update(staticTown.cityNed2EcefMatrices);
		}
	}

	async computeStaticTown(preparedDataset: PreparedDataset, sectorCount: number, neighborLimit: number): Promise<StaticTownPrecompute> {
		console.log('[SNIFFER] staticTown WebGPU START, cities=', preparedDataset.cities.length);
		const device = this.device.device;
		const cityCount = preparedDataset.cities.length;
		const cityLonLat = new Float32Array(cityCount * 2);
		for (const city of preparedDataset.cities) {
			cityLonLat[city.cityIndex * 2] = city.longitudeRadians;
			cityLonLat[city.cityIndex * 2 + 1] = city.latitudeRadians;
		}

		const matrixFloats = getStaticTownMatrixFloatCount(cityCount);
		const cityLonLatBuffer = createBuffer(device, 'static-town-city-lon-lat', cityLonLat, GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST);
		const radiusBits = new Uint32Array(new Float32Array([STATIC_TOWN_EARTH_RADIUS_METERS]).buffer)[0] ?? 0;
		const uniformBuffer = createBuffer(device, 'static-town-uniforms', new Uint32Array([cityCount, radiusBits, sectorCount, 0]), GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST);
		const matrixBuffer = createEmptyBuffer(device, 'static-town-city-matrices', matrixFloats * Float32Array.BYTES_PER_ELEMENT);
		const shaderModule = device.createShaderModule({ label: 'static-town-runtime-webgpu', code: this.shaders.staticTown });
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
		device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([cityCount, radiusBits, sectorCount, dispatchStride]).buffer);

		const encoder = device.createCommandEncoder();
		const pass = encoder.beginComputePass({ label: 'static-town-runtime-webgpu' });
		pass.setPipeline(pipeline);
		pass.setBindGroup(0, bindGroup);
		pass.dispatchWorkgroups(dispatchX, 1, 1);
		pass.end();
		device.queue.submit([encoder.finish()]);
		await withGpuWatchdog(device.queue.onSubmittedWorkDone(), 'static-town onSubmittedWorkDone');

		const readback = device.createBuffer({
			label: 'static-town-readback',
			size: Math.max(4, matrixFloats * Float32Array.BYTES_PER_ELEMENT),
			usage: GPU_USAGE_COPY_DST | GPU_USAGE_READ,
		});
		const enc2 = device.createCommandEncoder();
		enc2.copyBufferToBuffer(matrixBuffer, 0, readback, 0, Math.max(4, matrixFloats * 4));
		device.queue.submit([enc2.finish()]);
		await withGpuWatchdog(readback.mapAsync(GPU_MAP_MODE_READ), 'static-town matrices mapAsync');
		const gpuMatrices = new Float32Array(readback.getMappedRange().slice(0, matrixFloats * 4));
		readback.unmap();

		for (const buffer of [cityLonLatBuffer, uniformBuffer, matrixBuffer]) {
			buffer.destroy();
		}

		const pairwisePrepared = await preparePairwiseTableWebGpu(device);
		let pairwiseTable: Awaited<ReturnType<typeof runPairwiseTableWebGpu>>;
		try {
			pairwiseTable = await runPairwiseTableWebGpu(device, pairwisePrepared, preparedDataset);
		} finally {
			disposePairwiseTableWebGpu(pairwisePrepared);
		}

		const selectionRunner = await createStaticTownSelectionGpuRunner(device);
		const selection = await (async () => {
			try {
				return await selectionRunner.run({ cityCount, sectorCount }, pairwiseTable, neighborLimit);
			} finally {
				selectionRunner.dispose();
			}
		})();
		this.staticTownPrecompute = {
			datasetKey: preparedDataset.datasetKey,
			cityCount,
			sectorCount,
			neighborLimit,
			cityNed2EcefMatrices: gpuMatrices,
			overlapCandidates: selection.overlapCandidates,
			overlapCandidateCounts: selection.overlapCandidateCounts,
			coneLengthMeters: selection.coneLengthMeters,
			pairwiseTable,
		};
		await this.setStaticTownPrecompute(this.staticTownPrecompute);
		console.log('[SNIFFER] staticTown WebGPU: selection DONE');
		return this.staticTownPrecompute;
	}

	disposeResources(): void {
		this.disposeRawCones();
		this.disposeConeIntersections();
		this.disposeFinalCones();
		this.disposeFusedAnnualResources();
	}

	private createComputePipeline(wgsl: string, label: string): { pipeline: GPUComputePipeline; bindGroupLayout: GPUBindGroupLayout; shaderModule: GPUShaderModule } {
		const cached = this.pipelineCache.get(wgsl);
		if (cached) return cached;
		const module = this.device.device.createShaderModule({ label, code: wgsl });
		const pipeline = this.device.device.createComputePipeline({
			label,
			layout: 'auto',
			compute: { module, entryPoint: 'main' },
		});
		const bindGroupLayout = pipeline.getBindGroupLayout(0);
		const result = { pipeline, bindGroupLayout, shaderModule: module };
		this.pipelineCache.set(wgsl, result);
		return result;
	}

	private async readStorageBuffer(storage: RawStorageBuffer, byteLength: number): Promise<ArrayBuffer> {
		const view = await storage.read(0, byteLength, undefined, true);
		const buf = view.buffer as ArrayBuffer;
		return buf.slice(view.byteOffset, view.byteOffset + view.byteLength);
	}

	private async waitForGpuQueue(): Promise<void> {
		await withGpuWatchdog(this.device.waitForGpuQueue(), 'waitForGpuQueue');
	}

	private async readTimestampBuffer(buffer: GPUBuffer, queryCount = 2): Promise<number | undefined> {
		await withGpuWatchdog(buffer.mapAsync(GPU_MAP_MODE_READ), 'timestamp mapAsync');
		const array = new BigUint64Array(buffer.getMappedRange());
		const beginTicks = Number(array[0]);
		const endTicks = Number(array[queryCount - 1]);
		buffer.unmap();
		const deltaTicks = endTicks - beginTicks;
		if (deltaTicks <= 0) return undefined;
		const resolution = this.device.device.limits.timestampPeriod ?? 1;
		return deltaTicks * resolution / 1e6;
	}

	private async resolveAndReadTimestamps(encoder: GPUCommandEncoder, querySet: GPUQuerySet, queryCount: number): Promise<number | undefined> {
		const byteLength = queryCount * 8;
		const resolveBuffer = this.device.device.createBuffer({
			size: byteLength,
			usage: GPU_USAGE_QUERY_RESOLVE | GPU_USAGE_COPY_SRC,
		});
		const readBuffer = this.device.device.createBuffer({
			size: byteLength,
			usage: GPU_USAGE_COPY_DST | GPU_USAGE_READ,
		});
		encoder.resolveQuerySet(querySet, 0, queryCount, resolveBuffer, 0);
		encoder.copyBufferToBuffer(resolveBuffer, 0, readBuffer, 0, byteLength);
		this.device.device.queue.submit([encoder.finish()]);
		await this.waitForGpuQueue();
		const ms = await this.readTimestampBuffer(readBuffer, queryCount);
		resolveBuffer.destroy();
		readBuffer.destroy();
		querySet.destroy();
		return ms;
	}

	private makeBindGroup(pipeline: { pipeline: GPUComputePipeline; bindGroupLayout: GPUBindGroupLayout }, entries: { binding: number; buffer: GPUBuffer }[]): GPUBindGroup {
		return this.device.device.createBindGroup({
			layout: pipeline.bindGroupLayout,
			entries: entries.map(e => ({ binding: e.binding, resource: { buffer: e.buffer } })),
		});
	}

	// ── TPays ──────────────────────────────────────────────────────────────

	async dispatchTpays(input: TpaysDispatchInput): Promise<Float32Array> {
		const cityCount = input.preparedDataset.cities.length;
		const azimuthSampleCount = input.azimuthSampleCount;
		const rayCount = cityCount * azimuthSampleCount;
		if (cityCount === 0 || azimuthSampleCount <= 0) {
			return new Float32Array(0);
		}

		const hasContourData =
			input.cityContourIndexes.length >= cityCount &&
			input.countryContourNVectorBuffer.length > 0 &&
			input.countryContourOffsets.length > 0 &&
			input.countryContourSizes.length > 0;
		if (!hasContourData) {
			return new Float32Array(rayCount).fill(Math.PI * 6_371_000);
		}

		const cityData = new Float32Array(cityCount * 4);
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			const city = input.preparedDataset.cities[cityIndex];
			if (!city) continue;
			const offset = cityIndex * 4;
			cityData[offset] = city.longitudeRadians;
			cityData[offset + 1] = city.latitudeRadians;
			cityData[offset + 2] = input.cityContourIndexes[cityIndex] ?? -1;
			cityData[offset + 3] = 0;
		}

		const contourCount = input.countryContourOffsets.length;
		const contourMeta = new Float32Array(contourCount * 4);
		for (let contourIndex = 0; contourIndex < contourCount; contourIndex += 1) {
			const offset = contourIndex * 4;
			contourMeta[offset] = input.countryContourOffsets[contourIndex] ?? -1;
			contourMeta[offset + 1] = input.countryContourSizes[contourIndex] ?? 0;
			contourMeta[offset + 2] = 0;
			contourMeta[offset + 3] = 0;
		}

		const pipeline = this.createComputePipeline(this.shaders.tpays, 'tpays');
		const cityDataStorage = createAndUploadRaw(this.device.device, 'tpays-city-data', cityData);
		const contourMetaStorage = createAndUploadRaw(this.device.device, 'tpays-contour-meta', contourMeta);
		const contourNVectorStorage = createAndUploadRaw(this.device.device, 'tpays-contour-nvectors', input.countryContourNVectorBuffer);
		const uniformStorage = createAndUploadRaw(this.device.device, 'tpays-uniforms', new Float32Array([azimuthSampleCount, cityCount, contourCount, 0]));
		const outputStorage = createRawResource(this.device.device, 'tpays-output', rayCount * Float32Array.BYTES_PER_ELEMENT);

		const bindGroup = this.makeBindGroup(pipeline, [
			{ binding: WGPU_CONTRACTS.TPAYS_RAY_CAST.city_data, buffer: cityDataStorage.buffer },
			{ binding: WGPU_CONTRACTS.TPAYS_RAY_CAST.contour_meta, buffer: contourMetaStorage.buffer },
			{ binding: WGPU_CONTRACTS.TPAYS_RAY_CAST.contour_nvectors, buffer: contourNVectorStorage.buffer },
			{ binding: WGPU_CONTRACTS.TPAYS_RAY_CAST.uniforms, buffer: uniformStorage.buffer },
			{ binding: WGPU_CONTRACTS.TPAYS_RAY_CAST.output_t_pays, buffer: outputStorage.buffer },
		]);

		const encoder = this.device.device.createCommandEncoder();
		const pass = encoder.beginComputePass({ label: 'tpays' });
		pass.setPipeline(pipeline.pipeline);
		pass.setBindGroup(0, bindGroup);
		pass.dispatchWorkgroups(dispatchX64(rayCount), 1, 1);
		pass.end();
		this.device.device.queue.submit([encoder.finish()]);

		const data = await this.readStorageBuffer(outputStorage, rayCount * Float32Array.BYTES_PER_ELEMENT);
		const result = new Float32Array(data, 0, rayCount);

		for (const buf of [cityDataStorage, contourMetaStorage, contourNVectorStorage, uniformStorage, outputStorage]) {
			buf.dispose();
		}

		return result;
	}

	// ── Raw cones ──────────────────────────────────────────────────────────

	async prepareRawCones(cityCount: number, azimuthSampleCount: number): Promise<void> {
		if (
			this.rawConesResources
			&& this.rawConesResources.cityCount === cityCount
			&& this.rawConesResources.azimuthSampleCount === azimuthSampleCount
		) {
			return;
		}
		this.disposeRawCones();

		const outputByteLength = ceilPadded(computeRawConeBufferByteLength(cityCount, azimuthSampleCount));
		const pipeline = this.createComputePipeline(this.shaders.rawCones, 'raw-cones');

		const outputRawRim = new RawStorageBuffer(
			this.device.device,
			outputByteLength,
			GPU_USAGE_STORAGE | GPU_USAGE_COPY_SRC | GPU_USAGE_COPY_DST,
			'raw-cones-output',
		);

		const cityMatrices = createAndUploadRaw(this.device.device, 'raw-cones-city-matrices',
			this.staticTownPrecompute?.cityNed2EcefMatrices.subarray(0, cityCount * 16) ?? new Float32Array(cityCount * 16),
		);
		const cityLinks = createAndUploadRaw(this.device.device, 'raw-cones-city-links', new Float32Array(0));
		const cityLinkRanges = createRawResource(this.device.device, 'raw-cones-city-link-ranges', cityCount * 2 * Uint32Array.BYTES_PER_ELEMENT);
		const uniforms = new RawStorageBuffer(
			this.device.device,
			CONE_RAW_UNIFORM_FLOAT_COUNT * 4,
			GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST,
			'raw-cones-uniforms',
		);
		uniforms.update(new Float32Array(CONE_RAW_UNIFORM_FLOAT_COUNT));

		this.rawConesResources = {
			pipeline,
			cityMatrices,
			cityLinks,
			cityLinkRanges,
			outputRawRim,
			uniforms,
			prepared: true,
			cityCount,
			azimuthSampleCount,
		};
	}

	// ── Cone intersections ─────────────────────────────────────────────────

	async prepareConeIntersections(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: { includeDebugMetadata?: boolean; algorithmMode?: number },
	): Promise<void> {
		const includeDebugMetadata = options?.includeDebugMetadata === true;
		const algorithmMode = options?.algorithmMode ?? 1;
		if (
			this.intersectionsResources
			&& this.intersectionsResources.cityCount === cityCount
			&& this.intersectionsResources.azimuthSampleCount === azimuthSampleCount
			&& this.intersectionsResources.neighborLimit === neighborLimit
			&& this.intersectionsResources.algorithmMode === algorithmMode
			&& this.intersectionsResources.includeDebugMetadata === includeDebugMetadata
		) {
			return;
		}
		this.disposeConeIntersections();

		const pipeline = this.createComputePipeline(this.shaders.coneIntersections, 'cone-intersections');

		const matrices = createAndUploadRaw(this.device.device, 'intersections-matrices',
			this.staticTownPrecompute?.cityNed2EcefMatrices.subarray(0, cityCount * 16) ?? new Float32Array(cityCount * 16),
		);
		const candidates = createAndUploadRaw(this.device.device, 'intersections-candidates',
			this.staticTownPrecompute?.overlapCandidates.subarray(0, cityCount * neighborLimit) ?? new Uint32Array(cityCount * neighborLimit),
		);
		const candidateCounts = createAndUploadRaw(this.device.device, 'intersections-counts',
			this.staticTownPrecompute?.overlapCandidateCounts.subarray(0, cityCount) ?? new Uint32Array(cityCount),
		);

		const outputFusedConesByteLength = ceilPadded(computeCiseledConeBufferByteLength(cityCount, azimuthSampleCount));
		const outputFusedCones = new RawStorageBuffer(
			this.device.device,
			outputFusedConesByteLength,
			GPU_USAGE_STORAGE | GPU_USAGE_COPY_SRC | GPU_USAGE_COPY_DST,
			'intersections-fused-cones',
		);

		const uniforms = new RawStorageBuffer(
			this.device.device,
			CONE_INTERSECTION_UNIFORM_FLOAT_COUNT * 4,
			GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST,
			'intersections-uniforms',
		);
		uniforms.update(new Float32Array(CONE_INTERSECTION_UNIFORM_FLOAT_COUNT));

		this.intersectionsResources = {
			pipeline,
			matrices,
			candidates,
			candidateCounts,
			outputFusedCones,
			uniforms,
			prepared: true,
			includeDebugMetadata,
			algorithmMode,
			cityCount,
			azimuthSampleCount,
			neighborLimit,
		};
	}

	// ── Fused cones ────────────────────────────────────────────────────────

	async prepareFusedCones(
		cityCount: number,
		azimuthSampleCount: number,
		neighborLimit: number,
		options?: ConeIntersectionDispatchOptions,
	): Promise<void> {
		await this.prepareRawCones(cityCount, azimuthSampleCount);
		await this.prepareConeIntersections(cityCount, azimuthSampleCount, neighborLimit, options);
		if (!this.filterPrepared) {
			this.filterPrepared = await prepareFilterPhaseWebGpu(this.device.device);
		}
	}

	async dispatchFusedCones(
		staticTown: StaticTownPrecompute,
		dynamicTown: DynamicTownPrecompute,
		coneLengthMeters: number,
		annualConeSamples?: AnnualConeSamples,
		attenuationRadians?: number,
		options?: {
			readonly mode?: ComputeOutputMode;
			readonly gpuResidentAlphaChain?: GpuResidentAlphaChain;
			readonly yearIndex?: number;
		},
	): Promise<ConeGpuFusedConesOutput> {
		const raw = this.rawConesResources;
		const inter = this.intersectionsResources;
		if (!raw || !inter) throw new Error('Fused-cones GPU engine not prepared');

		const cityCount = Math.min(staticTown.cityNed2EcefMatrices.length / 16, Math.floor(dynamicTown.cityLinkRanges.length / 2));
		const rayCount = cityCount * raw.azimuthSampleCount;
		const rawRimTextureDimensions = computeRawRimTextureDimensions(cityCount, raw.azimuthSampleCount, Number.MAX_SAFE_INTEGER);

		const useGpuFilter = options?.gpuResidentAlphaChain && options.yearIndex !== undefined
			&& this.filterPrepared;

		if (useGpuFilter && !this.filterOutputs) {
			this.filterOutputs = prepareFilterOutputBuffers(
				this.device.device,
				options!.gpuResidentAlphaChain!.totalEdges,
				options!.gpuResidentAlphaChain!.cityCount,
			);
		}

		let cityLinksBuffer: GPUBuffer;
		let cityLinkRangesBuffer: GPUBuffer;
		let filterUniformBuffer: GPUBuffer | undefined;

		const encoder = this.device.device.createCommandEncoder();

		if (useGpuFilter) {
			filterUniformBuffer = runFilterPhaseWebGpu(
				this.device.device,
				this.filterPrepared!,
				options!.gpuResidentAlphaChain!,
				options!.yearIndex!,
				this.filterOutputs!,
				encoder,
			) as GPUBuffer | undefined;
			cityLinksBuffer = this.filterOutputs!.terrestrialLinks;
			cityLinkRangesBuffer = this.filterOutputs!.cityLinkRanges;
		} else {
			const sortedLinks = annualConeSamples
				? buildAnnualConeLinks(annualConeSamples, dynamicTown.roadAlpha)
				: buildConeLinksFromPrecomputed(dynamicTown.terrestrialLinks, dynamicTown.cityLinkRanges);
			raw.cityLinks.update(sortedLinks.terrestrialLinks);
			raw.cityLinkRanges.update(sortedLinks.cityLinkRanges);
			cityLinksBuffer = raw.cityLinks.buffer;
			cityLinkRangesBuffer = raw.cityLinkRanges.buffer;
		}

		raw.uniforms.update(
			buildConeRawUniformBlock(
				cityCount, raw.azimuthSampleCount, coneLengthMeters, dynamicTown.roadAlpha,
				attenuationRadians ?? 0.2617993878,
				rawRimTextureDimensions.width, rawRimTextureDimensions.height,
			),
		);

		const rawBindGroup = this.makeBindGroup(raw.pipeline, [
			{ binding: WGPU_CONTRACTS.RAW_CONES.uniforms, buffer: raw.uniforms.buffer },
			{ binding: WGPU_CONTRACTS.RAW_CONES.city_matrices, buffer: raw.cityMatrices.buffer },
			{ binding: WGPU_CONTRACTS.RAW_CONES.city_links, buffer: cityLinksBuffer },
			{ binding: WGPU_CONTRACTS.RAW_CONES.city_link_ranges, buffer: cityLinkRangesBuffer },
			{ binding: WGPU_CONTRACTS.RAW_CONES.fused_cones, buffer: raw.outputRawRim.buffer },
		]);
		const useGpuTiming = this.device.device.features.has('timestamp-query');
		const timestampQuerySet = useGpuTiming
			? this.device.device.createQuerySet({ type: 'timestamp', count: 2 })
			: undefined;
		const passA = encoder.beginComputePass(
			timestampQuerySet
				? { label: 'fused-raw-cones', timestampWrites: { querySet: timestampQuerySet, beginningOfPassWriteIndex: 0 } }
				: { label: 'fused-raw-cones' },
		);
		passA.setPipeline(raw.pipeline.pipeline);
		passA.setBindGroup(0, rawBindGroup);
		passA.dispatchWorkgroups(dispatchX64(rayCount), 1, 1);
		passA.end();

		// ── Pass B: intersections ──
		inter.matrices.update(staticTown.cityNed2EcefMatrices.subarray(0, cityCount * 16));
		inter.uniforms.update(
			buildConeIntersectionUniformBlock(inter.cityCount, inter.azimuthSampleCount, inter.neighborLimit, inter.algorithmMode),
		);

		const isNativeMode = options?.mode !== 'readback';
		const outputStorage = isNativeMode
			? inter.outputFusedCones
			: new RawStorageBuffer(
				this.device.device,
				ceilPadded(computeCiseledConeBufferByteLength(cityCount, raw.azimuthSampleCount)),
				GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
				'fused-cones-tmp',
			);

		const interBindGroup = this.makeBindGroup(inter.pipeline, [
			{ binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.city_matrices, buffer: inter.matrices.buffer },
			{ binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.fused_cones, buffer: raw.outputRawRim.buffer },
			{ binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.overlap_candidates, buffer: inter.candidates.buffer },
			{ binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.overlap_candidate_counts, buffer: inter.candidateCounts.buffer },
			{ binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.uniforms, buffer: inter.uniforms.buffer },
			{ binding: WGPU_CONTRACTS.CONE_INTERSECTIONS.fused_cones_output, buffer: outputStorage.buffer },
		]);

		const passB = encoder.beginComputePass(
			timestampQuerySet
				? { label: 'fused-intersections', timestampWrites: { querySet: timestampQuerySet, endOfPassWriteIndex: 1 } }
				: { label: 'fused-intersections' },
		);
		passB.setPipeline(inter.pipeline.pipeline);
		passB.setBindGroup(0, interBindGroup);
		passB.dispatchWorkgroups(dispatchX128(rayCount), 1, 1);
		passB.end();

		let gpuTimingsMs: number | undefined;
		if (useGpuTiming && timestampQuerySet) {
			gpuTimingsMs = await this.resolveAndReadTimestamps(encoder, timestampQuerySet, 2);
		} else {
			this.device.device.queue.submit([encoder.finish()]);
			await this.waitForGpuQueue();
		}
		filterUniformBuffer?.destroy();

		if (isNativeMode) {
			const annual: AnnualResources = { outputFusedCones: outputStorage };
			this.fusedAnnualResources.add(annual);
			this.fusedHandleToResources.set(outputStorage.buffer, annual);
			const handle: NativeConeRimHandle = {
				kind: 'native',
				dataBuffer: outputStorage.getBuffer() as any,
				vertexCount: rayCount * 4,
			};
			return {
				kind: 'native',
				cityCount,
				azimuthSampleCount: raw.azimuthSampleCount,
				coneLengthMeters,
				attenuationRadians: attenuationRadians ?? 0.2617993878,
				fusedCones: handle,
				gpuTimingsMs,
			};
		}

		const ciseledByteLength = computeCiseledConeBufferByteLength(cityCount, raw.azimuthSampleCount);
		const fusedData = await this.readStorageBuffer(outputStorage, ciseledByteLength);
		outputStorage.dispose();
		return {
			kind: 'readback',
			cityCount,
			azimuthSampleCount: raw.azimuthSampleCount,
			coneLengthMeters,
			attenuationRadians: attenuationRadians ?? 0.2617993878,
			fusedCones: new Float32Array(fusedData, 0, rayCount * 4),
			gpuTimingsMs,
		};
	}

	releaseFusedCones(fusedCones: NativeConeRimHandle): void {
		if ('dataBuffer' in fusedCones) {
			const buf = (fusedCones as any).dataBuffer;
			const key = buf?.underlyingResource ?? buf;
			const annual = this.fusedHandleToResources.get(key as GPUBuffer);
			if (annual) {
				annual.outputFusedCones.dispose();
				this.fusedHandleToResources.delete(key as GPUBuffer);
				this.fusedAnnualResources.delete(annual);
			}
		}
	}

	async readbackFusedCones(handle: NativeConeRimHandle, cityCount: number, azimuthSampleCount: number): Promise<Float32Array> {
		if (!('dataBuffer' in handle)) {
			throw new Error('readbackFusedCones: handle is not a WebGPU native handle');
		}
		const buf = (handle as any).dataBuffer;
		const key = buf?.underlyingResource ?? buf;
		const annual = this.fusedHandleToResources.get(key as GPUBuffer);
		if (!annual) {
			throw new Error('readbackFusedCones: no resources found for handle');
		}
		const rayCount = cityCount * azimuthSampleCount;
		const byteLength = rayCount * 4 * Float32Array.BYTES_PER_ELEMENT;
		const data = await this.readStorageBuffer(annual.outputFusedCones, byteLength);
		return new Float32Array(data, 0, rayCount * 4);
	}

	async readbackRawRim(cityCount: number, azimuthSampleCount: number): Promise<Float32Array> {
		const raw = this.rawConesResources;
		if (!raw) {
			throw new Error('Raw cones not prepared - call prepareRawCones first');
		}
		const rayCount = cityCount * azimuthSampleCount;
		const byteLength = rayCount * 4 * Float32Array.BYTES_PER_ELEMENT;
		const data = await this.readStorageBuffer(raw.outputRawRim, byteLength);
		return new Float32Array(data, 0, rayCount * 4);
	}

	private disposeFusedAnnualResources(): void {
		for (const annual of this.fusedAnnualResources) {
			annual.outputFusedCones.dispose();
		}
		this.fusedAnnualResources.clear();
		this.fusedHandleToResources = new WeakMap();
	}

	// ── Final cones ────────────────────────────────────────────────────────

	async prepareFinalCones(cityCount: number, azimuthSampleCount: number): Promise<void> {
		if (
			this.combinedResources
			&& this.combinedResources.cityCount === cityCount
			&& this.combinedResources.azimuthSampleCount === azimuthSampleCount
		) {
			return;
		}
		this.disposeFinalCones();

		const rayCount = cityCount * azimuthSampleCount;
		const geometryByteLength = computeFinalConeGeometryByteLength(cityCount, azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(cityCount, azimuthSampleCount);

		const usesSharedFusedStorage = !!this.rawConesResources
			&& this.rawConesResources.cityCount === cityCount
			&& this.rawConesResources.azimuthSampleCount === azimuthSampleCount;
		const fusedStorage = usesSharedFusedStorage
			? this.rawConesResources!.outputRawRim
				: new RawStorageBuffer(
				this.device.device,
				ceilPadded(rayCount * 4 * Float32Array.BYTES_PER_ELEMENT),
				GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
				'combined-fused',
			);
		const tPaysStorage = new RawStorageBuffer(
			this.device.device,
			ceilPadded(rayCount * Float32Array.BYTES_PER_ELEMENT),
			GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
			'combined-tpays',
		);
		const cityMatricesStorage = new RawStorageBuffer(
			this.device.device,
			ceilPadded(cityCount * 16 * 4),
			GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
			'combined-city-matrices',
		);
		if (this.staticTownPrecompute) {
			cityMatricesStorage.update(this.staticTownPrecompute.cityNed2EcefMatrices.subarray(0, cityCount * 16));
		}
		const uniforms = new RawStorageBuffer(
			this.device.device,
			COMBINED_RAW_FINAL_UNIFORM_FLOAT_COUNT * 4,
			GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST,
			'combined-uniforms',
		);
		uniforms.update(new Float32Array(COMBINED_RAW_FINAL_UNIFORM_FLOAT_COUNT));

		const outputGeometry = new RawStorageBuffer(
			this.device.device,
			ceilPadded(geometryByteLength),
			GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
			'combined-output-geometry',
		);
		const outputUvs = new RawStorageBuffer(
			this.device.device,
			ceilPadded(uvsByteLength),
			GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
			'combined-output-uvs',
		);

		const pipeline = this.createComputePipeline(
			this.shaders.projection + '\n' + this.shaders.finalCones,
			'final-cones',
		);

		this.combinedResources = {
			pipeline,
			fused: fusedStorage,
			usesSharedFusedStorage,
			tPays: tPaysStorage,
			cityMatrices: cityMatricesStorage,
			uniforms,
			outputGeometry,
			outputUvs,
			prepared: true,
			cityCount,
			azimuthSampleCount,
		};
	}

	async dispatchFinalCones(
		fusedCones: Float32Array | ConeGpuFusedConesOutput | undefined,
		tPays: Float32Array,
		cityMatrices: Float32Array,
		uniforms: CombinedRawFinalInputUniforms,
		options?: { readonly mode?: ComputeOutputMode },
	): Promise<ConeGpuOutput> {
		const r = this.combinedResources;
		if (!r) throw new Error('Combined raw+final GPU engine not prepared');

		const rayCount = r.cityCount * r.azimuthSampleCount;

		const fusedNative = !!fusedCones && typeof fusedCones === 'object' && 'kind' in fusedCones && fusedCones.kind === 'native';
		let fusedStorage: RawStorageBuffer;
		if (fusedNative) {
			const handle = (fusedCones as ConeGpuFusedConesNativeOutput).fusedCones;
			if ('dataBuffer' in handle) {
				const buf = (handle as any).dataBuffer;
				const key = buf?.underlyingResource ?? buf;
				const annual = this.fusedHandleToResources.get(key as GPUBuffer);
				if (annual) { fusedStorage = annual.outputFusedCones; }
				else throw new Error('Final cones needs a native fused-cones storage handle');
			} else {
				throw new Error('Final cones WebGPU needs a native fused-cones storage handle');
			}
		} else {
			fusedStorage = r.fused;
			if (fusedCones instanceof Float32Array) {
				r.fused.update(fusedCones);
			} else if (fusedCones && typeof fusedCones === 'object' && 'fusedCones' in fusedCones) {
				const data = (fusedCones as ConeGpuFusedConesReadbackOutput).fusedCones;
				r.fused.update(data);
			}
		}

		r.tPays.update(tPays);
		r.cityMatrices.update(cityMatrices);
		r.uniforms.update(buildCombinedRawFinalUniformBlock(uniforms));

		const bindGroup = this.makeBindGroup(r.pipeline, [
			{ binding: WGPU_CONTRACTS.FINAL_CONES.uniforms, buffer: r.uniforms.buffer },
			{ binding: WGPU_CONTRACTS.FINAL_CONES.city_matrices, buffer: r.cityMatrices.buffer },
			{ binding: WGPU_CONTRACTS.FINAL_CONES.fused_cones, buffer: fusedStorage.buffer },
			{ binding: WGPU_CONTRACTS.FINAL_CONES.t_pays, buffer: r.tPays.buffer },
			{ binding: WGPU_CONTRACTS.FINAL_CONES.output_geometry, buffer: r.outputGeometry.buffer },
			{ binding: WGPU_CONTRACTS.FINAL_CONES.output_uvs, buffer: r.outputUvs.buffer },
		]);

		const encoder = this.device.device.createCommandEncoder();
		const useGpuTiming = this.device.device.features.has('timestamp-query');
		const timestampQuerySet = useGpuTiming
			? this.device.device.createQuerySet({ type: 'timestamp', count: 2 })
			: undefined;
		const pass = encoder.beginComputePass(
			timestampQuerySet
				? { label: 'final-cones', timestampWrites: { querySet: timestampQuerySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } }
				: { label: 'final-cones' },
		);
		pass.setPipeline(r.pipeline.pipeline);
		pass.setBindGroup(0, bindGroup);
		pass.dispatchWorkgroups(dispatchX64(rayCount), 1, 1);
		pass.end();

		let gpuTimingsMs: number | undefined;
		if (useGpuTiming && timestampQuerySet) {
			gpuTimingsMs = await this.resolveAndReadTimestamps(encoder, timestampQuerySet, 2);
		} else {
			this.device.device.queue.submit([encoder.finish()]);
			await this.waitForGpuQueue();
		}

		if (options?.mode !== 'readback') {
			if (!r.usesSharedFusedStorage && !fusedNative) {
				r.fused.dispose();
			}
			return {
				kind: 'native',
				finalConeGeometry: {
					kind: 'native',
					dataBuffer: r.outputGeometry.getBuffer() as any,
					vertexCount: rayCount * 3,
				},
				finalConeUvs: {
					kind: 'native',
					dataBuffer: r.outputUvs.getBuffer() as any,
					vertexCount: r.cityCount * (r.azimuthSampleCount + 1) * 2,
				},
				gpuTimingsMs,
			};
		}

		const geometryByteLength = computeFinalConeGeometryByteLength(r.cityCount, r.azimuthSampleCount);
		const uvsByteLength = computeFinalConeUvsByteLength(r.cityCount, r.azimuthSampleCount);
		const geometryData = await this.readStorageBuffer(r.outputGeometry, geometryByteLength);
		const uvsData = await this.readStorageBuffer(r.outputUvs, uvsByteLength);

		return {
			kind: 'float32',
			finalConeGeometry: new Float32Array(geometryData, 0, rayCount * 4),
			finalConeUvs: new Float32Array(uvsData, 0, r.cityCount * (r.azimuthSampleCount + 1) * 2),
			gpuTimingsMs,
		};
	}

	private disposeFinalCones(): void {
		if (!this.combinedResources) return;
		const r = this.combinedResources;
		if (!r.usesSharedFusedStorage) {
			r.fused.dispose();
		}
		r.tPays.dispose();
		r.cityMatrices.dispose();
		r.uniforms.dispose();
		r.outputGeometry.dispose();
		r.outputUvs.dispose();
		this.combinedResources = null;
	}

	dispose(): void {
		this.disposeRawCones();
		this.disposeConeIntersections();
		this.disposeFinalCones();
		this.disposeFusedAnnualResources();
		this.disposeFilterPhase();
		this.device.dispose();
	}

	private disposeFilterPhase(): void {
		if (this.filterPrepared) {
			disposeFilterPhaseWebGpu(this.filterPrepared);
			this.filterPrepared = null;
		}
		if (this.filterOutputs) {
			disposeFilterOutputBuffers(this.filterOutputs);
			this.filterOutputs = null;
		}
	}

	private disposeRawCones(): void {
		if (!this.rawConesResources) return;
		const r = this.rawConesResources;
		r.cityMatrices.dispose();
		r.cityLinks.dispose();
		r.cityLinkRanges.dispose();
		r.outputRawRim.dispose();
		r.uniforms.dispose();
		this.rawConesResources = null;
	}

	private disposeConeIntersections(): void {
		if (!this.intersectionsResources) return;
		const r = this.intersectionsResources;
		r.matrices.dispose();
		r.candidates.dispose();
		r.candidateCounts.dispose();
		r.outputFusedCones.dispose();
		r.uniforms.dispose();
		this.intersectionsResources = null;
	}
}
