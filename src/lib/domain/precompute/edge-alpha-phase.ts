import type { ScientificDatasetTimeline } from '../data';
import type { AnnualEdgeConeSamples } from './types';
import {
	AZIMUTH_CELL_COUNT,
	unpackYearBegin,
	unpackYearEnd,
	type EdgeAlphaAtlas,
	type EdgeAlphaPhaseOutput,
	type ModeDenseIndexTable,
} from './edge-alpha-atlas';

const RADIANS_PER_CELL = (0.01 * Math.PI) / 180;

export interface ModeAlphaTable {
	/** f32 per (yearIndex * denseModeCount + denseModeIndex). */
	readonly table: Float32Array;
	/** Number of timeline years. */
	readonly yearCount: number;
	/** Number of dense transport modes. */
	readonly denseModeCount: number;
}

/** Builds the per-year, per-dense-mode alpha lookup used by the edge alpha phase. */
export function buildModeAlphaTable(
	timeline: ScientificDatasetTimeline,
	modes: ModeDenseIndexTable,
): ModeAlphaTable {
	const yearCount = timeline.years.length;
	const denseModeCount = modes.modeCount;
	const table = new Float32Array(yearCount * denseModeCount);
	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		const yearData = timeline.yearlyData.get(timeline.years[yearIndex]);
		if (!yearData) continue;
		for (let denseIndex = 0; denseIndex < denseModeCount; denseIndex += 1) {
			const code = modes.codeByDenseIndex[denseIndex] ?? 0;
			const alpha = yearData.modeAlphas.get(code);
			table[yearIndex * denseModeCount + denseIndex] = alpha ?? Math.PI / 2;
		}
	}
	return { table, yearCount, denseModeCount };
}

function azimuthBitsToRadians(azimuthBits: number): number {
	const degrees = (azimuthBits / AZIMUTH_CELL_COUNT) * 360;
	return (degrees * Math.PI) / 180;
}

/**
 * Computes the per-year edge alpha phase for all timeline years in one batched
 * pass. The output mirrors {@link AnnualEdgeConeSamples} flattened across years:
 * canonical edge order (origin, dest, mode) groups each year's edges by origin,
 * which is already sorted by azimuth for `select_cone_alpha`.
 */
export function computeEdgeAlphaPhase(
	atlas: EdgeAlphaAtlas,
	modeAlphaTable: ModeAlphaTable,
	timeline: ScientificDatasetTimeline,
	batchSize = 64,
): EdgeAlphaPhaseOutput {
	const { records, modeDenseIndexes, edgePairIndexes, totalEdges } = atlas;
	const cityCount = atlas.cityRanges.length / 2;
	const yearCount = timeline.years.length;

	const terrestrialModeBits = atlas.modes.terrestrialModeBits;
	const isTerrestrialEdge = (edgeIndex: number): boolean => {
		const denseModeIndex = modeDenseIndexes[edgeIndex] ?? 0;
		return ((terrestrialModeBits >>> denseModeIndex) & 1) === 1;
	};

	const yearOffsets = new Uint32Array(yearCount + 1);
	const perYearCounts = new Uint32Array(yearCount);
	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		const year = timeline.years[yearIndex] ?? 0;
		let count = 0;
		for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
			const yearsPacked = records[edgeIndex * 3 + 2] ?? 0;
			if (unpackYearBegin(yearsPacked) <= year && year <= unpackYearEnd(yearsPacked) && isTerrestrialEdge(edgeIndex)) {
				count += 1;
			}
		}
		perYearCounts[yearIndex] = count;
		yearOffsets[yearIndex + 1] = yearOffsets[yearIndex] + count;
	}

	const totalAnnualEdges = yearOffsets[yearCount];
	const edgeAzimuthRadians = new Float32Array(totalAnnualEdges);
	const edgeAlphaRadians = new Float32Array(totalAnnualEdges);
	const edgeDestinationCityIndexes = new Uint32Array(totalAnnualEdges);
	const edgeTransportModeCodes = new Uint32Array(totalAnnualEdges);
	const cityRanges = new Uint32Array(yearCount * cityCount * 2);
	const roadAlphaTable = new Float32Array(yearCount);

	for (let yearIndex = 0; yearIndex < yearCount; yearIndex += 1) {
		const year = timeline.years[yearIndex] ?? 0;
		const base = yearOffsets[yearIndex];
		const perOriginCounts = new Uint32Array(cityCount);
		for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
			const yearsPacked = records[edgeIndex * 3 + 2] ?? 0;
			if (unpackYearBegin(yearsPacked) <= year && year <= unpackYearEnd(yearsPacked) && isTerrestrialEdge(edgeIndex)) {
				const origin = Math.floor((edgePairIndexes[edgeIndex] ?? 0) / cityCount);
				perOriginCounts[origin] += 1;
			}
		}
		let cursor = base;
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			cityRanges[yearIndex * cityCount * 2 + cityIndex * 2] = cursor;
			cityRanges[yearIndex * cityCount * 2 + cityIndex * 2 + 1] = perOriginCounts[cityIndex];
			cursor += perOriginCounts[cityIndex];
		}
		const nextSlot = new Uint32Array(cityCount);
		for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
			nextSlot[cityIndex] = cityRanges[yearIndex * cityCount * 2 + cityIndex * 2] ?? 0;
		}
		for (let edgeIndex = 0; edgeIndex < totalEdges; edgeIndex += 1) {
			const yearsPacked = records[edgeIndex * 3 + 2] ?? 0;
			if (unpackYearBegin(yearsPacked) <= year && year <= unpackYearEnd(yearsPacked) && isTerrestrialEdge(edgeIndex)) {
				const origin = Math.floor((edgePairIndexes[edgeIndex] ?? 0) / cityCount);
				const slot = nextSlot[origin] ?? 0;
				const azimuthBits = records[edgeIndex * 3 + 1] ?? 0;
				const denseModeIndex = modeDenseIndexes[edgeIndex] ?? 0;
				edgeAzimuthRadians[slot] = azimuthBitsToRadians(azimuthBits);
				edgeAlphaRadians[slot] = modeAlphaTable.table[yearIndex * modeAlphaTable.denseModeCount + denseModeIndex] ?? Math.PI / 2;
				edgeDestinationCityIndexes[slot] = records[edgeIndex * 3] ?? 0;
				edgeTransportModeCodes[slot] = atlas.modes.codeByDenseIndex[denseModeIndex] ?? 0;
				nextSlot[origin] = slot + 1;
			}
		}
		const yearData = timeline.yearlyData.get(year);
		roadAlphaTable[yearIndex] = yearData?.roadAlpha ?? Math.PI / 2;
	}

	return {
		yearOffsets,
		cityRanges,
		edgeAzimuthRadians,
		edgeAlphaRadians,
		edgeDestinationCityIndexes,
		edgeTransportModeCodes,
		roadAlphaTable,
	};
}

/** Flattens one year of the phase into an `AnnualEdgeConeSamples` (cones) consumed by fused cones. */
export function buildAnnualConeSamplesFromPhase(
	atlas: EdgeAlphaAtlas,
	phase: EdgeAlphaPhaseOutput,
	yearIndex: number,
	cityCount: number,
): AnnualEdgeConeSamples {
	const yearBase = yearIndex * cityCount * 2;
	const yearOffset = phase.yearOffsets[yearIndex] ?? 0;
	const yearEnd = phase.yearOffsets[yearIndex + 1] ?? 0;
	const linkCount = yearEnd - yearOffset;

	const cityEdgeOffsets = new Uint32Array(cityCount);
	const cityEdgeCounts = new Uint32Array(cityCount);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		cityEdgeOffsets[cityIndex] = (phase.cityRanges[yearBase + cityIndex * 2] ?? 0) - yearOffset;
		cityEdgeCounts[cityIndex] = phase.cityRanges[yearBase + cityIndex * 2 + 1] ?? 0;
	}

	const edgeAzimuthRadians = new Float32Array(linkCount);
	const edgeAlphaRadians = new Float32Array(linkCount);
	const edgeDestinationCityIndexes = new Uint32Array(linkCount);
	const edgeTransportModeCodes = new Uint32Array(linkCount);
	for (let linkIndex = 0; linkIndex < linkCount; linkIndex += 1) {
		const annualEdge = yearOffset + linkIndex;
		edgeAzimuthRadians[linkIndex] = phase.edgeAzimuthRadians[annualEdge] ?? 0;
		edgeAlphaRadians[linkIndex] = phase.edgeAlphaRadians[annualEdge] ?? 0;
		edgeDestinationCityIndexes[linkIndex] = phase.edgeDestinationCityIndexes[annualEdge] ?? 0;
		edgeTransportModeCodes[linkIndex] = phase.edgeTransportModeCodes[annualEdge] ?? 0;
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

/** Number of links (edges) for one year in the phase. */
export function phaseYearLinkCount(phase: EdgeAlphaPhaseOutput, yearIndex: number): number {
	return (phase.yearOffsets[yearIndex + 1] ?? 0) - (phase.yearOffsets[yearIndex] ?? 0);
}