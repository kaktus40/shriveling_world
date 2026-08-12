import { selectOverlapCandidateIndexes } from './static-town-selection';
import type { StaticTownPrecompute } from './types';
import { buildNeighborCandidateDataFromMatrices } from './static-town-pair-metrics';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';

const TWO_PI = Math.PI * 2;

export interface StaticTownPairwiseBuffers {
	readonly cityNed2EcefMatrices: Float32Array;
}

/** Mirrors the master merger ratio: cone length = radius * min(0.99, 2 * maxDistanceRadians). */
export function computeConeLengthMeters(maxPairDistanceRadians: number): number {
	return EARTH_RADIUS_METERS * Math.min(0.99, 2 * maxPairDistanceRadians);
}

export function assembleStaticTownPrecompute(
	datasetKey: string,
	cityCount: number,
	sectorCount: number,
	neighborLimit: number,
	pairwise: StaticTownPairwiseBuffers,
): StaticTownPrecompute {
	const { cityNed2EcefMatrices } = pairwise;
	const overlapCandidates = new Uint32Array(cityCount * neighborLimit);
	const overlapCandidateCounts = new Uint32Array(cityCount);
	let maxPairDistanceRadians = 0;

	for (let originCityIndex = 0; originCityIndex < cityCount; originCityIndex += 1) {
		const candidateData = buildNeighborCandidateDataFromMatrices(cityNed2EcefMatrices, originCityIndex, cityCount, sectorCount);
		for (const distanceRadians of candidateData.distances) {
			if (distanceRadians > maxPairDistanceRadians) {
				maxPairDistanceRadians = distanceRadians;
			}
		}

		const selectedCandidateIndexes = selectOverlapCandidateIndexes(candidateData, sectorCount, neighborLimit);
		overlapCandidateCounts[originCityIndex] = selectedCandidateIndexes.length;
		for (let candidateIndex = 0; candidateIndex < selectedCandidateIndexes.length; candidateIndex += 1) {
			overlapCandidates[originCityIndex * neighborLimit + candidateIndex] = candidateData.destinationIndexes[selectedCandidateIndexes[candidateIndex]] ?? 0;
		}
	}

	return {
		datasetKey,
		cityCount,
		sectorCount,
		neighborLimit,
		cityNed2EcefMatrices,
		overlapCandidates,
		overlapCandidateCounts,
		coneLengthMeters: computeConeLengthMeters(maxPairDistanceRadians),
	};
}
