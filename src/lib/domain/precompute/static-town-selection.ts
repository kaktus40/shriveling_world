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
	if (neighborLimit <= 0 || sectorCount <= 0 || candidates.length === 0) return [];
	const sectors: NeighborCandidate[][] = Array.from({ length: sectorCount }, () => []);
	for (const candidate of candidates) {
		const sectorIndex = Math.min(Math.max(candidate.sectorIndex, 0), sectorCount - 1);
		sectors[sectorIndex]?.push(candidate);
	}
	for (const sector of sectors) {
		sector.sort((left, right) =>
			left.distance - right.distance || left.azimuth - right.azimuth || left.destinationIndex - right.destinationIndex,
		);
	}

	const orderedSectors = [...sectors].sort((left, right) => left.length - right.length);
	let remainingSlots = Math.min(neighborLimit, candidates.length);
	const selected: NeighborCandidate[] = [];
	for (let sectorIndex = 0; sectorIndex < orderedSectors.length && remainingSlots > 0; sectorIndex += 1) {
		const sector = orderedSectors[sectorIndex];
		const sectorsRemaining = orderedSectors.length - sectorIndex;
		const contributionNb = Math.min(sector.length, Math.ceil(remainingSlots / sectorsRemaining));
		if (contributionNb <= 0) continue;
		selected.push(...sector.slice(0, contributionNb));
		remainingSlots -= contributionNb;
	}

	return selected.sort((left, right) =>
		left.azimuth - right.azimuth || left.distance - right.distance || left.destinationIndex - right.destinationIndex,
	);
}
