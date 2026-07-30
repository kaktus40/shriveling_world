import type { AnnualTransportEdgeSample } from './annual-transport-edge-scan';
import { computePairDistanceAndAzimuthFromMatrices } from './static-town-pair-metrics';
import type { StaticTownPrecompute } from './types';
import type { AnnualEdgeSamples } from './types';

export function buildCityLinkRanges(cityLinkOffsets: Uint32Array, cityLinkCounts: Uint32Array): Uint32Array {
	const cityLinkRanges = new Uint32Array(cityLinkOffsets.length * 2);
	for (let cityIndex = 0; cityIndex < cityLinkOffsets.length; cityIndex += 1) {
		cityLinkRanges[cityIndex * 2] = cityLinkOffsets[cityIndex] ?? 0;
		cityLinkRanges[cityIndex * 2 + 1] = cityLinkCounts[cityIndex] ?? 0;
	}
	return cityLinkRanges;
}

/** Packs annual edge samples into origin-grouped cone buffers. */
export function buildAnnualEdgeConeSamples(
	activeEdges: readonly AnnualTransportEdgeSample[],
	staticTown: StaticTownPrecompute,
	cityCount: number,
): AnnualEdgeSamples['cones'] {
	const cityEdgeCounts = new Uint32Array(cityCount);
	const cityEdgeOffsets = new Uint32Array(cityCount);

	for (const edge of activeEdges) {
		cityEdgeCounts[edge.originCityIndex] += 1;
	}

	let cursor = 0;
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		cityEdgeOffsets[cityIndex] = cursor;
		cursor += cityEdgeCounts[cityIndex];
	}

	const edgeDestinationCityIndexes = new Uint32Array(activeEdges.length);
	const edgeTransportModeCodes = new Uint32Array(activeEdges.length);
	const edgeAzimuthRadians = new Float32Array(activeEdges.length);
	const edgeAlphaRadians = new Float32Array(activeEdges.length);
	const nextSlot = new Uint32Array(cityEdgeOffsets);

	for (const edge of activeEdges) {
		const slot = nextSlot[edge.originCityIndex] ?? 0;
		const pair = computePairDistanceAndAzimuthFromMatrices(
			staticTown.cityNed2EcefMatrices,
			edge.originCityIndex,
			edge.destinationCityIndex,
		);
		edgeDestinationCityIndexes[slot] = edge.destinationCityIndex;
		edgeTransportModeCodes[slot] = edge.transportModeCode;
		edgeAzimuthRadians[slot] = pair.forwardAzimuthRadians;
		edgeAlphaRadians[slot] = edge.alphaRadians;
		nextSlot[edge.originCityIndex] = slot + 1;
	}

	return {
		cityEdgeOffsets,
		cityEdgeCounts,
		edgeDestinationCityIndexes,
		edgeTransportModeCodes,
		edgeAzimuthRadians,
		edgeAlphaRadians,
	};
}
