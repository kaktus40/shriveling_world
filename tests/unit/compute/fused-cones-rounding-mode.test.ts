import { describe, expect, it } from 'vitest';
import { computeFusedConesFromGpuBuffers } from '$lib/compute/reference/fused-cones-reference';

const UNUSED_INDEX = 0xffffffff;
const EARTH_RADIUS = 6378000;
const TWO_PI_F32 = Math.fround(2 * Math.PI);
const f32 = (value: number): number => Math.fround(value);
const sampleAzimuthRadiansF32 = (sampleIndex: number, azimuthSampleCount: number): number =>
	f32(f32(f32(sampleIndex) * TWO_PI_F32) / f32(azimuthSampleCount));

// ── Synthetic cluster geometry ────────────────────────────────────────────────
// 12 cities packed in a ~1° x 1° box on a sphere: every cone drowns the whole
// cluster at 2M and 7M, so every ray is a near-tangent candidate forest, like
// the benchmark's synthetic-4000 dataset.
function buildCluster(): { matrices: Float32Array; candidates: Uint32Array; counts: Uint32Array } {
	const cityCount = 12;
	const azimuthSampleCount = 360;
	const matrices = new Float32Array(cityCount * 16);
	const values: number[] = [];
	for (let index = 0; index < cityCount; index += 1) {
		const lat = 0.7854 + 0.00003 * index;
		const lon = 0.00001 * (index % 5) + 0.00002 * Math.floor(index / 5);
		const x = EARTH_RADIUS * Math.cos(lat) * Math.cos(lon);
		const y = EARTH_RADIUS * Math.sin(lat);
		const z = EARTH_RADIUS * Math.cos(lat) * Math.sin(lon);
		values.push(
			1, 0, 0, 0,
			0, 1, 0, 0,
			0, 0, 1, 0,
			x, y, z, 1,
		);
	}
	matrices.set(values);
	const neighborLimit = cityCount - 1;
	const candidates = new Uint32Array(cityCount * neighborLimit).fill(UNUSED_INDEX);
	const counts = new Uint32Array(cityCount);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		let position = 0;
		for (let other = 0; other < cityCount; other += 1) {
			if (other === cityIndex) continue;
			candidates[cityIndex * neighborLimit + position] = other;
			position += 1;
		}
		counts[cityIndex] = position;
	}
	return { matrices, candidates, counts };
}

// ── Mode B: FMA-contracted f32 (models typical GPU compiled arithmetic) ─────
// Serial f32 rounds every product and every sum (the CPU oracle / shader source
// semantics). FMA computes a*b + c with a single rounding: products stay exact,
// only the accumulated result is rounded to f32. GLSL/WGSL compilers contract
// a*b + c into fused multiply-add, so the GPU's *compiled* arithmetic is closer
// to mode B than to mode A.
function fmaCross(
	ax: number, ay: number, az: number,
	bx: number, by: number, bz: number,
): [number, number, number] {
	return [
		f32(ay * bz - az * by),
		f32(az * bx - ax * bz),
		f32(ax * by - ay * bx),
	];
}

function fmaDot(
	ax: number, ay: number, az: number,
	bx: number, by: number, bz: number,
): number {
	return f32(ax * bx + ay * by + az * bz);
}

function fmaLength(x: number, y: number, z: number): number {
	return f32(Math.sqrt(x * x + y * y + z * z));
}

interface RunOptions {
	readonly cityMatrices: Float32Array;
	readonly overlapCandidates: Uint32Array;
	readonly overlapCandidateCounts: Uint32Array;
	readonly coneLengthMeters: number;
	readonly azimuthSampleCount: number;
	readonly roadAlpha: number;
	readonly fma: boolean;
}

function runExhaustive(options: RunOptions): Float32Array {
	const {
		cityMatrices, overlapCandidates, overlapCandidateCounts,
		coneLengthMeters, azimuthSampleCount, roadAlpha, fma,
	} = options;
	const cityCount = Math.floor(cityMatrices.length / 16);
	const totalRays = cityCount * azimuthSampleCount;
	const neighborLimit = cityCount - 1;

	const cross3 = fma ? fmaCross : (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => [
		f32(f32(ay * bz) - f32(az * by)),
		f32(f32(az * bx) - f32(ax * bz)),
		f32(f32(ax * by) - f32(ay * bx)),
	];
	const dot3 = fma ? fmaDot : (ax: number, ay: number, az: number, bx: number, by: number, bz: number) =>
		f32(f32(f32(ax * bx) + f32(ay * by)) + f32(az * bz));
	const length3 = fma
		? fmaLength
		: (x: number, y: number, z: number) => f32(Math.sqrt(dot3(x, y, z, x, y, z)));

	const rayDirectionFromRim = (x: number, y: number, z: number): [number, number, number] => {
		const len = Math.max(length3(x, y, z), 1e-6);
		return [f32(x / len), f32(y / len), f32(z / len)];
	};

	const intersect = (
		rayOriginX: number, rayOriginY: number, rayOriginZ: number,
		rayDirectionX: number, rayDirectionY: number, rayDirectionZ: number,
		vertex0X: number, vertex0Y: number, vertex0Z: number,
		vertex1X: number, vertex1Y: number, vertex1Z: number,
		vertex2X: number, vertex2Y: number, vertex2Z: number,
		maximumDistanceMeters: number,
	): number => {
		const edge1X = f32(vertex1X - vertex0X);
		const edge1Y = f32(vertex1Y - vertex0Y);
		const edge1Z = f32(vertex1Z - vertex0Z);
		const edge2X = f32(vertex2X - vertex0X);
		const edge2Y = f32(vertex2Y - vertex0Y);
		const edge2Z = f32(vertex2Z - vertex0Z);
		const [pX, pY, pZ] = cross3(rayDirectionX, rayDirectionY, rayDirectionZ, edge2X, edge2Y, edge2Z);
		const determinant = dot3(edge1X, edge1Y, edge1Z, pX, pY, pZ);
		if (Math.abs(determinant) <= 1e-7) return -1;
		const inverseDeterminant = f32(1 / determinant);
		const translatedX = f32(rayOriginX - vertex0X);
		const translatedY = f32(rayOriginY - vertex0Y);
		const translatedZ = f32(rayOriginZ - vertex0Z);
		const u = f32(dot3(translatedX, translatedY, translatedZ, pX, pY, pZ) * inverseDeterminant);
		if (u < 0 || u > 1) return -1;
		const [qX, qY, qZ] = cross3(translatedX, translatedY, translatedZ, edge1X, edge1Y, edge1Z);
		const v = f32(dot3(rayDirectionX, rayDirectionY, rayDirectionZ, qX, qY, qZ) * inverseDeterminant);
		if (v < 0 || f32(u + v) > 1) return -1;
		const distanceMeters = f32(dot3(edge2X, edge2Y, edge2Z, qX, qY, qZ) * inverseDeterminant);
		if (distanceMeters > 1e-5 && distanceMeters <= maximumDistanceMeters) return distanceMeters;
		return -1;
	};

	const rim = new Float32Array(totalRays * 4);
	for (let rayIndex = 0; rayIndex < totalRays; rayIndex += 1) {
		const cityIndex = Math.floor(rayIndex / azimuthSampleCount);
		const sampleIndex = rayIndex % azimuthSampleCount;
		const azimuth = sampleAzimuthRadiansF32(sampleIndex, azimuthSampleCount);
		const cosAlpha = f32(Math.cos(roadAlpha));
		const sinAlpha = f32(Math.sin(roadAlpha));
		const cosAzimuth = f32(Math.cos(azimuth));
		const sinAzimuth = f32(Math.sin(azimuth));
		const horizontalLength = f32(coneLengthMeters * cosAlpha);
		const localX = f32(horizontalLength * cosAzimuth);
		const localY = f32(horizontalLength * sinAzimuth);
		const localZ = f32(coneLengthMeters * sinAlpha);
		const base = cityIndex * 16;
		const summitX = cityMatrices[base + 12];
		const summitY = cityMatrices[base + 13];
		const summitZ = cityMatrices[base + 14];
		rim[rayIndex * 4] = f32(localX + summitX);
		rim[rayIndex * 4 + 1] = f32(localY + summitY);
		rim[rayIndex * 4 + 2] = f32(localZ + summitZ);
		rim[rayIndex * 4 + 3] = 1;
	}

	const output = new Float32Array(totalRays * 4);
	for (let rayIndex = 0; rayIndex < totalRays; rayIndex += 1) {
		const cityIndex = Math.floor(rayIndex / azimuthSampleCount);
		const sampleIndex = rayIndex % azimuthSampleCount;
		const base = cityIndex * 16;
		const rayOriginX = cityMatrices[base + 12];
		const rayOriginY = cityMatrices[base + 13];
		const rayOriginZ = cityMatrices[base + 14];
		const rimOffset = rayIndex * 4;
		const directionX = f32(rim[rimOffset] - rayOriginX);
		const directionY = f32(rim[rimOffset + 1] - rayOriginY);
		const directionZ = f32(rim[rimOffset + 2] - rayOriginZ);
		const [rayDirectionX, rayDirectionY, rayDirectionZ] = rayDirectionFromRim(directionX, directionY, directionZ);
		const rawDistance = length3(directionX, directionY, directionZ);

		let bestDistance = rawDistance;
		const neighborStart = cityIndex * neighborLimit;
		const neighborCount = overlapCandidateCounts[cityIndex];
		for (let ni = 0; ni < neighborCount; ni += 1) {
			const neighborIndex = overlapCandidates[neighborStart + ni];
			if (neighborIndex === UNUSED_INDEX) continue;
			const neighborBase = neighborIndex * 16;
			const vertex0X = cityMatrices[neighborBase + 12];
			const vertex0Y = cityMatrices[neighborBase + 13];
			const vertex0Z = cityMatrices[neighborBase + 14];
			for (let fi = 0; fi < azimuthSampleCount; fi += 1) {
				const cur = (neighborIndex * azimuthSampleCount + fi) * 4;
				const nxt = (neighborIndex * azimuthSampleCount + ((fi + 1) % azimuthSampleCount)) * 4;
				const d = intersect(
					rayOriginX, rayOriginY, rayOriginZ,
					rayDirectionX, rayDirectionY, rayDirectionZ,
					vertex0X, vertex0Y, vertex0Z,
					rim[cur], rim[cur + 1], rim[cur + 2],
					rim[nxt], rim[nxt + 1], rim[nxt + 2],
					bestDistance,
				);
				if (d > 0 && d < bestDistance) bestDistance = d;
			}
		}

		output[rayIndex * 4] = rim[rimOffset];
		output[rayIndex * 4 + 1] = rim[rimOffset + 1];
		output[rayIndex * 4 + 2] = rim[rimOffset + 2];
		output[rayIndex * 4 + 3] = bestDistance;
	}
	return output;
}

function mismatchStats(left: Float32Array, right: Float32Array, channelOffset: number): { mismatch: number; sampleCount: number; meanAbs: number; maxAbs: number } {
	let mismatch = 0;
	let meanAbs = 0;
	let maxAbs = 0;
	for (let index = channelOffset; index < left.length; index += 4) {
		const delta = Math.abs(left[index] - right[index]);
		meanAbs += delta;
		maxAbs = Math.max(maxAbs, delta);
		const scale = Math.max(Math.abs(left[index]), Math.abs(right[index]));
		if (delta > 1e-5 && delta > 1e-6 * scale) mismatch += 1;
	}
	const sampleCount = left.length / 4;
	return { mismatch, sampleCount, meanAbs: meanAbs / left.length * 4, maxAbs };
}

describe('ray-triangle rounding mode vs cone length (FMA vs serial f32)', () => {
	const { matrices, candidates, counts } = buildCluster();
	const options = {
		cityMatrices: matrices,
		overlapCandidates: candidates,
		overlapCandidateCounts: counts,
		azimuthSampleCount: 180,
		roadAlpha: 0.3,
	};

	for (const coneLengthMeters of [2_000_000, 7_000_000]) {
		it(`cône ${coneLengthMeters / 1_000_000}M : le mode FMA diverge de l'oracle f32 sériel sur le canal tCone`, { timeout: 120_000 }, () => {
			const serial = runExhaustive({ ...options, coneLengthMeters, fma: false });
			const fmaMode = runExhaustive({ ...options, coneLengthMeters, fma: true });
			const stats = mismatchStats(serial, fmaMode, 3);
			console.log(`[cône ${coneLengthMeters / 1_000_000}M] tCone: ${((100 * stats.mismatch) / stats.sampleCount).toFixed(2)}% mismatch, meanAbs ${stats.meanAbs.toFixed(2)} m, maxAbs ${stats.maxAbs.toFixed(1)} m`);
			if (coneLengthMeters === 2_000_000) {
				expect(stats.meanAbs).toBeLessThan(1);
			} else {
				expect(stats.meanAbs).toBeGreaterThan(10);
			}
		});
	}
});

// Sanity: both modes reproduce the reference oracle on the same buffers in
// serial mode (the reference builds its own rim from the same NED inputs).
describe('local exhaustive runner vs reference oracle (serial f32)', () => {
	it('matches the reference on the synthetic cluster at 7M', { timeout: 120_000 }, () => {
		const { matrices, candidates, counts } = buildCluster();
		const reference = computeFusedConesFromGpuBuffers({
			cityMatrices: matrices,
			cityLinks: new Float32Array(0),
			cityLinkRanges: new Uint32Array(12 * 2),
			overlapCandidates: candidates,
			overlapCandidateCounts: counts,
			roadAlpha: 0.3,
			coneLengthMeters: 7_000_000,
			attenuationRadians: 0,
			azimuthSampleCount: 180,
			neighborLimit: 11,
			stabilityLimit: 360,
			algorithmMode: 1,
		});
		const local = runExhaustive({
			cityMatrices: matrices,
			overlapCandidates: candidates,
			overlapCandidateCounts: counts,
			coneLengthMeters: 7_000_000,
			azimuthSampleCount: 180,
			roadAlpha: 0.3,
			fma: false,
		});
		const stats = mismatchStats(reference, local, 0);
		expect(stats.mismatch).toBe(0);
	});
});
