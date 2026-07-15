import { selectOverlapCandidates, type NeighborCandidate } from './static-town-selection';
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

	for (let originCityIndex = 0; originCityIndex < cityCount; originCityIndex += 1) {
		const candidates: NeighborCandidate[] = [];
		for (let destinationCityIndex = 0; destinationCityIndex < cityCount; destinationCityIndex += 1) {
			if (originCityIndex === destinationCityIndex) continue;
			const pairIndex = originCityIndex * cityCount + destinationCityIndex;
			const pairOffset = pairIndex * 4;
			const sectorIndex = cityPairSectorIndexes[pairIndex] ?? 0;
			candidates.push({
				destinationIndex: destinationCityIndex,
				azimuth: cityPairInvariants[pairOffset] ?? 0,
				distance: cityPairInvariants[pairOffset + 2] ?? 0,
				sectorIndex,
			});
		}

		const selectedCandidates = selectOverlapCandidates(candidates, sectorCount, neighborLimit);
		overlapCandidateCounts[originCityIndex] = selectedCandidates.length;
		for (let candidateIndex = 0; candidateIndex < selectedCandidates.length; candidateIndex += 1) {
			overlapCandidates[originCityIndex * neighborLimit + candidateIndex] = selectedCandidates[candidateIndex].destinationIndex;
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
