import type { FinalConePrecompute, FinalConeRestrictionMode, RawConePrecompute } from '../types';
import type { ConeIntersectionOraclePrecompute } from '../types';

import { projectFlatVertices } from '../../../compute/shared/projection';
import {
	buildFinalConeUvs,
	selectFinalConeRimSource,
} from '../../../compute/shared/final-cone-rim';
import type { ProjectionPair } from '../types';

export function computeFinalConePrecomputeCpu(
	coneIntersections: ConeIntersectionOraclePrecompute | undefined,
	rawCones: RawConePrecompute | undefined,
	_earthRadiusMeters: number,
	/** City summit ECEF: cityCount * 3 floats. */
	citySummitsEcef: Float32Array,
	restrictionMode: FinalConeRestrictionMode = 'country-and-cones',
	projection: ProjectionPair = { begin: 0, end: 0, percent: 0 },
): FinalConePrecompute {
	const cityCount = coneIntersections?.cityCount ?? rawCones?.cityCount ?? 0;
	const azimuthSampleCount = coneIntersections?.azimuthSampleCount ?? rawCones?.azimuthSampleCount ?? 0;
	if (cityCount <= 0 || azimuthSampleCount <= 0) {
		return { cityCount: 0, azimuthSampleCount: 0, finalConeGeometryEcef: new Float32Array(0), finalConeUvs: new Float32Array(0) };
	}

	const selectedSource = getFinalConeSource(coneIntersections, rawCones, citySummitsEcef, restrictionMode);
	const finalConeGeometryEcef = projectFlatVertices(selectedSource, projection);
	const uvs = buildFinalConeUvs(cityCount, azimuthSampleCount, citySummitsEcef, finalConeGeometryEcef);

	return { cityCount, azimuthSampleCount, finalConeGeometryEcef, finalConeUvs: uvs };
}

function getFinalConeSource(
	coneIntersections: ConeIntersectionOraclePrecompute | undefined,
	rawCones: RawConePrecompute | undefined,
	citySummitsEcef: Float32Array,
	restrictionMode: FinalConeRestrictionMode,
): Float32Array {
	return selectFinalConeRimSource(
		coneIntersections,
		rawCones?.rawConeRimEcef ?? new Float32Array(0),
		citySummitsEcef,
		restrictionMode,
	);
}
