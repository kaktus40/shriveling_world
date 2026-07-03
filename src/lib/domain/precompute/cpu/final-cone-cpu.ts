import type { FinalConePrecompute, FinalConeRestrictionMode, RawConePrecompute } from '../types';
import type { ConeIntersectionOraclePrecompute } from '../types';

import { EARTH_RADIUS_METERS } from '../../../compute/shared/constants';
import { projectFlatVertices } from '../../../compute/shared/projection';
import type { ProjectionPair } from '../types';

export function computeFinalConePrecomputeCpu(
	coneIntersections: ConeIntersectionOraclePrecompute | undefined,
	rawCones: RawConePrecompute | undefined,
	_earthRadiusMeters: number,
	restrictionMode: FinalConeRestrictionMode = 'country-and-cones',
	projection: ProjectionPair = { begin: 0, end: 0, percent: 0 },
): FinalConePrecompute {
	const cityCount = coneIntersections?.cityCount ?? rawCones?.cityCount ?? 0;
	const azimuthSampleCount = coneIntersections?.azimuthSampleCount ?? rawCones?.azimuthSampleCount ?? 0;
	if (cityCount <= 0 || azimuthSampleCount <= 0) {
		return { cityCount: 0, azimuthSampleCount: 0, finalConeGeometryEcef: new Float32Array(0) };
	}

	const selectedSource = getFinalConeSource(coneIntersections, rawCones, restrictionMode);
	const finalConeGeometryEcef = projectFlatVertices(selectedSource, projection);

	return { cityCount, azimuthSampleCount, finalConeGeometryEcef };
}

function getFinalConeSource(
	coneIntersections: ConeIntersectionOraclePrecompute | undefined,
	rawCones: RawConePrecompute | undefined,
	restrictionMode: FinalConeRestrictionMode,
): Float32Array {
	switch (restrictionMode) {
		case 'raw':
		case 'country-only':
			return rawCones?.rawConeRimEcef ?? coneIntersections?.ciseledConeRimEcef ?? new Float32Array(0);
		case 'cones-only':
		case 'country-and-cones':
		default:
			return coneIntersections?.ciseledConeRimEcef ?? rawCones?.rawConeRimEcef ?? new Float32Array(0);
	}
}
