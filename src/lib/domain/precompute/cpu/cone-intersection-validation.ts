import { validateRoadAlpha } from './cone-intersection-constants';

export function validateAlphaAwareValues(
	faceCount: number,
	roadAlpha: number,
	bilateralNeighborhoodFaceCount: number,
	alphaEpsilonRadians: number,
): void {
	if (!Number.isSafeInteger(faceCount) || faceCount < 3) {
		throw new RangeError('alpha-aware traversal requires at least three azimuth samples');
	}
	validateRoadAlpha(roadAlpha);
	if (!Number.isSafeInteger(bilateralNeighborhoodFaceCount) || bilateralNeighborhoodFaceCount < 0) {
		throw new RangeError('bilateralNeighborhoodFaceCount must be a non-negative safe integer');
	}
	if (!Number.isFinite(alphaEpsilonRadians) || alphaEpsilonRadians < 0) {
		throw new RangeError('alphaEpsilonRadians must be finite and non-negative');
	}
}
