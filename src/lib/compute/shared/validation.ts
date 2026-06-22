import type { ProjectionMixSelection } from '../core/types';

/** Validates the projection mix boundaries. */
export function isValidProjectionMix(selection: ProjectionMixSelection): boolean {
	return selection.percent >= 0 && selection.percent <= 100;
}

