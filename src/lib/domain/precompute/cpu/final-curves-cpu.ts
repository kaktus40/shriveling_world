import { createAnnualCache, type AnnualCache } from '../../../compute/core';
import { projectFlatVertices } from '../../../compute/shared/projection';
import type { CurveGeometryInput, FinalCurvesAnnualCacheEntry, FinalCurvesPrecompute, ProjectionPair } from '../types';

/** Builds the final curve geometry for the selected year and projection mix. */
export function computeFinalCurvesPrecomputeCpu(
	input: CurveGeometryInput,
	projection: ProjectionPair,
	year: number,
	datasetKey = 'unknown',
): FinalCurvesPrecompute {
	const curveVertexPositions = projectFlatVertices(input.curveVertexPositions, projection);

	return {
		datasetKey,
		year,
		projection,
		curveVertexPositions,
		curveControlPoints: input.curveControlPoints,
	};
}

/** Creates an annual cache entry for the curve final stage. */
export function createFinalCurvesAnnualCacheEntryCpu(
	year: number,
	curveControlPoints: Float32Array,
	curveVertexPositions: Float32Array,
): FinalCurvesAnnualCacheEntry {
	return {
		year,
		curveControlPoints,
		curveVertexPositions,
	};
}

/** Creates the annual cache used by the final curve stage. */
export function createFinalCurvesAnnualCacheCpu(): AnnualCache<FinalCurvesAnnualCacheEntry> {
	return createAnnualCache<FinalCurvesAnnualCacheEntry>();
}
