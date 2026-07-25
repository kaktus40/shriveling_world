export function clampPointsPerCurve(pointsPerCurve: number): number {
	return Math.max(5, Math.min(360, Math.round(pointsPerCurve)));
}

export function computeCurveOutputByteLength(curveCount: number, pointsPerCurve: number): number {
	return curveCount * pointsPerCurve * 4 * Float32Array.BYTES_PER_ELEMENT;
}

export function curveTotalSamples(curveCount: number, pointsPerCurve: number): number {
	return curveCount * clampPointsPerCurve(pointsPerCurve);
}
