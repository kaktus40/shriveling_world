import type { ComputeReplayBoundary } from '../core/types';

/** Keeps the WebGPU boundary decision explicit. */
export function describeWebGpuBoundary(boundary: ComputeReplayBoundary): string {
	return `${boundary.reason}:${boundary.stage}`;
}

