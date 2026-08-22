import type { PreparedDataset, ScientificDatasetTimeline } from '../../dataset';
import type { AnnualDynamicTownPrecompute, DynamicTownPrecompute, StaticTownPrecompute } from '../types';
import { computePairDistanceAndAzimuthFromMatrices } from '../static-town/pair-metrics';
import { buildCityLinkRanges } from '../origin-link-buffers';

function readPairAzimuth(staticTown: StaticTownPrecompute, originCityIndex: number, destinationCityIndex: number): number {
	return computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, originCityIndex, destinationCityIndex).forwardAzimuthRadians;
}


export interface DynamicTownTopology {
	readonly cityLinkCounts: Uint32Array;
	readonly cityLinkOffsets: Uint32Array;
	readonly cityLinkAzimuthRadians: Float32Array;
}

export function buildDynamicTownTopology(
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
): DynamicTownTopology {
	const { cities, edges } = preparedDataset;
	const cityLinkCounts = new Uint32Array(cities.length);
	const cityLinkOffsets = new Uint32Array(cities.length);
	const cityLinkAzimuthRadians = new Float32Array(edges.length);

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
		cityLinkAzimuthRadians[slot] = readPairAzimuth(staticTown, edge.originCityIndex, edge.destinationCityIndex);
		nextSlot[edge.originCityIndex] += 1;
	}

	return {
		cityLinkCounts,
		cityLinkOffsets,
		cityLinkAzimuthRadians,
	};
}

export function buildDynamicTownPrecomputeForYear(
	topology: DynamicTownTopology,
	preparedDataset: PreparedDataset,
	year: number,
	roadAlpha: number,
): DynamicTownPrecompute {
	const terrestrialLinks = new Float32Array(topology.cityLinkAzimuthRadians.length * 2);
	for (let linkIndex = 0; linkIndex < topology.cityLinkAzimuthRadians.length; linkIndex += 1) {
		terrestrialLinks[linkIndex * 2] = topology.cityLinkAzimuthRadians[linkIndex] ?? 0;
		terrestrialLinks[linkIndex * 2 + 1] = roadAlpha;
	}
	const cityLinkRanges = buildCityLinkRanges(topology.cityLinkOffsets, topology.cityLinkCounts);

	return {
		datasetKey: preparedDataset.datasetKey,
		year,
		roadAlpha,
		terrestrialLinks,
		cityLinkRanges,
		cityLinkOffsets: topology.cityLinkOffsets,
		cityLinkCounts: topology.cityLinkCounts,
	};
}

/** Builds the annual dynamic-town state, optionally filtered to a single year. */
export function computeDynamicTownPrecompute(
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
	timeline: ScientificDatasetTimeline,
	yearFilter?: number,
): AnnualDynamicTownPrecompute {
	const topology = buildDynamicTownTopology(preparedDataset, staticTown);
	const annualDynamicTown: Map<number, DynamicTownPrecompute> = new Map();
	const years = yearFilter !== undefined ? [yearFilter] : timeline.years;
	for (const year of years) {
		const yearlyData = timeline.yearlyData.get(year);
		if (!yearlyData) continue;
		annualDynamicTown.set(
			year,
			buildDynamicTownPrecomputeForYear(topology, preparedDataset, year, yearlyData.roadAlpha),
		);
	}
	return annualDynamicTown;
}
