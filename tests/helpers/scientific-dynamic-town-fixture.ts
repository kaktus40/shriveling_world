import type { PreparedDataset, ScientificDatasetTimeline, MergedScientificDataset } from '$lib/domain/data';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/precompute';
import { collectAnnualTransportEdgeSamples } from '$lib/domain/precompute';
import { computePairDistanceAndAzimuthFromMatrices } from '$lib/domain/precompute/static-town-pair-metrics';

interface ScientificLinkCandidate {
	readonly destinationIndex: number;
	readonly alpha: number;
}

/** Test-only scientific dynamic-town builder kept out of src/lib. */
export function computeScientificDynamicTownPrecomputeForYearCpu(
	merged: MergedScientificDataset,
	timeline: ScientificDatasetTimeline,
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
	year: number,
): DynamicTownPrecompute {
	const yearlyData = timeline.yearlyData.get(year);
	if (!yearlyData) {
		throw new Error(`Scientific timeline has no data for year ${year}.`);
	}
	if (staticTown.cityCount !== preparedDataset.cities.length) {
		throw new RangeError('static-town and prepared dataset city counts must match');
	}

	const roadAlpha = yearlyData.roadAlpha;
	const terrestrialModeCodes = new Set(
		merged.transportModes.filter((mode) => mode.terrestrial).map((mode) => mode.code),
	);
	const cityCount = preparedDataset.cities.length;
	const linksByOrigin = Array.from({ length: cityCount }, () => new Map<number, ScientificLinkCandidate>());

	for (const sample of collectAnnualTransportEdgeSamples(merged, preparedDataset, timeline, year)) {
		if (!terrestrialModeCodes.has(sample.transportModeCode)) continue;
		if (sample.originCityIndex === sample.destinationCityIndex) continue;

		setFastestLink(linksByOrigin[sample.originCityIndex], sample.destinationCityIndex, sample.alphaRadians);
		setFastestLink(linksByOrigin[sample.destinationCityIndex], sample.originCityIndex, sample.alphaRadians);
	}

	const sortedLinksByOrigin = linksByOrigin.map((links, originIndex) =>
		[...links.values()].sort((left, right) => {
			const leftAzimuth = readPairAzimuth(staticTown, originIndex, left.destinationIndex);
			const rightAzimuth = readPairAzimuth(staticTown, originIndex, right.destinationIndex);
			return leftAzimuth - rightAzimuth || left.destinationIndex - right.destinationIndex;
		}),
	);
	const totalLinkCount = sortedLinksByOrigin.reduce((sum, links) => sum + links.length, 0);
	const terrestrialLinks = new Float32Array(totalLinkCount * 2);
	const cityLinkOffsets = new Uint32Array(cityCount);
	const cityLinkCounts = new Uint32Array(cityCount);
	const cityLinkRanges = new Uint32Array(cityCount * 2);

	let cursor = 0;
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const links = sortedLinksByOrigin[cityIndex];
		cityLinkOffsets[cityIndex] = cursor;
		cityLinkCounts[cityIndex] = links.length;
		cityLinkRanges[cityIndex * 2] = cursor;
		cityLinkRanges[cityIndex * 2 + 1] = links.length;
		for (const link of links) {
			const azimuth = readPairAzimuth(staticTown, cityIndex, link.destinationIndex);
			terrestrialLinks[cursor * 2] = azimuth;
			terrestrialLinks[cursor * 2 + 1] = link.alpha;
			cursor += 1;
		}
	}

	return {
		datasetKey: merged.datasetKey,
		year,
		roadAlpha,
		terrestrialLinks,
		cityLinkRanges,
		cityLinkOffsets,
		cityLinkCounts,
	};
}

function setFastestLink(links: Map<number, ScientificLinkCandidate>, destinationIndex: number, alpha: number): void {
	const existing = links.get(destinationIndex);
	if (!existing || alpha < existing.alpha) {
		links.set(destinationIndex, { destinationIndex, alpha });
	}
}

function readPairAzimuth(
	staticTown: StaticTownPrecompute,
	originIndex: number,
	destinationIndex: number,
): number {
	return computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, originIndex, destinationIndex).forwardAzimuthRadians;
}
