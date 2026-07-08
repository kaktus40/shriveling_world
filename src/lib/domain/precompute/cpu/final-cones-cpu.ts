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

	// Compute UVs to match GPU output: (cityCount * (azimuthSampleCount + 1) * 2)
	const cityCount = input.tMin.length / 360; // Assuming azimuthSampleCount = 360
	const azimuthSampleCount = 360;
	const finalConeUvs = new Float32Array(cityCount * (azimuthSampleCount + 1) * 2);
	for (let ci = 0; ci < cityCount; ci++) {
		const offset = ci * (azimuthSampleCount + 1) * 2;
		// Apex UV
		finalConeUvs[offset] = 0.5;
		finalConeUvs[offset + 1] = 0;
		// Rim UVs
		for (let ai = 0; ai < azimuthSampleCount; ai++) {
			finalConeUvs[offset + 2 + ai * 2] = (ai / azimuthSampleCount) * 2 - 1;
			finalConeUvs[offset + 3 + ai * 2] = 1;
		}
	}

	return {
		datasetKey,
		year,
		projection,
		restrictionMode,
		finalConeGeometry,
		tMin: input.tMin,
		finalConeUvs,
	};
}
