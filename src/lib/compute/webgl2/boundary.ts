import type { ComputeReplayBoundary } from '../core/types';

/** Keeps the WebGL2 boundary decision explicit. */
export function describeWebGl2Boundary(boundary: ComputeReplayBoundary): string {
	return `${boundary.reason}:${boundary.stage}`;
}

