import type { ProjectionMixSelection } from '../core/types';

/** Creates the uniform bundle used by final projection passes. */
export function createProjectionUniforms(selection: ProjectionMixSelection): ProjectionMixSelection {
	return {
		begin: selection.begin,
		end: selection.end,
		percent: selection.percent,
	};
}

