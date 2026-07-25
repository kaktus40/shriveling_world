import { selectOverlapCandidateIndexes, type NeighborCandidateArrays } from './static-town-selection';
import type { StaticTownPrecompute } from './types';

export interface StaticTownPairwiseBuffers {
	readonly cityNed2EcefMatrices: Float32Array;
	readonly cityPairInvariants: Float32Array;
	readonly cityPairSectorIndexes: Uint32Array;
	readonly cityPairCurveControlsEcef: Float32Array;
}

export function assembleStaticTownPrecompute(
	datasetKey: string,
	cityCount: number,
	sectorCount: number,
	neighborLimit: number,
	pairwise: StaticTownPairwiseBuffers,
): StaticTownPrecompute {
	const { cityNed2EcefMatrices, cityPairInvariants, cityPairSectorIndexes, cityPairCurveControlsEcef } = pairwise;
	const overlapCandidates = new Uint32Array(cityCount * neighborLimit);
	const overlapCandidateCounts = new Uint32Array(cityCount);
	const destinationIndexes: number[] = [];
	const azimuths: number[] = [];
	const distances: number[] = [];
	const sectorIndexes: number[] = [];

	for (let originCityIndex = 0; originCityIndex < cityCount; originCityIndex += 1) {
		destinationIndexes.length = 0;
		azimuths.length = 0;
		distances.length = 0;
		sectorIndexes.length = 0;
		for (let destinationCityIndex = 0; destinationCityIndex < cityCount; destinationCityIndex += 1) {
			if (originCityIndex === destinationCityIndex) continue;
			const pairIndex = originCityIndex * cityCount + destinationCityIndex;
			const pairOffset = pairIndex * 4;
			destinationIndexes.push(destinationCityIndex);
			azimuths.push(cityPairInvariants[pairOffset] ?? 0);
			distances.push(cityPairInvariants[pairOffset + 2] ?? 0);
			sectorIndexes.push(cityPairSectorIndexes[pairIndex] ?? 0);
		}

		const candidateData: NeighborCandidateArrays = { destinationIndexes, azimuths, distances, sectorIndexes };
		const selectedCandidateIndexes = selectOverlapCandidateIndexes(candidateData, sectorCount, neighborLimit);
		overlapCandidateCounts[originCityIndex] = selectedCandidateIndexes.length;
		for (let candidateIndex = 0; candidateIndex < selectedCandidateIndexes.length; candidateIndex += 1) {
			overlapCandidates[originCityIndex * neighborLimit + candidateIndex] = destinationIndexes[selectedCandidateIndexes[candidateIndex]] ?? 0;
		}
	}

	return {
		datasetKey,
		cityCount,
		sectorCount,
		neighborLimit,
		cityNed2EcefMatrices,
		cityPairInvariants,
		cityPairSectorIndexes,
		cityPairCurveControlsEcef,
		overlapCandidates,
		overlapCandidateCounts,
	};
}
