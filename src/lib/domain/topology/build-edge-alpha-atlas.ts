import type { MergedScientificDataset, PreparedDataset, ScientificDatasetTimeline } from '../dataset';
import type { PairwiseTablePayload } from '$lib/compute/backends/pairwise-table-runtime';
import { azimuthToBits, packYears, type EdgeAlphaAtlas, type ModeDenseIndexTable } from './edge-alpha/atlas';

interface AtlasEdgeEntry {
	readonly origin: number;
	readonly dest: number;
	readonly azimuthBits: number;
	readonly yearsPacked: number;
	readonly modeDenseIndex: number;
}

/** Builds the dataset-invariant edge alpha atlas from the scientific dataset.
 *  When `pairwiseTable` is provided, azimuthBits are read from the table (single source of truth).
 *  Otherwise, azimuthBits are computed inline from lon/lat. */
export function buildEdgeAlphaAtlas(
	merged: MergedScientificDataset,
	preparedDataset: PreparedDataset,
	timeline: ScientificDatasetTimeline,
	pairwiseTable?: PairwiseTablePayload,
): EdgeAlphaAtlas {
	const modes = buildModeDenseIndexTable(merged);
	const cityCount = preparedDataset.cities.length;

	const entries: AtlasEdgeEntry[] = [];
	for (const edge of merged.transportNetwork) {
		const originCityIndex = preparedDataset.cityIndexByCode.get(String(edge.cityCodeOri));
		const destinationCityIndex = preparedDataset.cityIndexByCode.get(String(edge.cityCodeDes));
		if (originCityIndex === undefined || destinationCityIndex === undefined) continue;
		const modeDenseIndex = modes.denseIndexByCode.get(edge.transportModeCode);
		if (modeDenseIndex === undefined) continue;

		const origin = preparedDataset.cities[originCityIndex];
		const destination = preparedDataset.cities[destinationCityIndex];
		if (!origin || !destination) continue;

		const azimuthBits = pairwiseTable
			? (pairwiseTable.azimuthBits[originCityIndex * cityCount + destinationCityIndex] ?? 0)
			: azimuthToBits(forwardAzimuthDegrees(
				origin.longitudeRadians,
				origin.latitudeRadians,
				destination.longitudeRadians,
				destination.latitudeRadians,
			));

		const yearBegin = Math.max(edge.eYearBegin ?? timeline.span.begin, timeline.span.begin);
		const yearEnd = Math.min(edge.eYearEnd ?? timeline.span.end, timeline.span.end);

		entries.push({
			origin: originCityIndex,
			dest: destinationCityIndex,
			azimuthBits,
			yearsPacked: packYears(yearBegin, yearEnd),
			modeDenseIndex,
		});
	}

	entries.sort((left, right) => {
		if (left.origin !== right.origin) return left.origin - right.origin;
		if (left.dest !== right.dest) return left.dest - right.dest;
		return left.modeDenseIndex - right.modeDenseIndex;
	});

	const totalEdges = entries.length;
	const records = new Uint32Array(totalEdges * 3);
	const modeDenseIndexes = new Uint8Array(totalEdges);
	const edgePairIndexes = new Uint32Array(totalEdges);
	for (let index = 0; index < totalEdges; index += 1) {
		const entry = entries[index];
		records[index * 3] = entry.dest;
		records[index * 3 + 1] = entry.azimuthBits;
		records[index * 3 + 2] = entry.yearsPacked;
		modeDenseIndexes[index] = entry.modeDenseIndex;
		edgePairIndexes[index] = entry.origin * cityCount + entry.dest;
	}

	const cityRanges = new Uint32Array(cityCount * 2);
	let cursor = 0;
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		cityRanges[cityIndex * 2] = cursor;
		while (cursor < totalEdges && entries[cursor].origin === cityIndex) cursor += 1;
		cityRanges[cityIndex * 2 + 1] = cursor - cityRanges[cityIndex * 2];
	}

	return {
		records,
		modeDenseIndexes,
		cityRanges,
		modes,
		totalEdges,
		edgePairIndexes,
	};
}

/** Builds the dense mode index table from the scientific transport modes. */
export function buildModeDenseIndexTable(merged: MergedScientificDataset): ModeDenseIndexTable {
	const modes = [...merged.transportModes].sort((left, right) => left.code - right.code);
	const denseIndexByCode = new Map<number, number>();
	const codeByDenseIndex: number[] = [];
	let terrestrialModeBits = 0;
	for (let denseIndex = 0; denseIndex < modes.length; denseIndex += 1) {
		const mode = modes[denseIndex];
		denseIndexByCode.set(mode.code, denseIndex);
		codeByDenseIndex.push(mode.code);
		if (mode.terrestrial) terrestrialModeBits |= 1 << denseIndex;
	}
	return {
		denseIndexByCode,
		codeByDenseIndex,
		modeCount: modes.length,
		terrestrialModeBits,
	};
}

/** Forward azimuth in degrees from raw lon/lat in radians, simulated in f32 to match the GPU kernel. */
function forwardAzimuthDegrees(
	originLonRadians: number,
	originLatRadians: number,
	destinationLonRadians: number,
	destinationLatRadians: number,
): number {
	const TWO_PI = fround(6.283185307179586);
	const originLon = fround(originLonRadians);
	const originLat = fround(originLatRadians);
	const destinationLon = fround(destinationLonRadians);
	const destinationLat = fround(destinationLatRadians);
	const deltaLongitude = fround(destinationLon - originLon);
	const y = fround(fround(Math.sin(deltaLongitude)) * fround(Math.cos(destinationLat)));
	const x = fround(
		fround(fround(Math.cos(originLat)) * fround(Math.sin(destinationLat))) -
			fround(fround(fround(Math.sin(originLat)) * fround(Math.cos(destinationLat))) * fround(Math.cos(deltaLongitude))),
	);
	const angle = Math.atan2(y, x);
	const positiveAngle = angle >= 0 ? angle : angle + TWO_PI;
	return (positiveAngle * 180) / Math.PI;
}

function fround(value: number): number {
	return Math.fround(value);
}