import type { MergedScientificDataset, PreparedDataset, ScientificDatasetTimeline } from '../data';

export interface AnnualTransportEdgeSample {
	readonly originCityIndex: number;
	readonly destinationCityIndex: number;
	readonly transportModeCode: number;
	readonly isTerrestrial: boolean;
	readonly modelledSpeedKph: number;
	readonly alphaRadians: number;
}

function edgeIsActive(edge: MergedScientificDataset['transportNetwork'][number], year: number): boolean {
	if (edge.eYearBegin !== undefined && year < edge.eYearBegin) return false;
	if (edge.eYearEnd !== undefined && year > edge.eYearEnd) return false;
	return true;
}

/** Collects the active transport edges for one year with the shared geometric and speed metrics. */
export function collectAnnualTransportEdgeSamples(
	merged: MergedScientificDataset,
	preparedDataset: PreparedDataset,
	timeline: ScientificDatasetTimeline,
	year: number,
): AnnualTransportEdgeSample[] {
	const yearlyData = timeline.yearlyData.get(year);
	if (!yearlyData) return [];
	const terrestrialModeCodes = new Set(
		merged.transportModes.filter((mode) => mode.terrestrial).map((mode) => mode.code),
	);

	const activeEdges: AnnualTransportEdgeSample[] = [];
	for (const edge of merged.transportNetwork) {
		if (!edgeIsActive(edge, year)) continue;

		const alphaRadians = yearlyData.modeAlphas.get(edge.transportModeCode);
		if (alphaRadians === undefined) continue;

		const originCityIndex = preparedDataset.cityIndexByCode.get(String(edge.cityCodeOri));
		const destinationCityIndex = preparedDataset.cityIndexByCode.get(String(edge.cityCodeDes));
		if (originCityIndex === undefined || destinationCityIndex === undefined) continue;

		const modelledSpeedKph = yearlyData.modeSpeeds.get(edge.transportModeCode) ?? 0;

		activeEdges.push({
			originCityIndex,
			destinationCityIndex,
			transportModeCode: edge.transportModeCode,
			isTerrestrial: terrestrialModeCodes.has(edge.transportModeCode),
			modelledSpeedKph,
			alphaRadians,
		});
	}

	return activeEdges;
}
