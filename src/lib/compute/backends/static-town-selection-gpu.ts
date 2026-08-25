import type { StaticTownPrecompute } from '$lib/domain/topology';
import type { PairwiseTablePayload } from './pairwise-table-runtime';

const MAX_SECTORS = 36;
const MAX_DEPTH = 128;

const SECTOR_SHADER_SOURCE = `
struct Uniforms {
	cityCount: u32,
	sectorCount: u32,
	maxNeighbors: u32,
	depthLimit: u32,
	_pad0: u32,
	_pad1: u32,
	_pad2: u32,
	_pad3: u32,
	_pad4: u32,
};

@group(0) @binding(0) var<storage, read> pair_table: array<vec2<u32>>;
@group(0) @binding(1) var<storage, read_write> sectorOverlapCandidates: array<u32>;
@group(0) @binding(2) var<storage, read_write> sectorOverlapCandidateCounts: array<u32>;
@group(0) @binding(3) var<uniform> uniforms: Uniforms;
@group(0) @binding(4) var<storage, read_write> max_distance_bits: atomic<u32>;
@group(0) @binding(5) var<storage, read_write> cone_length_meters: array<f32>;

const AZIMUTH_CELL_COUNT: u32 = 36000u;
const EARTH_RADIUS_METERS: f32 = 6371000.0;

fn sectorOfAzimuthBits(azimuthBits: u32, sectorCount: u32) -> u32 {
	return min(sectorCount - 1u, (azimuthBits * sectorCount) / AZIMUTH_CELL_COUNT);
}

fn lessCandidate(leftDistance: f32, leftDestination: u32, rightDistance: f32, rightDestination: u32) -> bool {
	return leftDistance < rightDistance || (leftDistance == rightDistance && leftDestination < rightDestination);
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) globalId: vec3<u32>, @builtin(workgroup_id) workgroupId: vec3<u32>, @builtin(local_invocation_id) localId: vec3<u32>) {
	let originCityIndex = workgroupId.x * 64u + localId.x;
	if (originCityIndex >= uniforms.cityCount) {
		return;
	}

	let sectorCount = min(uniforms.sectorCount, ${MAX_SECTORS}u);
	let depthLimit = min(uniforms.depthLimit, ${MAX_DEPTH}u);
	let sectorIndex = workgroupId.y;
	if (sectorCount == 0u || depthLimit == 0u || sectorIndex >= sectorCount) {
		return;
	}

	var bestDistances: array<f32, ${MAX_DEPTH}>;
	var bestDestinations: array<u32, ${MAX_DEPTH}>;
	var candidateCount = 0u;
	for (var depth = 0u; depth < depthLimit; depth += 1u) {
		bestDistances[depth] = 1e30;
		bestDestinations[depth] = 4294967295u;
	}

	for (var destinationCityIndex = 0u; destinationCityIndex < uniforms.cityCount; destinationCityIndex += 1u) {
		if (destinationCityIndex == originCityIndex) {
			continue;
		}
		let pairIndex = originCityIndex * uniforms.cityCount + destinationCityIndex;
		let pair = pair_table[pairIndex];
		let distance = bitcast<f32>(pair.y);
		let destinationSector = sectorOfAzimuthBits(pair.x, sectorCount);
		if (destinationSector != sectorIndex) {
			continue;
		}
		// Each (origin, destination) pair is visited by exactly one sector workgroup,
		// so a plain atomicMax here yields the true pairwise maximum distance.
		atomicMax(&max_distance_bits, bitcast<u32>(distance));
		if (candidateCount < depthLimit) {
			bestDistances[candidateCount] = distance;
			bestDestinations[candidateCount] = destinationCityIndex;
			candidateCount += 1u;
			var insertIndex = candidateCount - 1u;
			loop {
				if (insertIndex == 0u) { break; }
				let previous = insertIndex - 1u;
				if (lessCandidate(bestDistances[insertIndex], bestDestinations[insertIndex], bestDistances[previous], bestDestinations[previous])) {
					let tmpDistance = bestDistances[previous];
					let tmpDestination = bestDestinations[previous];
					bestDistances[previous] = bestDistances[insertIndex];
					bestDestinations[previous] = bestDestinations[insertIndex];
					bestDistances[insertIndex] = tmpDistance;
					bestDestinations[insertIndex] = tmpDestination;
					insertIndex = previous;
				} else {
					break;
				}
			}
		} else {
			let last = depthLimit - 1u;
			if (lessCandidate(distance, destinationCityIndex, bestDistances[last], bestDestinations[last])) {
				bestDistances[last] = distance;
				bestDestinations[last] = destinationCityIndex;
				var insertIndex = last;
				loop {
					if (insertIndex == 0u) { break; }
					let previous = insertIndex - 1u;
					if (lessCandidate(bestDistances[insertIndex], bestDestinations[insertIndex], bestDistances[previous], bestDestinations[previous])) {
						let tmpDistance = bestDistances[previous];
						let tmpDestination = bestDestinations[previous];
						bestDistances[previous] = bestDistances[insertIndex];
						bestDestinations[previous] = bestDestinations[insertIndex];
						bestDistances[insertIndex] = tmpDistance;
						bestDestinations[insertIndex] = tmpDestination;
						insertIndex = previous;
					} else {
						break;
					}
				}
			}
		}
	}

	let writeBase = (sectorIndex * uniforms.cityCount + originCityIndex) * uniforms.depthLimit;
	let countBase = sectorIndex * uniforms.cityCount + originCityIndex;
	for (var depth = 0u; depth < candidateCount; depth += 1u) {
		sectorOverlapCandidates[writeBase + depth] = bestDestinations[depth];
	}
	sectorOverlapCandidateCounts[countBase] = candidateCount;
}

@compute @workgroup_size(1, 1, 1)
fn derive_cone_length(@builtin(global_invocation_id) globalId: vec3<u32>) {
	if (globalId.x != 0u || globalId.y != 0u || globalId.z != 0u) {
		return;
	}
	let maxDistance = bitcast<f32>(atomicLoad(&max_distance_bits));
	cone_length_meters[0] = EARTH_RADIUS_METERS * min(0.99, 2.0 * maxDistance);
}
`;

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

function buildPairTableWords(pairwiseTable: PairwiseTablePayload): Uint32Array {
	const pairCount = pairwiseTable.azimuthBits.length;
	const words = new Uint32Array(pairCount * 2);
	const distanceWords = new Uint32Array(pairwiseTable.distanceRadians.slice().buffer);
	for (let i = 0; i < pairCount; i += 1) {
		words[i * 2] = pairwiseTable.azimuthBits[i];
		words[i * 2 + 1] = distanceWords[i];
	}
	return words;
}

function createBuffer(device: GPUDevice, label: string, data: ArrayBuffer | ArrayBufferView<ArrayBufferLike>, usage: GPUBufferUsageFlags): GPUBuffer {
	const source = data instanceof ArrayBuffer
		? new Uint8Array(data)
		: new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
	const size = Math.max(4, Math.ceil(source.byteLength / 4) * 4);
	const buffer = device.createBuffer({ label, size, usage, mappedAtCreation: true });
	new Uint8Array(buffer.getMappedRange()).set(source);
	buffer.unmap();
	return buffer;
}

async function readBuffer(device: GPUDevice, source: GPUBuffer, readback: GPUBuffer, byteLength: number): Promise<ArrayBuffer> {
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, byteLength));
	device.queue.submit([encoder.finish()]);
	await readback.mapAsync(1);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.unmap();
	return result;
}

export async function selectOverlapCandidatesWithWebGpu(
	device: GPUDevice,
	staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
	pairwiseTable: PairwiseTablePayload,
	neighborLimit: number,
): Promise<{ overlapCandidates: Uint32Array; overlapCandidateCounts: Uint32Array; coneLengthMeters: number }> {
	const runner = await createStaticTownSelectionGpuRunner(device);
	try {
		return await runner.run(staticTown, pairwiseTable, neighborLimit);
	} finally {
		runner.dispose();
	}
}

export interface StaticTownSelectionGpuResult {
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
	readonly coneLengthMeters: number;
}

export async function createStaticTownSelectionGpuRunner(device: GPUDevice): Promise<{
	run(
		staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
		pairwiseTable: PairwiseTablePayload,
		neighborLimit: number,
	): Promise<StaticTownSelectionGpuResult>;
	runWithGpuBuffer(
		staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
		pairwiseBuffer: GPUBuffer,
		neighborLimit: number,
	): Promise<StaticTownSelectionGpuResult>;
	dispatch(
		staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
		pairwiseTable: PairwiseTablePayload,
		neighborLimit: number,
	): Promise<void>;
	dispose(): void;
}> {
	const shaderModule = device.createShaderModule({ label: 'static-town-selection', code: SECTOR_SHADER_SOURCE });
	const compilationInfo = await shaderModule.getCompilationInfo();
	const compilationErrors = compilationInfo.messages.filter((message) => message.type === 'error');
	if (compilationErrors.length > 0) {
		throw new Error(`Static-town selection shader compilation failed: ${compilationErrors.map((message) => `${message.type}@${message.lineNum ?? '?'}:${message.linePos ?? '?'} ${message.message}`).join(' | ')}`);
	}
	const pipeline = await device.createComputePipelineAsync({
		label: 'static-town-selection',
		layout: 'auto',
		compute: { module: shaderModule, entryPoint: 'main' },
	});
	const composeShaderModule = device.createShaderModule({ label: 'static-town-selection-compose', code: COMPOSE_SHADER_SOURCE });
	const composeCompilationInfo = await composeShaderModule.getCompilationInfo();
	const composeCompilationErrors = composeCompilationInfo.messages.filter((message) => message.type === 'error');
	if (composeCompilationErrors.length > 0) {
		throw new Error(`Static-town selection compose shader compilation failed: ${composeCompilationErrors.map((message) => `${message.type}@${message.lineNum ?? '?'}:${message.linePos ?? '?'} ${message.message}`).join(' | ')}`);
	}
	const composePipeline = await device.createComputePipelineAsync({
		label: 'static-town-selection-compose',
		layout: 'auto',
		compute: { module: composeShaderModule, entryPoint: 'main' },
	});
	const derivePipeline = await device.createComputePipelineAsync({
		label: 'static-town-selection-derive',
		layout: 'auto',
		compute: { module: shaderModule, entryPoint: 'derive_cone_length' },
	});

	let cachedCityCount = 0;
	let cachedSectorCount = 0;
	let cachedMaxNeighbors = 0;
	let cachedDepthLimit = 0;
	let pairTableBuffer: GPUBuffer | null = null;
	let sectorOverlapCandidatesBuffer: GPUBuffer | null = null;
	let sectorOverlapCandidateCountsBuffer: GPUBuffer | null = null;
	let overlapCandidatesBuffer: GPUBuffer | null = null;
	let overlapCandidateCountsBuffer: GPUBuffer | null = null;
	let uniformBuffer: GPUBuffer | null = null;
	let maxDistanceBitsBuffer: GPUBuffer | null = null;
	let coneLengthBuffer: GPUBuffer | null = null;
	let sectorBindGroup: GPUBindGroup | null = null;
	let composeBindGroup: GPUBindGroup | null = null;
	let deriveBindGroup: GPUBindGroup | null = null;
	let readbackCandidatesBuffer: GPUBuffer | null = null;
	let readbackCountsBuffer: GPUBuffer | null = null;
	let readbackConeLengthBuffer: GPUBuffer | null = null;

	function ensureBuffer(current: GPUBuffer | null, label: string, byteLength: number, usage: GPUBufferUsageFlags): GPUBuffer {
		if (current && current.size >= byteLength) {
			return current;
		}
		current?.destroy();
		return device.createBuffer({ label, size: Math.max(4, byteLength), usage });
	}

	function ensureReadbackBuffer(current: GPUBuffer | null, label: string, byteLength: number): GPUBuffer {
		if (current && current.size >= byteLength) {
			return current;
		}
		current?.destroy();
		return device.createBuffer({ label, size: Math.max(4, byteLength), usage: 8 | 1 });
	}

	function ensureSectorBindGroup(): GPUBindGroup {
		if (sectorBindGroup && pairTableBuffer && sectorOverlapCandidatesBuffer && sectorOverlapCandidateCountsBuffer && uniformBuffer && maxDistanceBitsBuffer) {
			return sectorBindGroup;
		}
		if (!pairTableBuffer || !sectorOverlapCandidatesBuffer || !sectorOverlapCandidateCountsBuffer || !uniformBuffer || !maxDistanceBitsBuffer) {
			throw new Error('Static-town selection GPU buffers are not initialized');
		}
		sectorBindGroup = device.createBindGroup({
			label: 'static-town-selection',
			layout: pipeline.getBindGroupLayout(0),
			entries: [
				{ binding: 0, resource: { buffer: pairTableBuffer } },
				{ binding: 1, resource: { buffer: sectorOverlapCandidatesBuffer } },
				{ binding: 2, resource: { buffer: sectorOverlapCandidateCountsBuffer } },
				{ binding: 3, resource: { buffer: uniformBuffer } },
				{ binding: 4, resource: { buffer: maxDistanceBitsBuffer } },
			],
		});
		return sectorBindGroup;
	}

	function ensureComposeBindGroup(): GPUBindGroup {
		if (composeBindGroup && sectorOverlapCandidatesBuffer && sectorOverlapCandidateCountsBuffer && overlapCandidatesBuffer && overlapCandidateCountsBuffer && uniformBuffer) {
			return composeBindGroup;
		}
		if (!sectorOverlapCandidatesBuffer || !sectorOverlapCandidateCountsBuffer || !overlapCandidatesBuffer || !overlapCandidateCountsBuffer || !uniformBuffer) {
			throw new Error('Static-town selection GPU compose buffers are not initialized');
		}
		composeBindGroup = device.createBindGroup({
			label: 'static-town-selection-compose',
			layout: composePipeline.getBindGroupLayout(0),
			entries: [
				{ binding: 0, resource: { buffer: sectorOverlapCandidatesBuffer } },
				{ binding: 1, resource: { buffer: sectorOverlapCandidateCountsBuffer } },
				{ binding: 2, resource: { buffer: overlapCandidatesBuffer } },
				{ binding: 3, resource: { buffer: overlapCandidateCountsBuffer } },
				{ binding: 4, resource: { buffer: uniformBuffer } },
			],
		});
		return composeBindGroup;
	}

	function ensureDeriveBindGroup(): GPUBindGroup {
		if (deriveBindGroup && maxDistanceBitsBuffer && coneLengthBuffer) {
			return deriveBindGroup;
		}
		if (!maxDistanceBitsBuffer || !coneLengthBuffer) {
			throw new Error('Static-town selection GPU derive buffers are not initialized');
		}
		deriveBindGroup = device.createBindGroup({
			label: 'static-town-selection-derive',
			layout: derivePipeline.getBindGroupLayout(0),
			entries: [
				{ binding: 4, resource: { buffer: maxDistanceBitsBuffer } },
				{ binding: 5, resource: { buffer: coneLengthBuffer } },
			],
		});
		return deriveBindGroup;
	}

	async function dispatch(
		staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
		pairwiseTable: PairwiseTablePayload,
		neighborLimit: number,
	): Promise<{ cityCount: number; maxNeighbors: number; stride: number; sectorCount: number; depthLimit: number }> {
		const cityCount = staticTown.cityCount;
		const sectorCount = Math.max(1, Math.min(MAX_SECTORS, staticTown.sectorCount));
		const maxNeighbors = Math.min(Math.max(cityCount - 1, 0), Math.max(0, neighborLimit));
		const stride = Math.max(0, neighborLimit);
		const depthLimit = Math.max(1, Math.min(MAX_DEPTH, Math.ceil(maxNeighbors / sectorCount) * 5));
		if (cityCount === 0) {
			return { cityCount, maxNeighbors, stride, sectorCount, depthLimit };
		}

		const sectorOverlapCandidatesByteLength = Math.max(4, cityCount * sectorCount * depthLimit * Uint32Array.BYTES_PER_ELEMENT);
		const sectorOverlapCandidateCountsByteLength = Math.max(4, cityCount * sectorCount * Uint32Array.BYTES_PER_ELEMENT);
		const overlapCandidatesByteLength = Math.max(4, cityCount * stride * Uint32Array.BYTES_PER_ELEMENT);
		const overlapCandidateCountsByteLength = Math.max(4, cityCount * Uint32Array.BYTES_PER_ELEMENT);
		const uniformByteLength = 9 * Uint32Array.BYTES_PER_ELEMENT;

		const pairTableWords = buildPairTableWords(pairwiseTable);
		pairTableBuffer = ensureBuffer(pairTableBuffer, 'static-town-selection-pair-table', Math.max(4, pairTableWords.byteLength), 128 | 8);
		sectorOverlapCandidatesBuffer = ensureBuffer(sectorOverlapCandidatesBuffer, 'static-town-selection-sector-overlap-candidates', sectorOverlapCandidatesByteLength, 128 | 4);
		sectorOverlapCandidateCountsBuffer = ensureBuffer(sectorOverlapCandidateCountsBuffer, 'static-town-selection-sector-overlap-counts', sectorOverlapCandidateCountsByteLength, 128 | 4);
		overlapCandidatesBuffer = ensureBuffer(overlapCandidatesBuffer, 'static-town-selection-overlap-candidates', overlapCandidatesByteLength, 128 | 4);
		overlapCandidateCountsBuffer = ensureBuffer(overlapCandidateCountsBuffer, 'static-town-selection-overlap-counts', overlapCandidateCountsByteLength, 128 | 4);
		uniformBuffer = ensureBuffer(uniformBuffer, 'static-town-selection-uniforms', uniformByteLength, 64 | 8);
		maxDistanceBitsBuffer = ensureBuffer(maxDistanceBitsBuffer, 'static-town-selection-max-distance-bits', Uint32Array.BYTES_PER_ELEMENT, 128 | 8);
		coneLengthBuffer = ensureBuffer(coneLengthBuffer, 'static-town-selection-cone-length', Float32Array.BYTES_PER_ELEMENT, 128 | 4);
		sectorBindGroup = null;
		composeBindGroup = null;
		deriveBindGroup = null;

		device.queue.writeBuffer(pairTableBuffer, 0, pairTableWords);
		device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([cityCount, sectorCount, maxNeighbors, depthLimit, stride, 0, 0, 0, 0]));
		device.queue.writeBuffer(maxDistanceBitsBuffer, 0, new Uint32Array([0]));

		device.pushErrorScope('validation');
		const workgroupCount = Math.max(1, Math.ceil(cityCount / 64));
		const encoder = device.createCommandEncoder();
		{
			const pass = encoder.beginComputePass({ label: 'static-town-selection-sector' });
			pass.setPipeline(pipeline);
			pass.setBindGroup(0, ensureSectorBindGroup());
			pass.dispatchWorkgroups(workgroupCount, sectorCount, 1);
			pass.end();
		}
		if (maxNeighbors > 0) {
			const pass = encoder.beginComputePass({ label: 'static-town-selection-compose' });
			pass.setPipeline(composePipeline);
			pass.setBindGroup(0, ensureComposeBindGroup());
			pass.dispatchWorkgroups(workgroupCount, 1, 1);
			pass.end();
		}
		{
			const pass = encoder.beginComputePass({ label: 'static-town-selection-derive' });
			pass.setPipeline(derivePipeline);
			pass.setBindGroup(0, ensureDeriveBindGroup());
			pass.dispatchWorkgroups(1, 1, 1);
			pass.end();
		}
		device.queue.submit([encoder.finish()]);
		await device.queue.onSubmittedWorkDone();
		const deviceLost = await Promise.race([
			device.lost.then((info) => info),
			new Promise<null>((resolve) => setTimeout(() => resolve(null), 0)),
		]);
		if (deviceLost) {
			throw new Error(`Static-town selection GPU device lost: ${deviceLost.reason}`);
		}
		const gpuError = await device.popErrorScope();
		if (gpuError) {
			throw new Error(`Static-town selection GPU validation error: ${gpuError.message}`);
		}

		readbackCandidatesBuffer = ensureReadbackBuffer(readbackCandidatesBuffer, 'static-town-selection-readback-candidates', overlapCandidatesByteLength);
		readbackCountsBuffer = ensureReadbackBuffer(readbackCountsBuffer, 'static-town-selection-readback-counts', overlapCandidateCountsByteLength);
		cachedCityCount = cityCount;
		cachedSectorCount = sectorCount;
		cachedMaxNeighbors = maxNeighbors;
		cachedDepthLimit = depthLimit;
		return { cityCount, maxNeighbors, stride, sectorCount, depthLimit };
	}

	async function dispatchWithGpuBuffer(
		staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
		pairwiseBuffer: GPUBuffer,
		neighborLimit: number,
	): Promise<{ cityCount: number; maxNeighbors: number; stride: number; sectorCount: number; depthLimit: number }> {
		const cityCount = staticTown.cityCount;
		const sectorCount = Math.max(1, Math.min(MAX_SECTORS, staticTown.sectorCount));
		const maxNeighbors = Math.min(Math.max(cityCount - 1, 0), Math.max(0, neighborLimit));
		const stride = Math.max(0, neighborLimit);
		const depthLimit = Math.max(1, Math.min(MAX_DEPTH, Math.ceil(maxNeighbors / sectorCount) * 5));
		if (cityCount === 0) {
			return { cityCount, maxNeighbors, stride, sectorCount, depthLimit };
		}

		const sectorOverlapCandidatesByteLength = Math.max(4, cityCount * sectorCount * depthLimit * Uint32Array.BYTES_PER_ELEMENT);
		const sectorOverlapCandidateCountsByteLength = Math.max(4, cityCount * sectorCount * Uint32Array.BYTES_PER_ELEMENT);
		const overlapCandidatesByteLength = Math.max(4, cityCount * stride * Uint32Array.BYTES_PER_ELEMENT);
		const overlapCandidateCountsByteLength = Math.max(4, cityCount * Uint32Array.BYTES_PER_ELEMENT);
		const uniformByteLength = 9 * Uint32Array.BYTES_PER_ELEMENT;

		pairTableBuffer = pairwiseBuffer;
		sectorOverlapCandidatesBuffer = ensureBuffer(sectorOverlapCandidatesBuffer, 'static-town-selection-sector-overlap-candidates', sectorOverlapCandidatesByteLength, 128 | 4);
		sectorOverlapCandidateCountsBuffer = ensureBuffer(sectorOverlapCandidateCountsBuffer, 'static-town-selection-sector-overlap-counts', sectorOverlapCandidateCountsByteLength, 128 | 4);
		overlapCandidatesBuffer = ensureBuffer(overlapCandidatesBuffer, 'static-town-selection-overlap-candidates', overlapCandidatesByteLength, 128 | 4);
		overlapCandidateCountsBuffer = ensureBuffer(overlapCandidateCountsBuffer, 'static-town-selection-overlap-counts', overlapCandidateCountsByteLength, 128 | 4);
		uniformBuffer = ensureBuffer(uniformBuffer, 'static-town-selection-uniforms', uniformByteLength, 64 | 8);
		maxDistanceBitsBuffer = ensureBuffer(maxDistanceBitsBuffer, 'static-town-selection-max-distance-bits', Uint32Array.BYTES_PER_ELEMENT, 128 | 8);
		coneLengthBuffer = ensureBuffer(coneLengthBuffer, 'static-town-selection-cone-length', Float32Array.BYTES_PER_ELEMENT, 128 | 4);
		sectorBindGroup = null;
		composeBindGroup = null;
		deriveBindGroup = null;

		device.queue.writeBuffer(uniformBuffer, 0, new Uint32Array([cityCount, sectorCount, maxNeighbors, depthLimit, stride, 0, 0, 0, 0]));
		device.queue.writeBuffer(maxDistanceBitsBuffer, 0, new Uint32Array([0]));

		device.pushErrorScope('validation');
		const workgroupCount = Math.max(1, Math.ceil(cityCount / 64));
		const encoder = device.createCommandEncoder();
		{
			const pass = encoder.beginComputePass({ label: 'static-town-selection-sector-gpu-resident' });
			pass.setPipeline(pipeline);
			pass.setBindGroup(0, ensureSectorBindGroup());
			pass.dispatchWorkgroups(workgroupCount, sectorCount, 1);
			pass.end();
		}
		if (maxNeighbors > 0) {
			const pass = encoder.beginComputePass({ label: 'static-town-selection-compose-gpu-resident' });
			pass.setPipeline(composePipeline);
			pass.setBindGroup(0, ensureComposeBindGroup());
			pass.dispatchWorkgroups(workgroupCount, 1, 1);
			pass.end();
		}
		{
			const pass = encoder.beginComputePass({ label: 'static-town-selection-derive-gpu-resident' });
			pass.setPipeline(derivePipeline);
			pass.setBindGroup(0, ensureDeriveBindGroup());
			pass.dispatchWorkgroups(1, 1, 1);
			pass.end();
		}
		device.queue.submit([encoder.finish()]);
		await device.queue.onSubmittedWorkDone();
		const deviceLost = await Promise.race([
			device.lost.then((info) => info),
			new Promise<null>((resolve) => setTimeout(() => resolve(null), 0)),
		]);
		if (deviceLost) {
			throw new Error(`Static-town selection GPU device lost: ${deviceLost.reason}`);
		}
		const gpuError = await device.popErrorScope();
		if (gpuError) {
			throw new Error(`Static-town selection GPU validation error: ${gpuError.message}`);
		}

		readbackCandidatesBuffer = ensureReadbackBuffer(readbackCandidatesBuffer, 'static-town-selection-readback-candidates', overlapCandidatesByteLength);
		readbackCountsBuffer = ensureReadbackBuffer(readbackCountsBuffer, 'static-town-selection-readback-counts', overlapCandidateCountsByteLength);
		cachedCityCount = cityCount;
		cachedSectorCount = sectorCount;
		cachedMaxNeighbors = maxNeighbors;
		cachedDepthLimit = depthLimit;
		return { cityCount, maxNeighbors, stride, sectorCount, depthLimit };
	}

	return {
		async run(
			staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
			pairwiseTable: PairwiseTablePayload,
			neighborLimit: number,
		): Promise<{ overlapCandidates: Uint32Array; overlapCandidateCounts: Uint32Array; coneLengthMeters: number }> {
			const { cityCount, maxNeighbors, stride } = await dispatch(staticTown, pairwiseTable, neighborLimit);
			if (cityCount === 0) {
				return { overlapCandidates: new Uint32Array(0), overlapCandidateCounts: new Uint32Array(0), coneLengthMeters: 0 };
			}
			const coneLengthReadback = readbackConeLengthBuffer = ensureReadbackBuffer(readbackConeLengthBuffer, 'static-town-selection-readback-cone-length', Float32Array.BYTES_PER_ELEMENT);
			const coneLengthMeters = new Float32Array(await readBuffer(device, coneLengthBuffer!, coneLengthReadback, Float32Array.BYTES_PER_ELEMENT))[0] ?? 0;
			if (maxNeighbors === 0) {
				return { overlapCandidates: new Uint32Array(0), overlapCandidateCounts: new Uint32Array(cityCount), coneLengthMeters };
			}
			const overlapCandidatesByteLength = Math.max(4, cityCount * stride * Uint32Array.BYTES_PER_ELEMENT);
			const overlapCandidateCountsByteLength = Math.max(4, cityCount * Uint32Array.BYTES_PER_ELEMENT);
			const candidatesBuffer = overlapCandidatesBuffer;
			const countsBuffer = overlapCandidateCountsBuffer;
			if (!candidatesBuffer || !countsBuffer) {
				throw new Error('Static-town selection GPU buffers are not initialized after dispatch');
			}
			const candidatesReadback = readbackCandidatesBuffer = ensureReadbackBuffer(readbackCandidatesBuffer, 'static-town-selection-readback-candidates', overlapCandidatesByteLength);
			const countsReadback = readbackCountsBuffer = ensureReadbackBuffer(readbackCountsBuffer, 'static-town-selection-readback-counts', overlapCandidateCountsByteLength);
			const overlapCandidates = new Uint32Array(await readBuffer(device, candidatesBuffer, candidatesReadback, overlapCandidatesByteLength));
			const overlapCandidateCounts = new Uint32Array(await readBuffer(device, countsBuffer, countsReadback, overlapCandidateCountsByteLength));

			return {
				overlapCandidates: overlapCandidates.subarray(0, cityCount * stride),
				overlapCandidateCounts: overlapCandidateCounts.subarray(0, cityCount),
				coneLengthMeters,
			};
		},
		dispatch(
			staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
			pairwiseTable: PairwiseTablePayload,
			neighborLimit: number,
		): Promise<void> {
			return dispatch(staticTown, pairwiseTable, neighborLimit).then(() => undefined);
		},
		async runWithGpuBuffer(
			staticTown: Pick<StaticTownPrecompute, 'cityCount' | 'sectorCount'>,
			pairwiseBuffer: GPUBuffer,
			neighborLimit: number,
		): Promise<{ overlapCandidates: Uint32Array; overlapCandidateCounts: Uint32Array; coneLengthMeters: number }> {
			const { cityCount, maxNeighbors, stride } = await dispatchWithGpuBuffer(staticTown, pairwiseBuffer, neighborLimit);
			if (cityCount === 0) {
				return { overlapCandidates: new Uint32Array(0), overlapCandidateCounts: new Uint32Array(0), coneLengthMeters: 0 };
			}
			const coneLengthReadback = readbackConeLengthBuffer = ensureReadbackBuffer(readbackConeLengthBuffer, 'static-town-selection-readback-cone-length', Float32Array.BYTES_PER_ELEMENT);
			const coneLengthMeters = new Float32Array(await readBuffer(device, coneLengthBuffer!, coneLengthReadback, Float32Array.BYTES_PER_ELEMENT))[0] ?? 0;
			if (maxNeighbors === 0) {
				return { overlapCandidates: new Uint32Array(0), overlapCandidateCounts: new Uint32Array(cityCount), coneLengthMeters };
			}
			const overlapCandidatesByteLength = Math.max(4, cityCount * stride * Uint32Array.BYTES_PER_ELEMENT);
			const overlapCandidateCountsByteLength = Math.max(4, cityCount * Uint32Array.BYTES_PER_ELEMENT);
			const candidatesBuffer = overlapCandidatesBuffer;
			const countsBuffer = overlapCandidateCountsBuffer;
			if (!candidatesBuffer || !countsBuffer) {
				throw new Error('Static-town selection GPU buffers are not initialized after dispatch');
			}
			const candidatesReadback = readbackCandidatesBuffer = ensureReadbackBuffer(readbackCandidatesBuffer, 'static-town-selection-readback-candidates', overlapCandidatesByteLength);
			const countsReadback = readbackCountsBuffer = ensureReadbackBuffer(readbackCountsBuffer, 'static-town-selection-readback-counts', overlapCandidateCountsByteLength);
			const overlapCandidates = new Uint32Array(await readBuffer(device, candidatesBuffer, candidatesReadback, overlapCandidatesByteLength));
			const overlapCandidateCounts = new Uint32Array(await readBuffer(device, countsBuffer, countsReadback, overlapCandidateCountsByteLength));

			return {
				overlapCandidates: overlapCandidates.subarray(0, cityCount * stride),
				overlapCandidateCounts: overlapCandidateCounts.subarray(0, cityCount),
				coneLengthMeters,
			};
		},
		dispose(): void {
			pairTableBuffer?.destroy();
			sectorOverlapCandidatesBuffer?.destroy();
			sectorOverlapCandidateCountsBuffer?.destroy();
			overlapCandidatesBuffer?.destroy();
			overlapCandidateCountsBuffer?.destroy();
			uniformBuffer?.destroy();
			maxDistanceBitsBuffer?.destroy();
			coneLengthBuffer?.destroy();
			readbackCandidatesBuffer?.destroy();
			readbackCountsBuffer?.destroy();
			readbackConeLengthBuffer?.destroy();
			(shaderModule as { destroy?: () => void }).destroy?.();
			(composeShaderModule as { destroy?: () => void }).destroy?.();
			(pipeline as { destroy?: () => void }).destroy?.();
			(composePipeline as { destroy?: () => void }).destroy?.();
			(derivePipeline as { destroy?: () => void }).destroy?.();
		},
	};
}
