export interface NeighborCandidate {
	readonly destinationIndex: number;
	readonly azimuth: number;
	readonly distance: number;
	readonly sectorIndex: number;
}

export interface NeighborCandidateArrays {
	readonly destinationIndexes: readonly number[];
	readonly azimuths: readonly number[];
	readonly distances: readonly number[];
	readonly sectorIndexes: readonly number[];
}

export function selectOverlapCandidateIndexes(
	candidateData: NeighborCandidateArrays,
	sectorCount: number,
	neighborLimit: number,
): number[] {
	const candidateCount = candidateData.destinationIndexes.length;
	if (neighborLimit <= 0 || sectorCount <= 0 || candidateCount === 0) return [];

	const sectors: number[][] = Array.from({ length: sectorCount }, () => []);
	for (let candidateIndex = 0; candidateIndex < candidateCount; candidateIndex += 1) {
		const sectorIndex = Math.min(Math.max(candidateData.sectorIndexes[candidateIndex] ?? 0, 0), sectorCount - 1);
		sectors[sectorIndex]?.push(candidateIndex);
	}
	for (const sector of sectors) {
		sector.sort((left, right) => {
			const leftDistance = candidateData.distances[left] ?? 0;
			const rightDistance = candidateData.distances[right] ?? 0;
			return (
				leftDistance - rightDistance ||
				(candidateData.azimuths[left] ?? 0) - (candidateData.azimuths[right] ?? 0) ||
				(candidateData.destinationIndexes[left] ?? 0) - (candidateData.destinationIndexes[right] ?? 0)
			);
		});
	}

	const slotLimit = Math.min(neighborLimit, candidateCount);
	const selectedIndexes: number[] = [];
	let depth = 0;
	while (selectedIndexes.length < slotLimit) {
		let addedAtDepth = false;
		for (let sectorIndex = 0; sectorIndex < sectors.length && selectedIndexes.length < slotLimit; sectorIndex += 1) {
			const candidateIndex = sectors[sectorIndex]?.[depth];
			if (candidateIndex === undefined) continue;
			selectedIndexes.push(candidateIndex);
			addedAtDepth = true;
		}
		if (!addedAtDepth) break;
		depth += 1;
	}

	return selectedIndexes;
}

export function selectOverlapCandidates(
	candidates: readonly NeighborCandidate[],
	sectorCount: number,
	neighborLimit: number,
): NeighborCandidate[] {
	if (neighborLimit <= 0 || sectorCount <= 0 || candidates.length === 0) return [];
	const destinationIndexes = new Array<number>(candidates.length);
	const azimuths = new Array<number>(candidates.length);
	const distances = new Array<number>(candidates.length);
	const sectorIndexes = new Array<number>(candidates.length);
	for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex += 1) {
		const candidate = candidates[candidateIndex];
		destinationIndexes[candidateIndex] = candidate.destinationIndex;
		azimuths[candidateIndex] = candidate.azimuth;
		distances[candidateIndex] = candidate.distance;
		sectorIndexes[candidateIndex] = candidate.sectorIndex;
	}
	const selectedIndexes = selectOverlapCandidateIndexes(
		{ destinationIndexes, azimuths, distances, sectorIndexes },
		sectorCount,
		neighborLimit,
	);
	const selected: NeighborCandidate[] = [];
	for (const candidateIndex of selectedIndexes) {
		const candidate = candidates[candidateIndex];
		if (candidate) selected.push(candidate);
	}
	return selected;
}
