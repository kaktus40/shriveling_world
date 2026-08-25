export function angularPrecisionDegToAzimuthSampleCount(angularPrecisionDeg: number): number {
    return Math.max(3, Math.round(360 / angularPrecisionDeg));
}
