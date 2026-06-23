import type {
	ConeGeometryInput,
	FinalConeRestrictionMode,
	FinalConesPrecompute,
	ProjectionPair,
} from '../types';
import { projectFlatVertices } from '../../../compute/shared/projection';

function getRestrictionWeight(mode: FinalConeRestrictionMode): number {
	switch (mode) {
		case 'raw':
			return 1;
		case 'country-only':
			return 0.85;
		case 'cones-only':
			return 0.75;
		case 'country-and-cones':
		default:
			return 0.65;
	}
}

/** Builds the final cone geometry from the ciseled rim and the selected restrictions. */
export function computeFinalConesPrecomputeCpu(
	input: ConeGeometryInput,
	projection: ProjectionPair,
	year: number,
	restrictionMode: FinalConeRestrictionMode,
	datasetKey = 'unknown',
): FinalConesPrecompute {
	const projectionAdjusted = projectFlatVertices(input.annualCiseledRim, projection);
	const restrictionWeight = getRestrictionWeight(restrictionMode);
	const finalConeGeometry = new Float32Array(projectionAdjusted.length);
	for (let index = 0; index < projectionAdjusted.length; index += 1) {
		finalConeGeometry[index] = (projectionAdjusted[index] ?? 0) * restrictionWeight;
	}

	return {
		datasetKey,
		year,
		projection,
		restrictionMode,
		finalConeGeometry,
		tMin: input.tMin,
	};
}
