import type { MergedScientificDataset, PreparedDataset, ScientificDatasetTimeline, PreparedDatasetWithTimeline } from '../data';
import { sphericalToCartesian } from '$lib/compute/shared/geo';
import { computePairDistanceAndAzimuthFromMatrices } from './static-town-pair-metrics';
import { collectAnnualTransportEdgeSamples, type AnnualTransportEdgeSample } from './annual-transport-edge-scan';
import { buildAnnualEdgeConeSamples } from './origin-link-buffers';
import type { AnnualCurveCacheEntry, AnnualEdgeCurveSamples, AnnualEdgeSamples, StaticTownPrecompute } from './types';

type CurveEdge = {
	readonly originCityIndex: number;
	readonly destinationCityIndex: number;
};

function createVector(x: number, y: number, z: number): [number, number, number] {
	return [x, y, z];
}

function normalize(vector: [number, number, number]): [number, number, number] {
	const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
	return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function midpointOnSphere(
	left: [number, number, number],
	right: [number, number, number],
	fallback: [number, number, number],
): [number, number, number] {
	const sum = createVector(left[0] + right[0], left[1] + right[1], left[2] + right[2]);
	const length = Math.hypot(sum[0], sum[1], sum[2]);
	if (length === 0) return fallback;
	const unit = normalize(sum);
	return [unit[0] * 6_371_000, unit[1] * 6_371_000, unit[2] * 6_371_000];
}

function edgeIsActive(edge: { readonly eYearBegin?: number; readonly eYearEnd?: number }, year: number): boolean {
	if (edge.eYearBegin !== undefined && year < edge.eYearBegin) return false;
	if (edge.eYearEnd !== undefined && year > edge.eYearEnd) return false;
	return true;
}

function buildAnnualCurveEdges(preparedDataset: PreparedDatasetWithTimeline, year: number): CurveEdge[] {
	if (preparedDataset.scientificDataset) {
		const terrestrialModeCodes = new Set(
			preparedDataset.scientificDataset.transportModes.filter((mode) => mode.terrestrial).map((mode) => mode.code),
		);
		return preparedDataset.scientificDataset.transportNetwork
			.filter((edge) => edgeIsActive(edge, year))
			.filter((edge) => !terrestrialModeCodes.has(edge.transportModeCode))
			.map((edge) => ({
				originCityIndex: preparedDataset.cityIndexByCode.get(String(edge.cityCodeOri)) ?? -1,
				destinationCityIndex: preparedDataset.cityIndexByCode.get(String(edge.cityCodeDes)) ?? -1,
			}))
			.filter((edge) => edge.originCityIndex >= 0 && edge.destinationCityIndex >= 0);
	}
	return preparedDataset.edges.map((edge) => ({
		originCityIndex: edge.originCityIndex,
		destinationCityIndex: edge.destinationCityIndex,
	}));
}

function buildAnnualCurveControlPoints(preparedDataset: PreparedDatasetWithTimeline, activeEdges: readonly CurveEdge[]): Float32Array {
	const curveControls = new Float32Array(activeEdges.length * 16);
	const cityRadius = 6_371_000;
	for (let edgeIndex = 0; edgeIndex < activeEdges.length; edgeIndex += 1) {
		const edge = activeEdges[edgeIndex];
		const controlOffset = edgeIndex * 16;
		const origin = preparedDataset.cities[edge.originCityIndex];
		const destination = preparedDataset.cities[edge.destinationCityIndex];
		if (!origin || !destination) {
			continue;
		}
		const originPosition = sphericalToCartesian(origin.longitudeRadians, origin.latitudeRadians, cityRadius);
		const destinationPosition = sphericalToCartesian(destination.longitudeRadians, destination.latitudeRadians, cityRadius);
		const midpoint = edge.originCityIndex === edge.destinationCityIndex
			? originPosition
			: midpointOnSphere(originPosition, destinationPosition, originPosition);
		const pointP = edge.originCityIndex === edge.destinationCityIndex
			? originPosition
			: midpointOnSphere(originPosition, midpoint, originPosition);
		const pointQ = edge.originCityIndex === edge.destinationCityIndex
			? destinationPosition
			: midpointOnSphere(midpoint, destinationPosition, destinationPosition);
		curveControls.set([...originPosition, 1, ...pointP, 1, ...pointQ, 1, ...destinationPosition, 1], controlOffset);
	}
	return curveControls;
}

/** Builds the annual curve-control cache entry for a prepared dataset and year. */
export function buildAnnualCurveCacheEntryForPreparedDataset(
	preparedDataset: PreparedDatasetWithTimeline,
	year: number,
	staticTown?: StaticTownPrecompute,
): AnnualCurveCacheEntry {
	const activeEdges = buildAnnualCurveEdges(preparedDataset, year);
	const curveControlPointsEcef = buildAnnualCurveControlPoints(preparedDataset, activeEdges);

	// Build speedRatio for curve modulation (same logic as buildCurveSamples)
	let speedRatio: Float32Array | undefined;
	if (preparedDataset.scientificDataset && preparedDataset.scientificTimeline && staticTown) {
		const yearlyData = preparedDataset.scientificTimeline.yearlyData.get(year);
		if (yearlyData) {
			const allEdges = collectAnnualTransportEdgeSamples(
				preparedDataset.scientificDataset,
				preparedDataset,
				preparedDataset.scientificTimeline,
				year,
			);
			const curveEdges = allEdges.filter((edge) => !edge.isTerrestrial);
			speedRatio = new Float32Array(curveEdges.length);

			for (let edgeIndex = 0; edgeIndex < curveEdges.length; edgeIndex += 1) {
				const edge = curveEdges[edgeIndex];
				const cityCount = staticTown.cityCount;
				const pairIndex = edge.originCityIndex * cityCount + edge.destinationCityIndex;
				const theta = staticTown.pairwiseTable
					? staticTown.pairwiseTable.distanceRadians[pairIndex] ?? 0
					: computePairDistanceAndAzimuthFromMatrices(
							staticTown.cityNed2EcefMatrices,
							edge.originCityIndex,
							edge.destinationCityIndex,
					  ).distanceRadians;

				const modelledSpeed = edge.modelledSpeedKph;
				speedRatio[edgeIndex] = modelledSpeed > 0 ? (yearlyData.maxSpeed * theta) / (2 * modelledSpeed) : 0;
			}
		}
	}

	return {
		curveControlPointsEcef,
		speedRatio,
	};
}

/**
 * Builds only the annual curve samples (no cone trig) for a prepared dataset and
 * year. Used by the edge-sample cache once the cone alphas are supplied by the
 * batched edge-alpha phase, avoiding the per-year cone trig that the phase
 * replaces.
 */
export function buildAnnualCurveSamplesForPreparedDataset(
	preparedDataset: PreparedDatasetWithTimeline,
	staticTown: StaticTownPrecompute,
	year: number,
): AnnualEdgeCurveSamples {
	if (!preparedDataset.scientificDataset) {
		return {
			curveEdgePairs: new Uint32Array(0),
			curveTransportModeCodes: new Uint32Array(0),
			curveControlPointsEcef: new Float32Array(0),
			thetaRadians: new Float32Array(0),
			modelledSpeedKph: new Float32Array(0),
			speedRatio: new Float32Array(0),
		};
	}
	const activeEdges = collectAnnualTransportEdgeSamples(
		preparedDataset.scientificDataset,
		preparedDataset,
		preparedDataset.scientificTimeline,
		year,
	);
	return buildCurveSamples(activeEdges, preparedDataset, staticTown, year, preparedDataset.scientificTimeline);
}

function buildCurveSamples(
	activeEdges: readonly AnnualTransportEdgeSample[],
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
	year: number,
	timeline: ScientificDatasetTimeline,
): AnnualEdgeSamples['curves'] {
	const yearlyData = timeline.yearlyData.get(year);
	if (!yearlyData) {
		return {
			curveEdgePairs: new Uint32Array(0),
			curveTransportModeCodes: new Uint32Array(0),
			curveControlPointsEcef: new Float32Array(0),
			thetaRadians: new Float32Array(0),
			modelledSpeedKph: new Float32Array(0),
			speedRatio: new Float32Array(0),
		};
	}
	const curveEdges = activeEdges.filter((edge) => !edge.isTerrestrial);
	const curveEdgePairs = new Uint32Array(curveEdges.length * 2);
	const curveTransportModeCodes = new Uint32Array(curveEdges.length);
	const curveControlPointsEcef = new Float32Array(curveEdges.length * 16);
	const thetaRadians = new Float32Array(curveEdges.length);
	const modelledSpeedKph = new Float32Array(curveEdges.length);
	const speedRatio = new Float32Array(curveEdges.length);

	for (let edgeIndex = 0; edgeIndex < curveEdges.length; edgeIndex += 1) {
		const edge = curveEdges[edgeIndex];
		const cityCount = staticTown.cityCount;
		const pairIndex = edge.originCityIndex * cityCount + edge.destinationCityIndex;
		const theta = staticTown.pairwiseTable
			? staticTown.pairwiseTable.distanceRadians[pairIndex] ?? 0
			: computePairDistanceAndAzimuthFromMatrices(
					staticTown.cityNed2EcefMatrices,
					edge.originCityIndex,
					edge.destinationCityIndex,
			  ).distanceRadians;
		const origin = preparedDataset.cities[edge.originCityIndex];
		const destination = preparedDataset.cities[edge.destinationCityIndex];
		if (!origin || !destination) continue;
		const originPosition = sphericalToCartesian(origin.longitudeRadians, origin.latitudeRadians, 6_371_000);
		const destinationPosition = sphericalToCartesian(destination.longitudeRadians, destination.latitudeRadians, 6_371_000);
		const midpoint = edge.originCityIndex === edge.destinationCityIndex
			? originPosition
			: midpointOnSphere(originPosition, destinationPosition, originPosition);
		const pointP = edge.originCityIndex === edge.destinationCityIndex
			? originPosition
			: midpointOnSphere(originPosition, midpoint, originPosition);
		const pointQ = edge.originCityIndex === edge.destinationCityIndex
			? destinationPosition
			: midpointOnSphere(midpoint, destinationPosition, destinationPosition);
		curveEdgePairs[edgeIndex * 2] = edge.originCityIndex;
		curveEdgePairs[edgeIndex * 2 + 1] = edge.destinationCityIndex;
		curveTransportModeCodes[edgeIndex] = edge.transportModeCode;
		const base = edgeIndex * 16;
		curveControlPointsEcef[base] = originPosition[0];
		curveControlPointsEcef[base + 1] = originPosition[1];
		curveControlPointsEcef[base + 2] = originPosition[2];
		curveControlPointsEcef[base + 3] = 1;
		curveControlPointsEcef[base + 4] = pointP[0];
		curveControlPointsEcef[base + 5] = pointP[1];
		curveControlPointsEcef[base + 6] = pointP[2];
		curveControlPointsEcef[base + 7] = 1;
		curveControlPointsEcef[base + 8] = pointQ[0];
		curveControlPointsEcef[base + 9] = pointQ[1];
		curveControlPointsEcef[base + 10] = pointQ[2];
		curveControlPointsEcef[base + 11] = 1;
		curveControlPointsEcef[base + 12] = destinationPosition[0];
		curveControlPointsEcef[base + 13] = destinationPosition[1];
		curveControlPointsEcef[base + 14] = destinationPosition[2];
		curveControlPointsEcef[base + 15] = 1;
		thetaRadians[edgeIndex] = theta;
		modelledSpeedKph[edgeIndex] = edge.modelledSpeedKph;
		const modelledSpeed = edge.modelledSpeedKph;
		const speed = modelledSpeed > 0 ? (yearlyData.maxSpeed * theta) / (2 * modelledSpeed) : 0;
		speedRatio[edgeIndex] = speed;
	}

	return {
		curveEdgePairs,
		curveTransportModeCodes,
		curveControlPointsEcef,
		thetaRadians,
		modelledSpeedKph,
		speedRatio,
	};
}

export interface BuildAnnualEdgeSamplesInput {
	readonly preparedDataset: PreparedDataset;
	readonly mergedDataset: MergedScientificDataset;
	readonly staticTown: StaticTownPrecompute;
	readonly timeline: ScientificDatasetTimeline;
	readonly year: number;
}

export function buildAnnualEdgeSamples(input: BuildAnnualEdgeSamplesInput): AnnualEdgeSamples | null {
	const activeEdges = collectAnnualTransportEdgeSamples(
		input.mergedDataset,
		input.preparedDataset,
		input.timeline,
		input.year,
	);
	if (activeEdges.length === 0) return null;

	return {
		curves: buildCurveSamples(activeEdges, input.preparedDataset, input.staticTown, input.year, input.timeline),
		cones: buildAnnualEdgeConeSamples(
			activeEdges.filter((edge) => edge.isTerrestrial),
			input.staticTown,
			input.preparedDataset.cities.length,
		),
	};
}

/** Builds annual edge samples from a prepared dataset that carries the merged scientific network. */
export function buildAnnualEdgeSamplesForPreparedDataset(
	preparedDataset: PreparedDatasetWithTimeline,
	staticTown: StaticTownPrecompute,
	year: number,
): AnnualEdgeSamples | null {
	if (!preparedDataset.scientificDataset) {
		return null;
	}
	return buildAnnualEdgeSamples({
		preparedDataset,
		mergedDataset: preparedDataset.scientificDataset,
		staticTown,
		timeline: preparedDataset.scientificTimeline,
		year,
	});
}
