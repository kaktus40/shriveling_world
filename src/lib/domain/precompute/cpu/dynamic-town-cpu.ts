import type { MergedScientificDataset, PreparedDataset, ScientificDatasetTimeline } from '../../data';
import type { DynamicTownPrecompute, StaticTownPrecompute } from '../types';

/** Builds the annual dynamic state reused by raw cones and final stages. */
export function computeDynamicTownPrecomputeForYearCpu(
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
	year: number,
): DynamicTownPrecompute {
	const { cities, edges, yearlyRoadAlphaRadians } = preparedDataset;
	const roadAlphaRadians = yearlyRoadAlphaRadians.get(year) ?? new Float32Array(cities.length);
	const roadAlpha = resolveYearRoadAlpha(roadAlphaRadians);
	const cityLinkCounts = new Uint32Array(cities.length);
	const cityLinkOffsets = new Uint32Array(cities.length);
	const citiesDict = new Float32Array(cities.length * 2);
	const cityLinkDestinationIndexes = new Uint32Array(edges.length);
	const cityLinkAzimuthRadians = new Float32Array(edges.length);
	const cityLinkAlphaRadians = new Float32Array(edges.length);
	const cityLinks = new Float32Array(edges.length * 2);
	const cityFastestTerrestrialAlphaRadians = new Float32Array(cities.length);

	for (const edge of edges) {
		cityLinkCounts[edge.originCityIndex] += 1;
}

	let cursor = 0;
	for (let cityIndex = 0; cityIndex < cities.length; cityIndex += 1) {
		cityLinkOffsets[cityIndex] = cursor;
		if (cityLinkCounts[cityIndex] === 0) {
			citiesDict[cityIndex * 2] = -1;
			citiesDict[cityIndex * 2 + 1] = -1;
		} else {
			citiesDict[cityIndex * 2] = cursor;
			citiesDict[cityIndex * 2 + 1] = cursor + cityLinkCounts[cityIndex] - 1;
		}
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
		cityLinks[slot * 2] = cityLinkAzimuthRadians[slot];
		cityLinks[slot * 2 + 1] = cityLinkAlphaRadians[slot];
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
		citiesDict,
		cityLinks,
		cityLinkOffsets,
		cityLinkCounts,
		cityLinkDestinationIndexes,
		cityLinkAzimuthRadians,
		cityLinkAlphaRadians,
		cityFastestTerrestrialAlphaRadians,
	};
}

function resolveYearRoadAlpha(roadAlphaRadians: Float32Array): number {
	for (const alpha of roadAlphaRadians) {
		if (Number.isFinite(alpha) && alpha > 0) {
			return alpha;
		}
	}
	return 0;
}

interface ScientificLinkCandidate {
	readonly destinationIndex: number;
	readonly alpha: number;
}

/** Builds the annual dynamic-town state from the scientific transport timeline. */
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
	const roadAlphaRadians = new Float32Array(cityCount).fill(roadAlpha);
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
	const citiesDict = new Float32Array(cityCount * 2);
	const cityLinks = new Float32Array(totalLinkCount * 2);
	const cityLinkOffsets = new Uint32Array(cityCount);
	const cityLinkCounts = new Uint32Array(cityCount);
	const cityLinkDestinationIndexes = new Uint32Array(totalLinkCount);
	const cityLinkAzimuthRadians = new Float32Array(totalLinkCount);
	const cityLinkAlphaRadians = new Float32Array(totalLinkCount);
	const cityFastestTerrestrialAlphaRadians = new Float32Array(cityCount);

	let cursor = 0;
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const links = sortedLinksByOrigin[cityIndex];
		cityLinkOffsets[cityIndex] = cursor;
		cityLinkCounts[cityIndex] = links.length;
		if (links.length === 0) {
			citiesDict[cityIndex * 2] = -1;
			citiesDict[cityIndex * 2 + 1] = -1;
			cityFastestTerrestrialAlphaRadians[cityIndex] = roadAlpha;
			continue;
		}

		citiesDict[cityIndex * 2] = cursor;
		citiesDict[cityIndex * 2 + 1] = cursor + links.length - 1;
		let fastestAlpha = Number.POSITIVE_INFINITY;
		for (const link of links) {
			const azimuth = readPairAzimuth(staticTown, cityCount, cityIndex, link.destinationIndex);
			cityLinkDestinationIndexes[cursor] = link.destinationIndex;
			cityLinkAzimuthRadians[cursor] = azimuth;
			cityLinkAlphaRadians[cursor] = link.alpha;
			cityLinks[cursor * 2] = azimuth;
			cityLinks[cursor * 2 + 1] = link.alpha;
			fastestAlpha = Math.min(fastestAlpha, link.alpha);
			cursor += 1;
		}
		cityFastestTerrestrialAlphaRadians[cityIndex] = fastestAlpha;
	}

	return {
		datasetKey: merged.datasetKey,
		year,
		roadAlphaRadians,
		roadAlpha,
		citiesDict,
		cityLinks,
		cityLinkOffsets,
		cityLinkCounts,
		cityLinkDestinationIndexes,
		cityLinkAzimuthRadians,
		cityLinkAlphaRadians,
		cityFastestTerrestrialAlphaRadians,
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
