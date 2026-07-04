import { CITY_NED2ECEF_MATRIX_STRIDE, CITY_PAIR_INVARIANT_STRIDE } from '$lib/domain/precompute';

export const STATIC_TOWN_CITY_LON_LAT_STRIDE = 2;
export const STATIC_TOWN_CURVE_CONTROL_STRIDE = 16;
export const STATIC_TOWN_WEBGPU_WORKGROUP_SIZE = 64;

export const STATIC_TOWN_BUFFER_NAMES = [
	'cityLonLatRadians',
	'cityNed2EcefMatrices',
	'cityPairInvariants',
	'cityPairSectorIndexes',
	'cityPairCurveControlsEcef',
] as const;

export function getStaticTownMatrixFloatCount(cityCount: number): number {
	return cityCount * CITY_NED2ECEF_MATRIX_STRIDE;
}

export function getStaticTownPairInvariantFloatCount(cityCount: number): number {
	return cityCount * cityCount * CITY_PAIR_INVARIANT_STRIDE;
}

export function getStaticTownSectorIndexCount(cityCount: number): number {
	return cityCount * cityCount;
}

export function getStaticTownCurveControlFloatCount(cityCount: number): number {
	return cityCount * cityCount * STATIC_TOWN_CURVE_CONTROL_STRIDE;
}
