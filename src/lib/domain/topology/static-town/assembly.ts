import { selectOverlapCandidateIndexes } from './selection';
import type { StaticTownPrecompute } from '../types';
import { buildNeighborCandidateDataFromMatrices } from './pair-metrics';
import type { PairwiseTablePayload } from '$lib/compute/backends/pairwise-table-runtime';
import { AZIMUTH_CELL_COUNT } from '$lib/domain/topology';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';

const TWO_PI = Math.PI * 2;

export interface StaticTownPairwiseBuffers {
	readonly cityNed2EcefMatrices: Float32Array;
}

export interface StaticTownPairwiseTable {
	readonly pairwiseTable: PairwiseTablePayload;
}

function buildNeighborCandidateDataFromPairwiseTable(
	pairwiseTable: PairwiseTablePayload,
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
		const pairIndex = originCityIndex * cityCount + destinationCityIndex;
		const distanceRadians = pairwiseTable.distanceRadians[pairIndex] ?? 0;
		const azimuthBits = pairwiseTable.azimuthBits[pairIndex] ?? 0;
		const forwardAzimuthRadians = (azimuthBits / AZIMUTH_CELL_COUNT) * TWO_PI;
		destinationIndexes.push(destinationCityIndex);
		azimuths.push(forwardAzimuthRadians);
		distances.push(distanceRadians);
		sectorIndexes.push(Math.min(sectorCount - 1, Math.floor((forwardAzimuthRadians * sectorCount) / TWO_PI)));
	}
	return { destinationIndexes, azimuths, distances, sectorIndexes };
}

/** Mirrors the master merger ratio: cone length = radius * min(0.99, 2 * maxPairDistanceRadians). */
export function computeConeLengthMeters(maxPairDistanceRadians: number): number {
	return EARTH_RADIUS_METERS * Math.min(0.99, 2 * maxPairDistanceRadians);
}

export function assembleStaticTownPrecompute(
	datasetKey: string,
	cityCount: number,
	sectorCount: number,
	neighborLimit: number,
	pairwise: StaticTownPairwiseBuffers | StaticTownPairwiseTable,
): StaticTownPrecompute {
	const hasPairwiseTable = 'pairwiseTable' in pairwise;
	const cityNed2EcefMatrices = hasPairwiseTable
		? new Float32Array(0)
		: (pairwise as StaticTownPairwiseBuffers).cityNed2EcefMatrices;
	const overlapCandidates = new Uint32Array(cityCount * neighborLimit);
	const overlapCandidateCounts = new Uint32Array(cityCount);
	let maxPairDistanceRadians = 0;

	for (let originCityIndex = 0; originCityIndex < cityCount; originCityIndex += 1) {
		const candidateData = hasPairwiseTable
			? buildNeighborCandidateDataFromPairwiseTable((pairwise as StaticTownPairwiseTable).pairwiseTable, originCityIndex, cityCount, sectorCount)
			: buildNeighborCandidateDataFromMatrices(cityNed2EcefMatrices, originCityIndex, cityCount, sectorCount);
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
