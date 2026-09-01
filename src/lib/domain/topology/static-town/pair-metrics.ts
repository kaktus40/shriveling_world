import { AZIMUTH_CELL_COUNT } from '$lib/domain/topology';
import type { PairwiseTablePayload } from '$lib/compute/backends/pairwise-table-runtime';

const TWO_PI = Math.PI * 2;
const RAD_TO_DEG = 180 / Math.PI;

function clamp(value: number, minValue: number, maxValue: number): number {
	return Math.min(maxValue, Math.max(minValue, value));
}

/** Reads a city's ECEF position (meters) from the translation column (offset 12-14) of cityNed2EcefMatrices. */
export function readCityPositionEcef(cityNed2EcefMatrices: Float32Array, cityIndex: number): [number, number, number] {
	const offset = cityIndex * 16;
	return [
		cityNed2EcefMatrices[offset + 12] ?? 0,
		cityNed2EcefMatrices[offset + 13] ?? 0,
		cityNed2EcefMatrices[offset + 14] ?? 0,
	];
}

/**
 * Dot/cross optimization: positions are at Earth radius (uniform magnitude).
 * Normalize once, then:
 *   cos(θ) = dot(u, v) → distance = acos(dot)
 *   azimuth via local north/east frame from unit vectors.
 * Eliminates asin + atan2 + sin/cos chain of the old lat/lon path.
 */
export function computePairDistanceAndAzimuthFromMatrices(
	cityNed2EcefMatrices: Float32Array,
	originCityIndex: number,
	destinationCityIndex: number,
): { readonly distanceRadians: number; readonly forwardAzimuthRadians: number } {
	const [ox, oy, oz] = readCityPositionEcef(cityNed2EcefMatrices, originCityIndex);
	const [dx, dy, dz] = readCityPositionEcef(cityNed2EcefMatrices, destinationCityIndex);

	const oLen = Math.hypot(ox, oy, oz) || 1;
	const dLen = Math.hypot(dx, dy, dz) || 1;
	const ux = ox / oLen;
	const uy = oy / oLen;
	const uz = oz / oLen;
	const vx = dx / dLen;
	const vy = dy / dLen;
	const vz = dz / dLen;

	const dot = ux * vx + uy * vy + uz * vz;
	const distanceRadians = Math.acos(clamp(dot, -1, 1));

	const northScale = Math.hypot(ux, uz) || 1e-10;
	const nx = -ux * uy / northScale;
	const ny = (ux * ux + uz * uz) / northScale;
	const nz = -uz * uy / northScale;

	const ex = uy * nz - uz * ny;
	const ey = uz * nx - ux * nz;
	const ez = ux * ny - uy * nx;

	const tx = vx - dot * ux;
	const ty = vy - dot * uy;
	const tz = vz - dot * uz;

	const northComp = tx * nx + ty * ny + tz * nz;
	const eastComp = tx * ex + ty * ey + tz * ez;

	const forwardAzimuth = (() => {
		const angle = Math.atan2(eastComp, northComp);
		return angle >= 0 ? angle : angle + TWO_PI;
	})();

	return { distanceRadians, forwardAzimuthRadians: forwardAzimuth };
}

export function buildNeighborCandidateDataFromMatrices(
	cityNed2EcefMatrices: Float32Array,
	originCityIndex: number,
	cityCount: number,
	sectorCount: number,
): {
	destinationIndexes: number[];
	azimuths: number[];
	distances: number[];
	sectorIndexes: number[];
} {
	const destinationIndexes: number[] = [];
	const azimuths: number[] = [];
	const distances: number[] = [];
	const sectorIndexes: number[] = [];
	for (let destinationCityIndex = 0; destinationCityIndex < cityCount; destinationCityIndex += 1) {
		if (originCityIndex === destinationCityIndex) continue;
		const pair = computePairDistanceAndAzimuthFromMatrices(cityNed2EcefMatrices, originCityIndex, destinationCityIndex);
		destinationIndexes.push(destinationCityIndex);
		azimuths.push(pair.forwardAzimuthRadians);
		distances.push(pair.distanceRadians);
		sectorIndexes.push(Math.min(sectorCount - 1, Math.floor((pair.forwardAzimuthRadians * sectorCount) / TWO_PI)));
	}
	return { destinationIndexes, azimuths, distances, sectorIndexes };
}

export function buildPairwiseTableFromMatrices(
	cityNed2EcefMatrices: Float32Array,
	cityCount: number,
): PairwiseTablePayload {
	const pairCount = cityCount * cityCount;
	const azimuthBits = new Uint32Array(pairCount);
	const distanceRadians = new Float32Array(pairCount);

	for (let originCityIndex = 0; originCityIndex < cityCount; originCityIndex += 1) {
		for (let destinationCityIndex = 0; destinationCityIndex < cityCount; destinationCityIndex += 1) {
			const pairIndex = originCityIndex * cityCount + destinationCityIndex;
			if (originCityIndex === destinationCityIndex) {
				azimuthBits[pairIndex] = 0;
				distanceRadians[pairIndex] = 0;
				continue;
			}
			const pair = computePairDistanceAndAzimuthFromMatrices(cityNed2EcefMatrices, originCityIndex, destinationCityIndex);
			distanceRadians[pairIndex] = pair.distanceRadians;
			azimuthBits[pairIndex] = Math.min(
				AZIMUTH_CELL_COUNT - 1,
				Math.round(pair.forwardAzimuthRadians * RAD_TO_DEG * 100),
			);
		}
	}

	return { azimuthBits, distanceRadians };
}
