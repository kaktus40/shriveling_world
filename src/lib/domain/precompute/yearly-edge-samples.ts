import type { PreparedDataset, PreparedDatasetWithTimeline, ScientificDatasetTimeline, MergedScientificDataset } from '../data';
import { sphericalToCartesian } from '$lib/compute/shared/geo';
import { computePairDistanceAndAzimuthFromMatrices } from './static-town-pair-metrics';
import { collectAnnualTransportEdgeSamples, type AnnualTransportEdgeSample } from './annual-transport-edge-scan';
import { buildAnnualEdgeConeSamples } from './origin-link-buffers';
import type { AnnualEdgeSamples, StaticTownPrecompute } from './types';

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
		const pair = computePairDistanceAndAzimuthFromMatrices(
			staticTown.cityNed2EcefMatrices,
			edge.originCityIndex,
			edge.destinationCityIndex,
		);
		const theta = pair.distanceRadians;
		const modelledSpeed = edge.modelledSpeedKph;
		const speed = modelledSpeed > 0 ? (yearlyData.maxSpeed * theta) / (2 * modelledSpeed) : 0;
		curveEdgePairs[edgeIndex * 2] = edge.originCityIndex;
		curveEdgePairs[edgeIndex * 2 + 1] = edge.destinationCityIndex;
		curveTransportModeCodes[edgeIndex] = edge.transportModeCode;
		curveControlPointsEcef.set([...originPosition, 1, ...pointP, 1, ...pointQ, 1, ...destinationPosition, 1], edgeIndex * 16);
		thetaRadians[edgeIndex] = theta;
		modelledSpeedKph[edgeIndex] = modelledSpeed;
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
