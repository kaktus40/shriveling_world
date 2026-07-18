import type { PreparedDataset, ScientificDatasetTimeline, MergedScientificDataset } from '$lib/domain/data';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '$lib/domain/precompute';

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
	const cityCount = preparedDataset.cities.length;
	const yearlyData = timeline.yearlyData.get(year);
	if (!yearlyData) {
		throw new Error(`Scientific timeline has no data for year ${year}.`);
	}
	if (staticTown.cityCount !== cityCount) {
		throw new RangeError('static-town and prepared dataset city counts must match');
	}

	const roadAlpha = yearlyData.roadAlpha;
	const cityIndexByScientificCode = new Map<number, number>();
	for (const city of merged.cities) {
		const cityIndex = preparedDataset.cityIndexByCode.get(String(city.cityCode));
		if (cityIndex !== undefined) {
			cityIndexByScientificCode.set(city.cityCode, cityIndex);
		}
	}
	const terrestrialModeCodes = new Set(
		merged.transportModes.filter((mode) => mode.terrestrial).map((mode) => mode.code),
	);
	const linksByOrigin = Array.from({ length: cityCount }, () => new Map<number, ScientificLinkCandidate>());

	for (const edge of merged.transportNetwork) {
		if (!terrestrialModeCodes.has(edge.transportModeCode)) continue;
		if (edge.eYearBegin !== undefined && year < edge.eYearBegin) continue;
		if (edge.eYearEnd !== undefined && year > edge.eYearEnd) continue;

		const alpha = yearlyData.modeAlphas.get(edge.transportModeCode);
		if (alpha === undefined || !Number.isFinite(alpha)) continue;
		const originIndex = cityIndexByScientificCode.get(edge.cityCodeOri);
		const destinationIndex = cityIndexByScientificCode.get(edge.cityCodeDes);
		if (originIndex === undefined || destinationIndex === undefined || originIndex === destinationIndex) continue;

		setFastestLink(linksByOrigin[originIndex], destinationIndex, alpha);
		setFastestLink(linksByOrigin[destinationIndex], originIndex, alpha);
	}

	const sortedLinksByOrigin = linksByOrigin.map((links, originIndex) =>
		[...links.values()].sort((left, right) => {
			const leftAzimuth = readPairAzimuth(staticTown, cityCount, originIndex, left.destinationIndex);
			const rightAzimuth = readPairAzimuth(staticTown, cityCount, originIndex, right.destinationIndex);
			return leftAzimuth - rightAzimuth || left.destinationIndex - right.destinationIndex;
		}),
	);
	const totalLinkCount = sortedLinksByOrigin.reduce((sum, links) => sum + links.length, 0);
	const cityLinks = new Float32Array(totalLinkCount * 2);
	const cityLinkOffsets = new Uint32Array(cityCount);
	const cityLinkCounts = new Uint32Array(cityCount);
	const cityLinkAzimuthRadians = new Float32Array(totalLinkCount);

	let cursor = 0;
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const links = sortedLinksByOrigin[cityIndex];
		cityLinkOffsets[cityIndex] = cursor;
		cityLinkCounts[cityIndex] = links.length;
		for (const link of links) {
			const azimuth = readPairAzimuth(staticTown, cityCount, cityIndex, link.destinationIndex);
			cityLinkAzimuthRadians[cursor] = azimuth;
			cityLinks[cursor * 2] = azimuth;
			cityLinks[cursor * 2 + 1] = link.alpha;
			cursor += 1;
		}
	}

	return {
		datasetKey: merged.datasetKey,
		year,
		roadAlpha,
		cityLinks,
		cityLinkOffsets,
		cityLinkCounts,
		cityLinkAzimuthRadians,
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
	cityCount: number,
	originIndex: number,
	destinationIndex: number,
): number {
	return staticTown.cityPairInvariants[(originIndex * cityCount + destinationIndex) * 4] ?? 0;
}
