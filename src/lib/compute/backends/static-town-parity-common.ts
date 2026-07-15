import { ingestDataset, prepareDataset } from '$lib/domain/data';

export interface StaticTownParityResult {
	readonly success: boolean;
	readonly skipped?: boolean;
	readonly error?: string;
	readonly phases?: Record<string, unknown>;
	readonly maxMatrixDelta?: number;
	readonly maxPairInvariantDelta?: number;
	readonly maxCurveControlDelta?: number;
	readonly mismatchedSectorIndexes?: number;
}

export function createStaticTownParityFixture() {
	return prepareDataset(
		ingestDataset({
			datasetKey: 'static-town-parity',
			cities: [
				{ code: 'A', name: 'A', latitudeDegrees: 0, longitudeDegrees: 0 },
				{ code: 'B', name: 'B', latitudeDegrees: 0, longitudeDegrees: 90 },
			],
			edges: [],
		}),
	);
}

export function maxDelta(left: ArrayLike<number>, right: ArrayLike<number>): number {
	let result = 0;
	const length = Math.min(left.length, right.length);
	for (let index = 0; index < length; index += 1) {
		result = Math.max(result, Math.abs((left[index] ?? 0) - (right[index] ?? 0)));
	}
	return result;
}

export function countMismatches(left: ArrayLike<number>, right: ArrayLike<number>): number {
	let result = 0;
	const length = Math.min(left.length, right.length);
	for (let index = 0; index < length; index += 1) {
		if (left[index] !== right[index]) result += 1;
	}
	return result + Math.abs(left.length - right.length);
}
