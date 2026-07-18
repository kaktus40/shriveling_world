import type { PreparedDataset, ScientificDatasetTimeline } from '../data';
import type { AnnualDynamicTownPrecompute, DynamicTownPrecompute, StaticTownPrecompute } from './types';

function buildDynamicTownPrecomputeForYear(
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
	year: number,
	roadAlpha: number,
): DynamicTownPrecompute {
	const { cities, edges } = preparedDataset;
	const cityLinkCounts = new Uint32Array(cities.length);
	const cityLinkOffsets = new Uint32Array(cities.length);
	const cityLinkAzimuthRadians = new Float32Array(edges.length);
	const cityLinks = new Float32Array(edges.length * 2);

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
		cityLinkAzimuthRadians[slot] = staticTown.cityPairInvariants[pairOffset + 0] ?? 0;
		cityLinks[slot * 2] = cityLinkAzimuthRadians[slot];
		cityLinks[slot * 2 + 1] = roadAlpha;
		nextSlot[edge.originCityIndex] += 1;
	}

	return {
		datasetKey: preparedDataset.datasetKey,
		year,
		roadAlpha,
		cityLinks,
		cityLinkOffsets,
		cityLinkCounts,
		cityLinkAzimuthRadians,
	};
}

/** Builds the annual dynamic-town state for every available year. */
export function computeDynamicTownPrecompute(
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
	timeline: ScientificDatasetTimeline,
): AnnualDynamicTownPrecompute {
	const annualDynamicTown: Map<number, DynamicTownPrecompute> = new Map();
	for (const year of timeline.years) {
		const yearlyData = timeline.yearlyData.get(year);
		if (!yearlyData) continue;
		annualDynamicTown.set(
			year,
			buildDynamicTownPrecomputeForYear(preparedDataset, staticTown, year, yearlyData.roadAlpha),
		);
	}
	return annualDynamicTown;
}
