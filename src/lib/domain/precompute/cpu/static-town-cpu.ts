import type { PreparedDataset } from '../../data';
import type { StaticTownPrecompute, StaticTownPrecomputeOptions } from '../types';

const EARTH_RADIUS_METERS = 6_371_000;
const TWO_PI = Math.PI * 2;

function createVector(x: number, y: number, z: number): [number, number, number] {
	return [x, y, z];
}

function normalize(vector: [number, number, number]): [number, number, number] {
	const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
	return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function sphericalToCartesian(longitudeRadians: number, latitudeRadians: number): [number, number, number] {
	const cosLatitude = Math.cos(latitudeRadians);
	return [
		EARTH_RADIUS_METERS * cosLatitude * Math.cos(longitudeRadians),
		EARTH_RADIUS_METERS * cosLatitude * Math.sin(longitudeRadians),
		EARTH_RADIUS_METERS * Math.sin(latitudeRadians),
	];
}

function toNedBasis(longitudeRadians: number, latitudeRadians: number): {
	readonly north: [number, number, number];
	readonly east: [number, number, number];
	readonly down: [number, number, number];
	readonly position: [number, number, number];
} {
	const cosLatitude = Math.cos(latitudeRadians);
	const sinLatitude = Math.sin(latitudeRadians);
	const cosLongitude = Math.cos(longitudeRadians);
	const sinLongitude = Math.sin(longitudeRadians);

	const north = normalize(createVector(-sinLatitude * cosLongitude, -sinLatitude * sinLongitude, cosLatitude));
	const east = normalize(createVector(-sinLongitude, cosLongitude, 0));
	const down = normalize(createVector(-cosLatitude * cosLongitude, -cosLatitude * sinLongitude, -sinLatitude));

	return {
		north,
		east,
		down,
		position: sphericalToCartesian(longitudeRadians, latitudeRadians),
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
	const overlapCandidates = new Uint32Array(cityCount * options.neighborLimit);
	const overlapCandidateCounts = new Uint32Array(cityCount);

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
		const candidates: Array<{ destinationIndex: number; distance: number }> = [];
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
			cityPairSectorIndexes[pairIndex] = Math.floor((forwardAzimuth * options.sectorCount) / TWO_PI);
			if (originCity.cityIndex !== destinationCity.cityIndex) {
				candidates.push({
					destinationIndex: destinationCity.cityIndex,
					distance,
				});
			}
		}
		candidates.sort((left, right) => left.distance - right.distance);
		const candidateCount = Math.min(options.neighborLimit, candidates.length);
		overlapCandidateCounts[originCity.cityIndex] = candidateCount;
		for (let candidateIndex = 0; candidateIndex < candidateCount; candidateIndex += 1) {
			overlapCandidates[originCity.cityIndex * options.neighborLimit + candidateIndex] =
				candidates[candidateIndex].destinationIndex;
		}
	}

	return {
		datasetKey: preparedDataset.datasetKey,
		cityNed2EcefMatrices,
		cityPairInvariants,
		cityPairSectorIndexes,
		overlapCandidates,
		overlapCandidateCounts,
	};
}
