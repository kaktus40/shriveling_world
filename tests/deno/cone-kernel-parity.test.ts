// @ts-nocheck
/// <reference lib="deno.ns" />
/// <reference lib="dom" />
/// <reference lib="webworker" />

const WORKGROUP_SIZE = 64;
const CITY_COUNT = 2;
const AZIMUTH_SAMPLE_COUNT = 8;
const NEIGHBOR_LIMIT = 1;
const CONE_LENGTH_METERS = 2;
const ROAD_ALPHA = 0.05;
const FAST_ALPHA = 0.05;
const ATTENUATION_RADIANS = Math.PI / 3;
const UNUSED_INDEX = 0xffffffff;
const TWO_PI = Math.PI * 2;
const PI = Math.PI;

const rawConesWgsl = await Deno.readTextFile(new URL('../../src/lib/compute/kernels/raw-cones/webgpu.wgsl', import.meta.url));
const coneIntersectionsWgsl = await Deno.readTextFile(new URL('../../src/lib/compute/kernels/cone-intersections/webgpu.wgsl', import.meta.url));
const coneIntersectionsTestWgsl = stripIntersectionDebugBindings(coneIntersectionsWgsl);

interface SyntheticScene {
	readonly cityMatrices: Float32Array;
	readonly citiesDict: Float32Array;
	readonly cityLinks: Float32Array;
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
	readonly pairInvariants: Float32Array;
	readonly rawRimEcef: Float32Array;
}

function assert(condition: boolean, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

function assertClose(actual: number, expected: number, tolerance: number, label: string): void {
	if (Number.isNaN(actual) || Number.isNaN(expected) || Math.abs(actual - expected) > tolerance) {
		throw new Error(`${label}: expected ${expected}, got ${actual}`);
	}
}

function buildIdentityCityMatrices(): Float32Array {
	const matrices = new Float32Array(CITY_COUNT * 16);
	for (let cityIndex = 0; cityIndex < CITY_COUNT; cityIndex += 1) {
		const offset = cityIndex * 16;
		matrices[offset] = 1;
		matrices[offset + 5] = 1;
		matrices[offset + 10] = 1;
		matrices[offset + 12] = cityIndex === 0 ? 0 : 1;
		matrices[offset + 15] = 1;
	}
	return matrices;
}

function buildSyntheticScene(): SyntheticScene {
	const cityMatrices = buildIdentityCityMatrices();
	const citiesDict = new Float32Array([
		0, 0,
		-1, -1,
	]);
	const cityLinks = new Float32Array([
		0.2,
		FAST_ALPHA,
	]);
	const overlapCandidates = new Uint32Array([
		UNUSED_INDEX,
		UNUSED_INDEX,
	]);
	const overlapCandidateCounts = new Uint32Array([
		0,
		0,
	]);
	const pairInvariants = new Float32Array([
		0,
		0,
	]);
	const rawRimEcef = referenceRawCones({
		cityMatrices,
		citiesDict,
		cityLinks,
		coneLengthMeters: CONE_LENGTH_METERS,
		totalRays: CITY_COUNT * AZIMUTH_SAMPLE_COUNT,
	});
	return {
		cityMatrices,
		citiesDict,
		cityLinks,
		overlapCandidates,
		overlapCandidateCounts,
		pairInvariants,
		rawRimEcef,
	};
}

function stripIntersectionDebugBindings(source: string): string {
	return source
		.replace(/@group\(0\) @binding\(7\) var<storage, read_write> debug_winning_neighbor: array<u32>;\n@group\(0\) @binding\(8\) var<storage, read_write> debug_winning_face: array<u32>;\n@group\(0\) @binding\(9\) var<storage, read_write> debug_tested_count: array<u32>;\n/, '')
		.replace(/\n\s*debug_winning_neighbor\[global_id\.x\] = winning_neighbor;\n\s*debug_winning_face\[global_id\.x\] = winning_face;\n\s*debug_tested_count\[global_id\.x\] = tested_count;\n/, '\n');
}

function readCityMatrix(cityMatrices: Float32Array, cityIndex: number): Float32Array {
	return cityMatrices.subarray(cityIndex * 16, cityIndex * 16 + 16);
}

function multiplyMat4Vec4(matrix: ArrayLike<number>, vector: [number, number, number, number]): [number, number, number, number] {
	const [x, y, z, w] = vector;
	return [
		matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12] * w,
		matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13] * w,
		matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14] * w,
		matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15] * w,
	];
}

function positiveAngle(a: number): number {
	let r = a % TWO_PI;
	if (r < 0) r += TWO_PI;
	return r;
}

function normalizeAngleDelta(a: number): number {
	let r = a;
	if (r > PI) r -= TWO_PI;
	if (r < -PI) r += TWO_PI;
	return r;
}

function safeMod(value: number, modulus: number): number {
	const r = value % modulus;
	return r < 0 ? r + modulus : r;
}

function intersectRayTriangleDoubleSided(
	rayOrigin: [number, number, number],
	rayDirection: [number, number, number],
	vertex0: [number, number, number],
	vertex1: [number, number, number],
	vertex2: [number, number, number],
	maximumDistanceMeters: number,
): number {
	const edge1: [number, number, number] = [vertex1[0] - vertex0[0], vertex1[1] - vertex0[1], vertex1[2] - vertex0[2]];
	const edge2: [number, number, number] = [vertex2[0] - vertex0[0], vertex2[1] - vertex0[1], vertex2[2] - vertex0[2]];
	const p: [number, number, number] = [
		rayDirection[1] * edge2[2] - rayDirection[2] * edge2[1],
		rayDirection[2] * edge2[0] - rayDirection[0] * edge2[2],
		rayDirection[0] * edge2[1] - rayDirection[1] * edge2[0],
	];
	const determinant = edge1[0] * p[0] + edge1[1] * p[1] + edge1[2] * p[2];
	if (Math.abs(determinant) <= 1e-7) return -1;
	const inverseDeterminant = 1 / determinant;
	const translated: [number, number, number] = [rayOrigin[0] - vertex0[0], rayOrigin[1] - vertex0[1], rayOrigin[2] - vertex0[2]];
	const u = (translated[0] * p[0] + translated[1] * p[1] + translated[2] * p[2]) * inverseDeterminant;
	if (u < 0 || u > 1) return -1;
	const q: [number, number, number] = [
		translated[1] * edge1[2] - translated[2] * edge1[1],
		translated[2] * edge1[0] - translated[0] * edge1[2],
		translated[0] * edge1[1] - translated[1] * edge1[0],
	];
	const v = (rayDirection[0] * q[0] + rayDirection[1] * q[1] + rayDirection[2] * q[2]) * inverseDeterminant;
	if (v < 0 || u + v > 1) return -1;
	const distanceMeters = (edge2[0] * q[0] + edge2[1] * q[1] + edge2[2] * q[2]) * inverseDeterminant;
	return distanceMeters > 1e-5 && distanceMeters <= maximumDistanceMeters ? distanceMeters : -1;
}

function interpolateAlphaReference(
	cityIndex: number,
	azimuth: number,
	roadAlpha: number,
	attenuation: number,
	citiesDict: Float32Array,
	cityLinks: Float32Array,
): number {
	const first = citiesDict[cityIndex * 2] ?? -1;
	const last = citiesDict[cityIndex * 2 + 1] ?? -1;
	if (first < 0 || last < first) return roadAlpha;

	let infAzimuth = azimuth - TWO_PI;
	let infAlpha = roadAlpha;
	let supAzimuth = azimuth + TWO_PI;
	let supAlpha = roadAlpha;
	let deltaInf = TWO_PI;
	let deltaSup = TWO_PI;

	for (let i = first; i <= last; i += 1) {
		const linkAzimuth = cityLinks[i * 2] ?? 0;
		const linkAlpha = cityLinks[i * 2 + 1] ?? roadAlpha;

		const infDistance = positiveAngle(azimuth - linkAzimuth);
		if (infDistance < deltaInf) {
			deltaInf = infDistance;
			infAzimuth = azimuth - infDistance;
			infAlpha = linkAlpha;
		}
		const supDistance = positiveAngle(linkAzimuth - azimuth);
		if (supDistance < deltaSup) {
			deltaSup = supDistance;
			supAzimuth = azimuth + supDistance;
			supAlpha = linkAlpha;
		}
	}

	if (deltaInf > attenuation) {
		infAzimuth = azimuth - attenuation;
		infAlpha = roadAlpha;
	}
	if (deltaSup > attenuation) {
		supAzimuth = azimuth + attenuation;
		supAlpha = roadAlpha;
	}

	const t = Math.max(0, Math.min(1, (azimuth - infAzimuth) / (supAzimuth - infAzimuth)));
	const smooth = t * t * (3 - 2 * t);
	return infAlpha + smooth * (supAlpha - infAlpha);
}

function referenceRawCones(input: {
	readonly cityMatrices: Float32Array;
	readonly citiesDict: Float32Array;
	readonly cityLinks: Float32Array;
	readonly coneLengthMeters: number;
	readonly totalRays: number;
}): Float32Array {
	const output = new Float32Array(input.totalRays * 4);
	for (let globalId = 0; globalId < input.totalRays; globalId += 1) {
		const azimuthSampleCount = AZIMUTH_SAMPLE_COUNT;
		const cityIndex = Math.floor(globalId / azimuthSampleCount);
		const sampleIndex = globalId % azimuthSampleCount;
		const azimuthRadians = (sampleIndex * TWO_PI) / azimuthSampleCount;
		const alphaRadians = interpolateAlphaReference(cityIndex, azimuthRadians, ROAD_ALPHA, ATTENUATION_RADIANS, input.citiesDict, input.cityLinks);
		const horizontalLength = input.coneLengthMeters * Math.cos(alphaRadians);
		const nedDirection: [number, number, number, number] = [
			horizontalLength * Math.cos(azimuthRadians),
			horizontalLength * Math.sin(azimuthRadians),
			input.coneLengthMeters * Math.sin(alphaRadians),
			1,
		];
		const matrix = readCityMatrix(input.cityMatrices, cityIndex);
		const rim = multiplyMat4Vec4(matrix, nedDirection);
		output.set(rim, globalId * 4);
	}
	return output;
}

function referenceConeIntersections(input: {
	readonly cityMatrices: Float32Array;
	readonly rawRimEcef: Float32Array;
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
	readonly pairInvariants: Float32Array;
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly neighborLimit: number;
	readonly stabilityLimit: number;
}): { tCones: Float32Array; winningNeighbor: Uint32Array; winningFace: Uint32Array; testedCount: Uint32Array } {
	const rayCount = input.cityCount * input.azimuthSampleCount;
	const tCones = new Float32Array(rayCount);
	const winningNeighbor = new Uint32Array(rayCount);
	const winningFace = new Uint32Array(rayCount);
	const testedCount = new Uint32Array(rayCount);
	for (let i = 0; i < rayCount; i += 1) {
		winningNeighbor[i] = UNUSED_INDEX;
		winningFace[i] = UNUSED_INDEX;
	}

	for (let globalId = 0; globalId < rayCount; globalId += 1) {
		const cityIndex = Math.floor(globalId / input.azimuthSampleCount);
		const sampleIndex = globalId % input.azimuthSampleCount;
		const rayOrigin = [
			input.cityMatrices[cityIndex * 16 + 12] ?? 0,
			input.cityMatrices[cityIndex * 16 + 13] ?? 0,
			input.cityMatrices[cityIndex * 16 + 14] ?? 0,
		] as [number, number, number];
		const rawOffset = globalId * 4;
		const rawPoint = [
			input.rawRimEcef[rawOffset] ?? rayOrigin[0],
			input.rawRimEcef[rawOffset + 1] ?? rayOrigin[1],
			input.rawRimEcef[rawOffset + 2] ?? rayOrigin[2],
		] as [number, number, number];
		const direction = [rawPoint[0] - rayOrigin[0], rawPoint[1] - rayOrigin[1], rawPoint[2] - rayOrigin[2]] as [number, number, number];
		const rawDistance = Math.hypot(direction[0], direction[1], direction[2]);
		assert(rawDistance > 1e-5, 'raw cone rays must have a strictly positive finite length');
		direction[0] /= rawDistance;
		direction[1] /= rawDistance;
		direction[2] /= rawDistance;
		let bestDistance = rawDistance;
		let bestFace = UNUSED_INDEX;
		let bestNeighbor = UNUSED_INDEX;
		let count = 0;

		const phiA = (sampleIndex * TWO_PI) / input.azimuthSampleCount;
		const neighborStart = cityIndex * input.neighborLimit;
		const neighborCount = input.overlapCandidateCounts[cityIndex] ?? 0;

		for (let ni = 0; ni < neighborCount; ni += 1) {
			const neighborIndex = input.overlapCandidates[neighborStart + ni] ?? UNUSED_INDEX;
			if (neighborIndex === UNUSED_INDEX || neighborIndex >= input.cityCount) continue;

			const neighborSummit = [
				input.cityMatrices[neighborIndex * 16 + 12] ?? 0,
				input.cityMatrices[neighborIndex * 16 + 13] ?? 0,
				input.cityMatrices[neighborIndex * 16 + 14] ?? 0,
			] as [number, number, number];
			const invOffset = (neighborStart + ni) * 2;
			const gammaAB = input.pairInvariants[invOffset] ?? 0;
			const gammaBA = input.pairInvariants[invOffset + 1] ?? 0;

			const delta = normalizeAngleDelta(phiA - gammaAB);
			const phiB0 = positiveAngle(gammaBA - delta);
			const startFace = safeMod(Math.floor((phiB0 * input.azimuthSampleCount) / TWO_PI), input.azimuthSampleCount);
			const deltaToGammaBA = normalizeAngleDelta(gammaBA - phiB0);
			const forwardDir = deltaToGammaBA >= 0 ? 1 : -1;

			let fwdBest = bestDistance;
			let fwdFace = bestFace;
			let fwdCount = 0;
			({ bestDistance: fwdBest, bestFace: fwdFace, testedCount: fwdCount } = walkFacesReference(
			rayOrigin,
			direction,
			neighborSummit,
			neighborIndex,
			input.azimuthSampleCount,
			startFace,
			forwardDir,
			fwdBest,
			fwdFace,
			0,
			input.rawRimEcef,
			input.stabilityLimit,
		));
			count += fwdCount;
			if (fwdBest < bestDistance) {
				bestDistance = fwdBest;
				bestFace = fwdFace;
				bestNeighbor = neighborIndex;
			}

			const backwardStart = safeMod(startFace - forwardDir, input.azimuthSampleCount);
			let bwdBest = bestDistance;
			let bwdFace = bestFace;
			let bwdCount = 0;
			({ bestDistance: bwdBest, bestFace: bwdFace, testedCount: bwdCount } = walkFacesReference(
			rayOrigin,
			direction,
			neighborSummit,
			neighborIndex,
			input.azimuthSampleCount,
			backwardStart,
			-forwardDir,
			bwdBest,
			bwdFace,
			0,
			input.rawRimEcef,
			input.stabilityLimit,
		));
			count += bwdCount;
			if (bwdBest < bestDistance) {
				bestDistance = bwdBest;
				bestFace = bwdFace;
				bestNeighbor = neighborIndex;
			}
		}

		tCones[globalId] = bestDistance;
		winningNeighbor[globalId] = bestNeighbor;
		winningFace[globalId] = bestFace;
		testedCount[globalId] = count;
	}

	return { tCones, winningNeighbor, winningFace, testedCount };
}

function walkFacesReference(
	rayOrigin: [number, number, number],
	rayDirection: [number, number, number],
	neighborSummit: [number, number, number],
	neighborIndex: number,
	azimuthSampleCount: number,
	startFace: number,
	direction: number,
	bestDistance: number,
	bestFace: number,
	testedCount: number,
	rawRimEcef: Float32Array,
	stabilityLimit: number,
): { bestDistance: number; bestFace: number; testedCount: number } {
	let stableSteps = 0;
	let fi = startFace;
	let outBestDistance = bestDistance;
	let outBestFace = bestFace;
	let outTestedCount = testedCount;
	let rimCur = readNeighborRim(rawRimEcef, neighborIndex, fi, azimuthSampleCount);
	let rimNxt = readNeighborRim(rawRimEcef, neighborIndex, (fi + 1) % azimuthSampleCount, azimuthSampleCount);

	for (let step = 0; step < azimuthSampleCount; step += 1) {
		const d = intersectRayTriangleDoubleSided(rayOrigin, rayDirection, neighborSummit, rimCur, rimNxt, outBestDistance);
		outTestedCount += 1;
		if (d > 0) {
			if (d < outBestDistance) {
				outBestDistance = d;
				outBestFace = fi;
				stableSteps = 0;
			} else {
				stableSteps += 1;
			}
			if (stableSteps > stabilityLimit) break;
		}

		fi = safeMod(fi + direction, azimuthSampleCount);
		if (fi === startFace) break;

		if (direction > 0) {
			rimCur = rimNxt;
			rimNxt = readNeighborRim(rawRimEcef, neighborIndex, (fi + 1) % azimuthSampleCount, azimuthSampleCount);
		} else {
			rimNxt = rimCur;
			rimCur = readNeighborRim(rawRimEcef, neighborIndex, fi, azimuthSampleCount);
		}
	}

	return { bestDistance: outBestDistance, bestFace: outBestFace, testedCount: outTestedCount };
}

function readNeighborRim(rawRimEcef: Float32Array, cityIndex: number, sampleIndex: number, azimuthSampleCount: number): [number, number, number] {
	const offset = (cityIndex * azimuthSampleCount + sampleIndex) * 4;
	return [
		rawRimEcef[offset] ?? 0,
		rawRimEcef[offset + 1] ?? 0,
		rawRimEcef[offset + 2] ?? 0,
	];
}

async function createDevice(): Promise<GPUDevice> {
	const adapter = await navigator.gpu?.requestAdapter();
	assert(!!adapter, 'WebGPU unavailable in Deno');
	const device = await adapter!.requestDevice({
		requiredLimits: {
			maxStorageBuffersPerShaderStage: 16,
		},
	});
	return device;
}

function createBuffer(device: GPUDevice, data: ArrayBufferView | ArrayBuffer, usage: GPUBufferUsageFlags): GPUBuffer {
	const source = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
	const buffer = device.createBuffer({
		size: Math.max(4, Math.ceil(source.byteLength / 4) * 4),
		usage,
		mappedAtCreation: true,
	});
	new Uint8Array(buffer.getMappedRange()).set(source);
	buffer.unmap();
	return buffer;
}

function createConeIntersectionsBindGroupLayout(device: GPUDevice): GPUBindGroupLayout {
	return device.createBindGroupLayout({
		label: 'cone-intersections-bind-group-layout',
		entries: [
			{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
			{ binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
			{ binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
			{ binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
			{ binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage', minBindingSize: 32 } },
			{ binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
			{ binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
		],
	});
}

async function readBuffer(device: GPUDevice, source: GPUBuffer, byteLength: number): Promise<ArrayBuffer> {
	const readback = device.createBuffer({
		size: Math.max(4, Math.ceil(byteLength / 4) * 4),
		usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
	});
	const encoder = device.createCommandEncoder();
	encoder.copyBufferToBuffer(source, 0, readback, 0, Math.max(4, Math.ceil(byteLength / 4) * 4));
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();
	await readback.mapAsync(GPUMapMode.READ);
	const result = readback.getMappedRange().slice(0, byteLength);
	readback.unmap();
	readback.destroy();
	return result;
}

async function runRawConesWebGpu(scene: SyntheticScene): Promise<Float32Array> {
	const device = await createDevice();
	const rayCount = CITY_COUNT * AZIMUTH_SAMPLE_COUNT;
	const matricesBuffer = createBuffer(device, scene.cityMatrices, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
	const citiesDictBuffer = createBuffer(device, scene.citiesDict, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
	const cityLinksBuffer = createBuffer(device, scene.cityLinks, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
	const uniformsBuffer = createBuffer(device, new Float32Array([
		rayCount,
		CITY_COUNT,
		AZIMUTH_SAMPLE_COUNT,
		CONE_LENGTH_METERS,
		ROAD_ALPHA,
		ATTENUATION_RADIANS,
		0,
		0,
	]), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
	const outputBuffer = device.createBuffer({
		size: rayCount * 4 * 4,
		usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
	});

	const pipeline = await device.createComputePipelineAsync({
		layout: 'auto',
		compute: { module: device.createShaderModule({ code: rawConesWgsl }), entryPoint: 'main' },
	});
	const bindGroup = device.createBindGroup({
		layout: pipeline.getBindGroupLayout(0),
		entries: [
			{ binding: 0, resource: { buffer: matricesBuffer } },
			{ binding: 1, resource: { buffer: citiesDictBuffer } },
			{ binding: 2, resource: { buffer: cityLinksBuffer } },
			{ binding: 3, resource: { buffer: uniformsBuffer } },
			{ binding: 4, resource: { buffer: outputBuffer } },
		],
	});

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass();
	pass.setPipeline(pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(Math.ceil(rayCount / WORKGROUP_SIZE));
	pass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	const result = new Float32Array(await readBuffer(device, outputBuffer, rayCount * 4 * 4));
	for (const buffer of [matricesBuffer, citiesDictBuffer, cityLinksBuffer, uniformsBuffer, outputBuffer]) buffer.destroy();
	device.destroy();
	return result;
}

async function runConeIntersectionsWebGpu(scene: SyntheticScene, rawRimEcef: Float32Array): Promise<{ tCones: Float32Array }> {
	const device = await createDevice();
	const rayCount = CITY_COUNT * AZIMUTH_SAMPLE_COUNT;
	const matricesBuffer = device.createBuffer({ label: 'cone-intersections-city-matrices', size: Math.max(4, Math.ceil(scene.cityMatrices.byteLength / 4) * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
	new Uint8Array(matricesBuffer.getMappedRange()).set(new Uint8Array(scene.cityMatrices.buffer, scene.cityMatrices.byteOffset, scene.cityMatrices.byteLength));
	matricesBuffer.unmap();
	const rawRimBuffer = device.createBuffer({ label: 'cone-intersections-raw-rim', size: Math.max(4, Math.ceil(rawRimEcef.byteLength / 4) * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
	new Uint8Array(rawRimBuffer.getMappedRange()).set(new Uint8Array(rawRimEcef.buffer, rawRimEcef.byteOffset, rawRimEcef.byteLength));
	rawRimBuffer.unmap();
	const candidatesBuffer = device.createBuffer({ label: 'cone-intersections-overlap-candidates', size: Math.max(4, Math.ceil(scene.overlapCandidates.byteLength / 4) * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
	new Uint8Array(candidatesBuffer.getMappedRange()).set(new Uint8Array(scene.overlapCandidates.buffer, scene.overlapCandidates.byteOffset, scene.overlapCandidates.byteLength));
	candidatesBuffer.unmap();
	const candidateCountsBuffer = device.createBuffer({ label: 'cone-intersections-overlap-candidate-counts', size: Math.max(4, Math.ceil(scene.overlapCandidateCounts.byteLength / 4) * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
	new Uint8Array(candidateCountsBuffer.getMappedRange()).set(new Uint8Array(scene.overlapCandidateCounts.buffer, scene.overlapCandidateCounts.byteOffset, scene.overlapCandidateCounts.byteLength));
	candidateCountsBuffer.unmap();
	const invariantsBuffer = device.createBuffer({ label: 'cone-intersections-pair-invariants', size: Math.max(4, Math.ceil(scene.pairInvariants.byteLength / 4) * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
	new Uint8Array(invariantsBuffer.getMappedRange()).set(new Uint8Array(scene.pairInvariants.buffer, scene.pairInvariants.byteOffset, scene.pairInvariants.byteLength));
	invariantsBuffer.unmap();
	const paddedCandidates = new Uint32Array(8);
	paddedCandidates.set(scene.overlapCandidates);
	const paddedCandidatesBuffer = createBuffer(device, paddedCandidates, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
	const paddedCandidateCounts = new Uint32Array(8);
	paddedCandidateCounts.set(scene.overlapCandidateCounts);
	const paddedCandidateCountsBuffer = createBuffer(device, paddedCandidateCounts, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
	const paddedInvariants = new Float32Array(16);
	paddedInvariants.set(scene.pairInvariants);
	const paddedInvariantsBuffer = createBuffer(device, paddedInvariants, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
	const uniformsData = new Float32Array([
		rayCount,
		CITY_COUNT,
		AZIMUTH_SAMPLE_COUNT,
		NEIGHBOR_LIMIT,
		0,
		0,
		0,
		0,
	]);
	const uniformsBuffer = device.createBuffer({ label: 'cone-intersections-uniforms', size: Math.max(4, Math.ceil(uniformsData.byteLength / 4) * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
	new Uint8Array(uniformsBuffer.getMappedRange()).set(new Uint8Array(uniformsData.buffer, uniformsData.byteOffset, uniformsData.byteLength));
	uniformsBuffer.unmap();
	const tConesBuffer = device.createBuffer({ label: 'cone-intersections-t-cones', size: rayCount * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
	const bindGroupLayout = createConeIntersectionsBindGroupLayout(device);
	const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [bindGroupLayout] });

	device.pushErrorScope('validation');
	const pipeline = await device.createComputePipelineAsync({
		layout: pipelineLayout,
		compute: { module: device.createShaderModule({ code: coneIntersectionsTestWgsl }), entryPoint: 'main' },
	});
	const pipelineError = await device.popErrorScope();
	if (pipelineError) throw pipelineError;
	device.pushErrorScope('validation');
	const bindGroup = device.createBindGroup({
		layout: bindGroupLayout,
		entries: [
			{ binding: 0, resource: { buffer: matricesBuffer } },
			{ binding: 1, resource: { buffer: rawRimBuffer } },
			{ binding: 2, resource: { buffer: paddedCandidatesBuffer } },
			{ binding: 3, resource: { buffer: paddedCandidateCountsBuffer } },
			{ binding: 4, resource: { buffer: uniformsBuffer } },
			{ binding: 5, resource: { buffer: tConesBuffer } },
			{ binding: 6, resource: { buffer: paddedInvariantsBuffer } },
		],
	});
	const bindGroupError = await device.popErrorScope();
	if (bindGroupError) throw bindGroupError;

	const encoder = device.createCommandEncoder();
	const pass = encoder.beginComputePass();
	pass.setPipeline(pipeline);
	pass.setBindGroup(0, bindGroup);
	pass.dispatchWorkgroups(Math.ceil(rayCount / WORKGROUP_SIZE));
	pass.end();
	device.queue.submit([encoder.finish()]);
	await device.queue.onSubmittedWorkDone();

	const tCones = new Float32Array(await readBuffer(device, tConesBuffer, rayCount * 4));

	for (const buffer of [matricesBuffer, rawRimBuffer, candidatesBuffer, candidateCountsBuffer, invariantsBuffer, uniformsBuffer, tConesBuffer, paddedCandidatesBuffer, paddedCandidateCountsBuffer, paddedInvariantsBuffer]) buffer.destroy();
	device.destroy();
	return { tCones };
}

function compareFloatArrays(actual: Float32Array, expected: Float32Array, tolerance: number, label: string): void {
	assert(actual.length === expected.length, `${label}: length mismatch ${actual.length} != ${expected.length}`);
	for (let i = 0; i < actual.length; i += 1) {
		assertClose(actual[i] ?? 0, expected[i] ?? 0, tolerance, `${label}[${i}]`);
	}
}

Deno.test('raw-cones WebGPU matches WebGL2 reference JS', async () => {
	const scene = buildSyntheticScene();
	const expected = referenceRawCones({
		cityMatrices: scene.cityMatrices,
		citiesDict: scene.citiesDict,
		cityLinks: scene.cityLinks,
		coneLengthMeters: CONE_LENGTH_METERS,
		totalRays: CITY_COUNT * AZIMUTH_SAMPLE_COUNT,
	});
	const actual = await runRawConesWebGpu(scene);
	compareFloatArrays(actual, expected, 1e-4, 'raw-cones');
});

Deno.test('cone-intersections WebGPU matches WebGL2 reference JS', async () => {
	const scene = buildSyntheticScene();
	const expected = referenceConeIntersections({
		cityMatrices: scene.cityMatrices,
		rawRimEcef: scene.rawRimEcef,
		overlapCandidates: scene.overlapCandidates,
		overlapCandidateCounts: scene.overlapCandidateCounts,
		pairInvariants: scene.pairInvariants,
		cityCount: CITY_COUNT,
		azimuthSampleCount: AZIMUTH_SAMPLE_COUNT,
		neighborLimit: NEIGHBOR_LIMIT,
		stabilityLimit: 32,
	});
	const actual = await runConeIntersectionsWebGpu(scene, scene.rawRimEcef);
	compareFloatArrays(actual.tCones, expected.tCones, 1e-4, 'tCones');
});

Deno.test('raw-cones then cone-intersections WebGPU matches reference chain', async () => {
	const scene = buildSyntheticScene();
	const gpuRawRim = await runRawConesWebGpu(scene);
	const gpu = await runConeIntersectionsWebGpu(scene, gpuRawRim);
	const expectedRawRim = referenceRawCones({
		cityMatrices: scene.cityMatrices,
		citiesDict: scene.citiesDict,
		cityLinks: scene.cityLinks,
		coneLengthMeters: CONE_LENGTH_METERS,
		totalRays: CITY_COUNT * AZIMUTH_SAMPLE_COUNT,
	});
	const expected = referenceConeIntersections({
		cityMatrices: scene.cityMatrices,
		rawRimEcef: expectedRawRim,
		overlapCandidates: scene.overlapCandidates,
		overlapCandidateCounts: scene.overlapCandidateCounts,
		pairInvariants: scene.pairInvariants,
		cityCount: CITY_COUNT,
		azimuthSampleCount: AZIMUTH_SAMPLE_COUNT,
		neighborLimit: NEIGHBOR_LIMIT,
		stabilityLimit: 32,
	});
	compareFloatArrays(gpuRawRim, expectedRawRim, 1e-4, 'chain raw-cones');
	compareFloatArrays(gpu.tCones, expected.tCones, 1e-4, 'chain tCones');
});
