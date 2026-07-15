export interface NeighborCandidate {
	readonly destinationIndex: number;
	readonly azimuth: number;
	readonly distance: number;
	readonly sectorIndex: number;
}

export function selectOverlapCandidates(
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
