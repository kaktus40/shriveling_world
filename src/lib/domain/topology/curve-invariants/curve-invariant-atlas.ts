import type { MergedScientificDataset, PreparedDataset } from '$lib/domain/dataset';
import type { PairwiseTablePayload } from '$lib/compute/backends/pairwise-table-runtime';
import { sphericalToCartesian } from '$lib/compute/shared/geo';

const EARTH_RADIUS_METERS = 6_371_000;

function midpointOnSphere(
	left: [number, number, number],
	right: [number, number, number],
	fallback: [number, number, number],
): [number, number, number] {
	const sumX = left[0] + right[0];
	const sumY = left[1] + right[1];
	const sumZ = left[2] + right[2];
	const length = Math.hypot(sumX, sumY, sumZ);
	if (length === 0) {
		return fallback;
	}
	const scale = EARTH_RADIUS_METERS / length;
	return [sumX * scale, sumY * scale, sumZ * scale];
}

/** Dataset-invariant curve geometry for air/sea edges, built once per dataset. */
export interface CurveInvariantAtlas {
	readonly edgeCount: number;
	readonly edgeOriginIndexes: Uint32Array;
	readonly edgeDestIndexes: Uint32Array;
	/** Great-circle distance in radians per edge, read from the pairwise table (invariant). */
	readonly distanceRadians: Float32Array;
	/** Cubic Bezier control points [A, P, Q, B] in ECEF meters, 16 floats per edge. */
	readonly curveControlPointsEcef: Float32Array;
}

/**
 * Builds the curve invariant atlas from the pairwise table and the scientific
 * transport network. Only non-terrestrial edges are retained (curves exclude
 * land transport). Distance and Bezier control points are dataset invariants.
 */
export function buildCurveInvariantAtlas(
	pairwiseTable: PairwiseTablePayload,
	preparedDataset: PreparedDataset,
	merged: MergedScientificDataset,
): CurveInvariantAtlas {
	const cityCount = preparedDataset.cities.length;
	const terrestrialModeCodes = new Set(
		merged.transportModes.filter((mode) => mode.terrestrial).map((mode) => mode.code),
	);

	const originIndexes: number[] = [];
	const destIndexes: number[] = [];
	for (const edge of merged.transportNetwork) {
		if (terrestrialModeCodes.has(edge.transportModeCode)) continue;
		const originCityIndex = preparedDataset.cityIndexByCode.get(String(edge.cityCodeOri)) ?? -1;
		const destinationCityIndex = preparedDataset.cityIndexByCode.get(String(edge.cityCodeDes)) ?? -1;
		if (originCityIndex < 0 || destinationCityIndex < 0) continue;
		originIndexes.push(originCityIndex);
		destIndexes.push(destinationCityIndex);
	}

	const edgeCount = originIndexes.length;
	const edgeOriginIndexes = new Uint32Array(edgeCount);
	const edgeDestIndexes = new Uint32Array(edgeCount);
	const distanceRadians = new Float32Array(edgeCount);
	const curveControlPointsEcef = new Float32Array(edgeCount * 16);

	for (let edgeIndex = 0; edgeIndex < edgeCount; edgeIndex += 1) {
		const originCityIndex = originIndexes[edgeIndex];
		const destinationCityIndex = destIndexes[edgeIndex];
		edgeOriginIndexes[edgeIndex] = originCityIndex;
		edgeDestIndexes[edgeIndex] = destinationCityIndex;

		const pairIndex = originCityIndex * cityCount + destinationCityIndex;
		distanceRadians[edgeIndex] = pairwiseTable.distanceRadians[pairIndex] ?? 0;

		const origin = preparedDataset.cities[originCityIndex];
		const destination = preparedDataset.cities[destinationCityIndex];
		const originPosition = sphericalToCartesian(origin.longitudeRadians, origin.latitudeRadians, EARTH_RADIUS_METERS);
		const destinationPosition = sphericalToCartesian(destination.longitudeRadians, destination.latitudeRadians, EARTH_RADIUS_METERS);
		const midpoint = originCityIndex === destinationCityIndex
			? originPosition
			: midpointOnSphere(originPosition, destinationPosition, originPosition);
		const pointP = originCityIndex === destinationCityIndex
			? originPosition
			: midpointOnSphere(originPosition, midpoint, originPosition);
		const pointQ = originCityIndex === destinationCityIndex
			? destinationPosition
			: midpointOnSphere(midpoint, destinationPosition, destinationPosition);
		curveControlPointsEcef.set([...originPosition, 1, ...pointP, 1, ...pointQ, 1, ...destinationPosition, 1], edgeIndex * 16);
	}

	return {
		edgeCount,
		edgeOriginIndexes,
		edgeDestIndexes,
		distanceRadians,
		curveControlPointsEcef,
	};
}
