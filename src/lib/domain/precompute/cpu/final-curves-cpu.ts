import { createAnnualCache, type AnnualCache } from '../../../compute/core';
import { projectFlatVertices } from '../../../compute/shared/projection';
import type {
	MergedScientificDataset,
	PreparedDataset,
	ScientificDatasetTimeline,
} from '../../data';
import type {
	CurveGeometryInput,
	FinalCurvesAnnualCacheEntry,
	FinalCurvesPrecompute,
	ProjectionPair,
	ScientificCurvePrecompute,
	StaticTownPrecompute,
} from '../types';

const EARTH_RADIUS_KM = 6_371;
const AERIAL_DISTANCE_THRESHOLD_KM = 2_000;
const AERIAL_THETA_THRESHOLD = AERIAL_DISTANCE_THRESHOLD_KM / EARTH_RADIUS_KM;
const CURVE_CONTROL_STRIDE = 16;

/** Builds the final curve geometry for the selected year and projection mix. */
export function computeFinalCurvesPrecomputeCpu(
	input: CurveGeometryInput,
	projection: ProjectionPair,
	year: number,
	datasetKey = 'unknown',
): FinalCurvesPrecompute {
	const curveVertexPositions = projectFlatVertices(input.curveVertexPositions, projection);

	return {
		datasetKey,
		year,
		projection,
		curveVertexPositions,
		curveControlPoints: input.curveControlPoints,
	};
}

/** Creates an annual cache entry for the curve final stage. */
export function createFinalCurvesAnnualCacheEntryCpu(
	year: number,
	curveControlPoints: Float32Array,
	curveVertexPositions: Float32Array,
): FinalCurvesAnnualCacheEntry {
	return {
		year,
		curveControlPoints,
		curveVertexPositions,
	};
}

/** Creates the annual cache used by the final curve stage. */
export function createFinalCurvesAnnualCacheCpu(): AnnualCache<FinalCurvesAnnualCacheEntry> {
	return createAnnualCache<FinalCurvesAnnualCacheEntry>();
}

/** Historical modelled speed used by curve speed-ratio generation. */
export function getModelledSpeed(thetaRadians: number, transportModeSpeedKph: number, terrestrial: boolean): number {
	if (terrestrial) return transportModeSpeedKph;
	return thetaRadians < AERIAL_THETA_THRESHOLD
		? (EARTH_RADIUS_KM * thetaRadians * transportModeSpeedKph) / AERIAL_DISTANCE_THRESHOLD_KM
		: transportModeSpeedKph;
}

/** Builds annual scientific curve prerequisites from active transport-network edges. */
export function computeScientificCurvePrecomputeForYearCpu(
	merged: MergedScientificDataset,
	timeline: ScientificDatasetTimeline,
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
	year: number,
): ScientificCurvePrecompute {
	const yearlyData = timeline.yearlyData.get(year);
	if (!yearlyData) {
		throw new Error(`Scientific timeline has no data for year ${year}.`);
	}
	const cityCount = preparedDataset.cities.length;
	const cityIndexByScientificCode = new Map<number, number>();
	for (const city of merged.cities) {
		const cityIndex = preparedDataset.cityIndexByCode.get(String(city.cityCode));
		if (cityIndex !== undefined) cityIndexByScientificCode.set(city.cityCode, cityIndex);
	}
	const modesByCode = new Map(merged.transportModes.map((mode) => [mode.code, mode]));
	const activeEdges = merged.transportNetwork.filter((edge) => {
		if (edge.eYearBegin !== undefined && year < edge.eYearBegin) return false;
		if (edge.eYearEnd !== undefined && year > edge.eYearEnd) return false;
		return yearlyData.modeSpeeds.has(edge.transportModeCode);
	});

	const curveEdgePairs = new Uint32Array(activeEdges.length * 2);
	const curveTransportModeCodes = new Uint32Array(activeEdges.length);
	const curveControlPointsEcef = new Float32Array(activeEdges.length * CURVE_CONTROL_STRIDE);
	const thetaRadians = new Float32Array(activeEdges.length);
	const modelledSpeedKph = new Float32Array(activeEdges.length);
	const speedRatio = new Float32Array(activeEdges.length);

	let outputIndex = 0;
	for (const edge of activeEdges) {
		const originIndex = cityIndexByScientificCode.get(edge.cityCodeOri);
		const destinationIndex = cityIndexByScientificCode.get(edge.cityCodeDes);
		const mode = modesByCode.get(edge.transportModeCode);
		const speed = yearlyData.modeSpeeds.get(edge.transportModeCode);
		if (originIndex === undefined || destinationIndex === undefined || !mode || speed === undefined) continue;

		const pairIndex = originIndex * cityCount + destinationIndex;
		const pairInvariantOffset = pairIndex * 4;
		const theta = staticTown.cityPairInvariants[pairInvariantOffset + 2];
		const modelledSpeed = getModelledSpeed(theta, speed, mode.terrestrial);
		const outputControlOffset = outputIndex * CURVE_CONTROL_STRIDE;
		const inputControlOffset = pairIndex * CURVE_CONTROL_STRIDE;

		curveEdgePairs[outputIndex * 2] = originIndex;
		curveEdgePairs[outputIndex * 2 + 1] = destinationIndex;
		curveTransportModeCodes[outputIndex] = edge.transportModeCode;
		curveControlPointsEcef.set(
			staticTown.cityPairCurveControlsEcef.subarray(inputControlOffset, inputControlOffset + CURVE_CONTROL_STRIDE),
			outputControlOffset,
		);
		thetaRadians[outputIndex] = theta;
		modelledSpeedKph[outputIndex] = modelledSpeed;
		speedRatio[outputIndex] = modelledSpeed > 0
			? (yearlyData.maxSpeed * theta) / (2 * modelledSpeed)
			: Number.POSITIVE_INFINITY;
		outputIndex += 1;
	}

	return {
		datasetKey: merged.datasetKey,
		year,
		curveEdgePairs: curveEdgePairs.slice(0, outputIndex * 2),
		curveTransportModeCodes: curveTransportModeCodes.slice(0, outputIndex),
		curveControlPointsEcef: curveControlPointsEcef.slice(0, outputIndex * CURVE_CONTROL_STRIDE),
		thetaRadians: thetaRadians.slice(0, outputIndex),
		modelledSpeedKph: modelledSpeedKph.slice(0, outputIndex),
		speedRatio: speedRatio.slice(0, outputIndex),
	};
}
