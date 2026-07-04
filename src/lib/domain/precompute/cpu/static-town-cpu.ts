import type { PreparedDataset } from '../../data';
import { UNUSED_INDEX } from '../types';
import type { StaticTownPrecompute, StaticTownPrecomputeOptions } from '../types';
import { createNedBasis } from '../../../compute/shared/geo';

const TWO_PI = Math.PI * 2;
const EARTH_RADIUS_METERS = 6_371_000;

function createVector(x: number, y: number, z: number): [number, number, number] {
	return [x, y, z];
}

function normalize(vector: [number, number, number]): [number, number, number] {
	const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
	return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function midpointOnSphere(
	left: [number, number, number],
	right: [number, number, number],
	fallback: [number, number, number],
): [number, number, number] {
	const sum = createVector(left[0] + right[0], left[1] + right[1], left[2] + right[2]);
	const length = Math.hypot(sum[0], sum[1], sum[2]);
	if (length === 0) return fallback;
	const unit = normalize(sum);
	return [unit[0] * EARTH_RADIUS_METERS, unit[1] * EARTH_RADIUS_METERS, unit[2] * EARTH_RADIUS_METERS];
}

function writeCurveControlPoint(
	buffer: Float32Array,
	offset: number,
	pointOffset: number,
	point: [number, number, number],
): void {
	buffer[offset + pointOffset] = point[0];
	buffer[offset + pointOffset + 1] = point[1];
	buffer[offset + pointOffset + 2] = point[2];
	buffer[offset + pointOffset + 3] = 1;
}

function toNedBasis(longitudeRadians: number, latitudeRadians: number): {
	readonly north: [number, number, number];
	readonly east: [number, number, number];
	readonly down: [number, number, number];
	readonly position: [number, number, number];
} {
	const basis = createNedBasis(longitudeRadians, latitudeRadians, EARTH_RADIUS_METERS);
	return {
		north: normalize(createVector(...basis.north)),
		east: normalize(createVector(...basis.east)),
		down: normalize(createVector(...basis.down)),
		position: basis.position,
	};
}

function angularDistanceRadians(
	originLatitudeRadians: number,
	originLongitudeRadians: number,
	destinationLatitudeRadians: number,
	destinationLongitudeRadians: number,
): number {
	const deltaLongitude = destinationLongitudeRadians - originLongitudeRadians;
	const sinOriginLatitude = Math.sin(originLatitudeRadians);
	const sinDestinationLatitude = Math.sin(destinationLatitudeRadians);
	const cosOriginLatitude = Math.cos(originLatitudeRadians);
	const cosDestinationLatitude = Math.cos(destinationLatitudeRadians);
	const centralAngle =
		sinOriginLatitude * sinDestinationLatitude +
		cosOriginLatitude * cosDestinationLatitude * Math.cos(deltaLongitude);
	return Math.acos(Math.min(1, Math.max(-1, centralAngle)));
}

interface NeighborCandidate {
	readonly destinationIndex: number;
	readonly azimuth: number;
	readonly distance: number;
	readonly sectorIndex: number;
}

function selectOverlapCandidates(
	candidates: readonly NeighborCandidate[],
	sectorCount: number,
	neighborLimit: number,
): NeighborCandidate[] {
	if (neighborLimit <= 0) return [];
	const sectors: NeighborCandidate[][] = Array.from({ length: sectorCount }, () => []);
	for (const candidate of candidates) {
		sectors[candidate.sectorIndex]?.push(candidate);
	}
	for (const sector of sectors) {
		sector.sort((left, right) =>
			left.distance - right.distance || left.azimuth - right.azimuth || left.destinationIndex - right.destinationIndex,
		);
	}

	const selected: NeighborCandidate[] = [];
	let sectorCursor = 0;
	while (selected.length < neighborLimit && selected.length < candidates.length) {
		let picked = false;
		for (let scan = 0; scan < sectorCount && selected.length < neighborLimit; scan += 1) {
			const sectorIndex = (sectorCursor + scan) % sectorCount;
			const candidate = sectors[sectorIndex].shift();
			if (candidate) {
				selected.push(candidate);
				sectorCursor = (sectorIndex + 1) % sectorCount;
				picked = true;
			}
		}
		if (!picked) break;
	}

	return selected.sort((left, right) =>
		left.azimuth - right.azimuth || left.distance - right.distance || left.destinationIndex - right.destinationIndex,
	);
}

function azimuthRadians(
	originLatitudeRadians: number,
	originLongitudeRadians: number,
	destinationLatitudeRadians: number,
	destinationLongitudeRadians: number,
): number {
	const deltaLongitude = destinationLongitudeRadians - originLongitudeRadians;
	const y = Math.sin(deltaLongitude) * Math.cos(destinationLatitudeRadians);
	const x =
		Math.cos(originLatitudeRadians) * Math.sin(destinationLatitudeRadians) -
		Math.sin(originLatitudeRadians) * Math.cos(destinationLatitudeRadians) * Math.cos(deltaLongitude);
	const angle = Math.atan2(y, x);
	return angle >= 0 ? angle : angle + TWO_PI;
}

/** Builds the static town invariants reused by later passes. */
export function computeStaticTownPrecomputeCpu(
	preparedDataset: PreparedDataset,
	options: StaticTownPrecomputeOptions,
): StaticTownPrecompute {
	const { cities } = preparedDataset;
	const cityCount = cities.length;
	const cityNed2EcefMatrices = new Float32Array(cityCount * 16);
	const cityPairInvariants = new Float32Array(cityCount * cityCount * 4);
	const cityPairSectorIndexes = new Uint32Array(cityCount * cityCount);
	const cityPairCurveControlsEcef = new Float32Array(cityCount * cityCount * 16);
	const overlapCandidates = new Uint32Array(cityCount * options.neighborLimit);
	const overlapCandidateCounts = new Uint32Array(cityCount);
	overlapCandidates.fill(UNUSED_INDEX);

	for (const city of cities) {
		const basis = toNedBasis(city.longitudeRadians, city.latitudeRadians);
		const offset = city.cityIndex * 16;
		cityNed2EcefMatrices[offset + 0] = basis.north[0];
		cityNed2EcefMatrices[offset + 1] = basis.north[1];
		cityNed2EcefMatrices[offset + 2] = basis.north[2];
		cityNed2EcefMatrices[offset + 3] = 0;
		cityNed2EcefMatrices[offset + 4] = basis.east[0];
		cityNed2EcefMatrices[offset + 5] = basis.east[1];
		cityNed2EcefMatrices[offset + 6] = basis.east[2];
		cityNed2EcefMatrices[offset + 7] = 0;
		cityNed2EcefMatrices[offset + 8] = basis.down[0];
		cityNed2EcefMatrices[offset + 9] = basis.down[1];
		cityNed2EcefMatrices[offset + 10] = basis.down[2];
		cityNed2EcefMatrices[offset + 11] = 0;
		cityNed2EcefMatrices[offset + 12] = basis.position[0];
		cityNed2EcefMatrices[offset + 13] = basis.position[1];
		cityNed2EcefMatrices[offset + 14] = basis.position[2];
		cityNed2EcefMatrices[offset + 15] = 1;
	}

	for (const originCity of cities) {
		const candidates: NeighborCandidate[] = [];
		for (const destinationCity of cities) {
			const pairIndex = originCity.cityIndex * cityCount + destinationCity.cityIndex;
			const distance = angularDistanceRadians(
				originCity.latitudeRadians,
				originCity.longitudeRadians,
				destinationCity.latitudeRadians,
				destinationCity.longitudeRadians,
			);
			const forwardAzimuth = azimuthRadians(
				originCity.latitudeRadians,
				originCity.longitudeRadians,
				destinationCity.latitudeRadians,
				destinationCity.longitudeRadians,
			);
			const reverseAzimuth = azimuthRadians(
				destinationCity.latitudeRadians,
				destinationCity.longitudeRadians,
				originCity.latitudeRadians,
				originCity.longitudeRadians,
			);
			const pairOffset = pairIndex * 4;
			cityPairInvariants[pairOffset + 0] = forwardAzimuth;
			cityPairInvariants[pairOffset + 1] = reverseAzimuth;
			cityPairInvariants[pairOffset + 2] = distance;
			cityPairInvariants[pairOffset + 3] = 0;
			const sectorIndex = Math.min(options.sectorCount - 1, Math.floor((forwardAzimuth * options.sectorCount) / TWO_PI));
			cityPairSectorIndexes[pairIndex] = sectorIndex;

			const originOffset = originCity.cityIndex * 16;
			const destinationOffset = destinationCity.cityIndex * 16;
			const originPosition = createVector(
				cityNed2EcefMatrices[originOffset + 12],
				cityNed2EcefMatrices[originOffset + 13],
				cityNed2EcefMatrices[originOffset + 14],
			);
			const destinationPosition = createVector(
				cityNed2EcefMatrices[destinationOffset + 12],
				cityNed2EcefMatrices[destinationOffset + 13],
				cityNed2EcefMatrices[destinationOffset + 14],
			);
			const midpoint = originCity.cityIndex === destinationCity.cityIndex
				? originPosition
				: midpointOnSphere(originPosition, destinationPosition, originPosition);
			const pointP = originCity.cityIndex === destinationCity.cityIndex
				? originPosition
				: midpointOnSphere(originPosition, midpoint, originPosition);
			const pointQ = originCity.cityIndex === destinationCity.cityIndex
				? destinationPosition
				: midpointOnSphere(midpoint, destinationPosition, destinationPosition);
			const curveOffset = pairIndex * 16;
			writeCurveControlPoint(cityPairCurveControlsEcef, curveOffset, 0, originPosition);
			writeCurveControlPoint(cityPairCurveControlsEcef, curveOffset, 4, pointP);
			writeCurveControlPoint(cityPairCurveControlsEcef, curveOffset, 8, pointQ);
			writeCurveControlPoint(cityPairCurveControlsEcef, curveOffset, 12, destinationPosition);

			if (originCity.cityIndex !== destinationCity.cityIndex) {
				candidates.push({
					destinationIndex: destinationCity.cityIndex,
					azimuth: forwardAzimuth,
					distance,
					sectorIndex,
				});
			}
		}
		const selectedCandidates = selectOverlapCandidates(candidates, options.sectorCount, options.neighborLimit);
		const candidateCount = selectedCandidates.length;
		overlapCandidateCounts[originCity.cityIndex] = candidateCount;
		for (let candidateIndex = 0; candidateIndex < candidateCount; candidateIndex += 1) {
			overlapCandidates[originCity.cityIndex * options.neighborLimit + candidateIndex] =
				selectedCandidates[candidateIndex].destinationIndex;
		}
	}

	return {
		datasetKey: preparedDataset.datasetKey,
		cityCount,
		sectorCount: options.sectorCount,
		neighborLimit: options.neighborLimit,
		cityNed2EcefMatrices,
		cityPairInvariants,
		cityPairSectorIndexes,
		cityPairCurveControlsEcef,
		overlapCandidates,
		overlapCandidateCounts,
	};
}
