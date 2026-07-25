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

	sectors.sort((left, right) => left.length - right.length);
	let remainingSlots = Math.min(neighborLimit, candidateCount);
	const selectedIndexes: number[] = [];
	for (let sectorIndex = 0; sectorIndex < sectors.length && remainingSlots > 0; sectorIndex += 1) {
		const sector = sectors[sectorIndex];
		const sectorsRemaining = sectors.length - sectorIndex;
		const contributionNb = Math.min(sector.length, Math.ceil(remainingSlots / sectorsRemaining));
		if (contributionNb <= 0) continue;
		for (let candidateIndex = 0; candidateIndex < contributionNb; candidateIndex += 1) {
			selectedIndexes.push(sector[candidateIndex]);
		}
		remainingSlots -= contributionNb;
	}

	return selectedIndexes.sort((left, right) => {
		const leftAzimuth = candidateData.azimuths[left] ?? 0;
		const rightAzimuth = candidateData.azimuths[right] ?? 0;
		return (
			leftAzimuth - rightAzimuth ||
			(candidateData.distances[left] ?? 0) - (candidateData.distances[right] ?? 0) ||
			(candidateData.destinationIndexes[left] ?? 0) - (candidateData.destinationIndexes[right] ?? 0)
		);
	});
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
