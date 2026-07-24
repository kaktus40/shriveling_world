import type { ComputeReplayBoundary, ComputeReplayReason } from './types';

/** Inputs that can invalidate part of the replay chain. */
export interface ComputeInvalidationInput {
	readonly datasetChanged?: boolean;
	readonly yearChanged?: boolean;
	readonly projectionChanged?: boolean;
	readonly profileChanged?: boolean;
	readonly countryExtrusionChanged?: boolean;
	readonly countryDensityChanged?: boolean;
	readonly curveVisibilityChanged?: boolean;
	readonly angularPrecisionChanged?: boolean;
	readonly restrictionModeChanged?: boolean;
	readonly coneVisibilityChanged?: boolean;
	readonly stabilityLimitChanged?: boolean;
	readonly neighborLimitChanged?: boolean;
}

function buildBoundary(reason: ComputeReplayReason, stage: ComputeReplayBoundary['stage']): ComputeReplayBoundary {
	return { reason, stage };
}

/** Resolves the minimal replay boundary for the given interaction. */
export function resolveReplayBoundary(input: ComputeInvalidationInput): ComputeReplayBoundary {
	if (input.datasetChanged) {
		return buildBoundary('dataset', 'ingestion');
	}
	if (input.profileChanged) {
		return buildBoundary('profile', 'ingestion');
	}
	if (input.yearChanged) {
		return buildBoundary('year', 'raw-cones-precompute');
	}
	if (input.angularPrecisionChanged) {
		return buildBoundary('display', 'raw-cones-precompute');
	}
	if (input.projectionChanged || input.countryExtrusionChanged) {
		return buildBoundary(input.countryExtrusionChanged ? 'country-extrusion' : 'projection', 'final-countries');
	}
	if (input.countryDensityChanged) {
		return buildBoundary('display', 'final-countries');
	}
	if (input.curveVisibilityChanged) {
		return buildBoundary('display', 'final-curves-precompute');
	}
	if (input.stabilityLimitChanged) {
		return buildBoundary('display', 'cone-intersections-precompute');
	}
	if (input.neighborLimitChanged) {
		return buildBoundary('neighbor-limit', 'static-town-precompute');
	}
	if (input.restrictionModeChanged || input.coneVisibilityChanged) {
		return buildBoundary('display', 'final-cones-precompute');
	}
	return buildBoundary('display', 'final-cones-precompute');
}
