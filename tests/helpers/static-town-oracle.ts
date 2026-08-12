import type { PreparedDataset } from '../../src/lib/domain/data/index';
import { selectOverlapCandidateIndexes } from '../../src/lib/domain/precompute/static-town-selection';
import { buildNeighborCandidateDataFromMatrices } from '../../src/lib/domain/precompute/static-town-pair-metrics';
import { computeConeLengthMeters } from '../../src/lib/domain/precompute/static-town-assembly';
import type { StaticTownPrecompute, StaticTownPrecomputeOptions } from '../../src/lib/domain/precompute/types';

const TWO_PI = Math.PI * 2;
const EARTH_RADIUS_METERS = 6_371_000;

function createNedBasis(
	longitudeRadians: number,
	latitudeRadians: number,
	radius: number,
): {
	readonly north: [number, number, number];
	readonly east: [number, number, number];
	readonly down: [number, number, number];
	readonly position: [number, number, number];
} {
	const cosLatitude = Math.cos(latitudeRadians);
	const sinLatitude = Math.sin(latitudeRadians);
	const cosLongitude = Math.cos(longitudeRadians);
	const sinLongitude = Math.sin(longitudeRadians);

	return {
		north: [-sinLatitude * cosLongitude, -sinLatitude * sinLongitude, cosLatitude],
		east: [-sinLongitude, cosLongitude, 0],
		down: [-cosLatitude * cosLongitude, -cosLatitude * sinLongitude, -sinLatitude],
		position: [radius * cosLatitude * cosLongitude, radius * sinLatitude, radius * cosLatitude * sinLongitude],
	};
}

function toNedBasis(longitudeRadians: number, latitudeRadians: number): {
	readonly north: [number, number, number];
	readonly east: [number, number, number];
	readonly down: [number, number, number];
	readonly position: [number, number, number];
} {
	const basis = createNedBasis(longitudeRadians, latitudeRadians, EARTH_RADIUS_METERS);
	return {
		north: basis.north,
		east: basis.east,
		down: basis.down,
		position: basis.position,
	};
}

export function computeStaticTownPrecomputeOracle(
	preparedDataset: PreparedDataset,
	options: StaticTownPrecomputeOptions,
): StaticTownPrecompute {
	const { cities } = preparedDataset;
	const cityCount = cities.length;
	const cityNed2EcefMatrices = new Float32Array(cityCount * 16);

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

	const overlapCandidates = new Uint32Array(cityCount * options.neighborLimit);
	const overlapCandidateCounts = new Uint32Array(cityCount);
	let maxPairDistanceRadians = 0;
	for (let originCityIndex = 0; originCityIndex < cityCount; originCityIndex += 1) {
		const candidateData = buildNeighborCandidateDataFromMatrices(cityNed2EcefMatrices, originCityIndex, cityCount, options.sectorCount);
		for (const distanceRadians of candidateData.distances) {
			if (distanceRadians > maxPairDistanceRadians) {
				maxPairDistanceRadians = distanceRadians;
			}
		}
		const selectedCandidateIndexes = selectOverlapCandidateIndexes(candidateData, options.sectorCount, options.neighborLimit);
		overlapCandidateCounts[originCityIndex] = selectedCandidateIndexes.length;
		for (let candidateIndex = 0; candidateIndex < selectedCandidateIndexes.length; candidateIndex += 1) {
			overlapCandidates[originCityIndex * options.neighborLimit + candidateIndex] = candidateData.destinationIndexes[selectedCandidateIndexes[candidateIndex]] ?? 0;
		}
	}

	return {
		datasetKey: preparedDataset.datasetKey,
		cityCount,
		sectorCount: options.sectorCount,
		neighborLimit: options.neighborLimit,
		cityNed2EcefMatrices,
		overlapCandidates,
		overlapCandidateCounts,
		coneLengthMeters: computeConeLengthMeters(maxPairDistanceRadians),
	};
}

export function rebuildStaticTownNeighborSelection(
	staticTown: StaticTownPrecompute,
	neighborLimit: number,
): StaticTownPrecompute {
	const { cityCount, sectorCount, cityNed2EcefMatrices } = staticTown;
	const overlapCandidates = new Uint32Array(cityCount * neighborLimit);
	const overlapCandidateCounts = new Uint32Array(cityCount);

	for (let originCityIndex = 0; originCityIndex < cityCount; originCityIndex += 1) {
		const candidateData = buildNeighborCandidateDataFromMatrices(cityNed2EcefMatrices, originCityIndex, cityCount, sectorCount);
		const selectedCandidateIndexes = selectOverlapCandidateIndexes(candidateData, sectorCount, neighborLimit);
		overlapCandidateCounts[originCityIndex] = selectedCandidateIndexes.length;
		for (let candidateIndex = 0; candidateIndex < selectedCandidateIndexes.length; candidateIndex += 1) {
			overlapCandidates[originCityIndex * neighborLimit + candidateIndex] = candidateData.destinationIndexes[selectedCandidateIndexes[candidateIndex]] ?? 0;
		}
	}

	return {
		...staticTown,
		neighborLimit,
		overlapCandidates,
		overlapCandidateCounts,
	};
}
