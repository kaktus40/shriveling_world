import type { PreparedDataset } from '../../data';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '../types';

/** Builds the annual dynamic state reused by raw cones and final stages. */
export function computeDynamicTownPrecomputeForYearCpu(
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
	year: number,
): DynamicTownPrecompute {
	const { cities, edges, yearlyRoadAlphaRadians } = preparedDataset;
	const roadAlphaRadians = yearlyRoadAlphaRadians.get(year) ?? new Float32Array(cities.length);
	const roadAlpha = roadAlphaRadians.length > 0 ? roadAlphaRadians[0] : 0;
	const cityLinkCounts = new Uint32Array(cities.length);
	const cityLinkOffsets = new Uint32Array(cities.length);
	const cityLinkDestinationIndexes = new Uint32Array(edges.length);
	const cityLinkAzimuthRadians = new Float32Array(edges.length);
	const cityLinkAlphaRadians = new Float32Array(edges.length);
	const cityFastestTerrestrialAlphaRadians = new Float32Array(cities.length);

	for (const edge of edges) {
		cityLinkCounts[edge.originCityIndex] += 1;
	}

	let cursor = 0;
	for (let cityIndex = 0; cityIndex < cities.length; cityIndex += 1) {
		cityLinkOffsets[cityIndex] = cursor;
		cursor += cityLinkCounts[cityIndex];
	}

	const nextSlot = new Uint32Array(cityLinkOffsets);
	for (const edge of edges) {
		const slot = nextSlot[edge.originCityIndex];
		const pairOffset = (edge.originCityIndex * cities.length + edge.destinationCityIndex) * 4;
		const originAlpha = roadAlphaRadians[edge.originCityIndex] ?? 0;
		const destinationAlpha = roadAlphaRadians[edge.destinationCityIndex] ?? 0;
		cityLinkDestinationIndexes[slot] = edge.destinationCityIndex;
		cityLinkAzimuthRadians[slot] = staticTown.cityPairInvariants[pairOffset + 0] ?? 0;
		cityLinkAlphaRadians[slot] = 0.5 * (originAlpha + destinationAlpha);
		nextSlot[edge.originCityIndex] += 1;
	}

	for (let cityIndex = 0; cityIndex < cities.length; cityIndex += 1) {
		const linkCount = cityLinkCounts[cityIndex];
		let fastest = Number.POSITIVE_INFINITY;
		for (let linkOffset = cityLinkOffsets[cityIndex]; linkOffset < cityLinkOffsets[cityIndex] + linkCount; linkOffset += 1) {
			fastest = Math.min(fastest, cityLinkAlphaRadians[linkOffset] ?? Number.POSITIVE_INFINITY);
		}
		cityFastestTerrestrialAlphaRadians[cityIndex] = Number.isFinite(fastest)
			? fastest
			: roadAlphaRadians[cityIndex] ?? 0;
	}

	return {
		datasetKey: preparedDataset.datasetKey,
		year,
		roadAlphaRadians,
		roadAlpha,
		cityLinkOffsets,
		cityLinkCounts,
		cityLinkDestinationIndexes,
		cityLinkAzimuthRadians,
		cityLinkAlphaRadians,
		cityFastestTerrestrialAlphaRadians,
	};
}

