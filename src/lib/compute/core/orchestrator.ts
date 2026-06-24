import type { ComputeBackendProfile, ComputeReplayBoundary, ComputeReplayReason, ComputeStageName } from './types';

/** Backend contract for the orchestration layer. */
export interface ComputeBackend {
	readonly profile: ComputeBackendProfile;
	warm(): Promise<void>;
	replay(stage: ComputeStageName): Promise<void>;
	dispose(): Promise<void>;
}

/** Minimal orchestrator for persistent backend sessions. */
export interface ComputeOrchestrator {
	readonly backends: ReadonlyMap<ComputeBackendProfile, ComputeBackend>;
	getBackend(profile: ComputeBackendProfile): ComputeBackend | undefined;
	resolveBoundary(reason: ComputeReplayReason): ComputeReplayBoundary;
}

function buildBoundary(reason: ComputeReplayReason, stage: ComputeStageName): ComputeReplayBoundary {
	return { reason, stage };
}

/** Creates a tiny orchestration surface around persistent backends. */
export function createComputeOrchestrator(backends: readonly ComputeBackend[]): ComputeOrchestrator {
	const registry = new Map(backends.map((backend) => [backend.profile, backend] as const));

	return {
		backends: registry,
		getBackend(profile: ComputeBackendProfile): ComputeBackend | undefined {
			return registry.get(profile);
		},
		resolveBoundary(reason: ComputeReplayReason): ComputeReplayBoundary {
			switch (reason) {
				case 'dataset':
					return buildBoundary(reason, 'ingestion');
				case 'year':
					return buildBoundary(reason, 'raw-cones-precompute');
				case 'projection':
					return buildBoundary(reason, 'final-countries');
				case 'country-extrusion':
					return buildBoundary(reason, 'final-countries');
				case 'profile':
					return buildBoundary(reason, 'ingestion');
				case 'background-warmup':
				case 'display':
				default:
					return buildBoundary(reason, 'final-countries');
			}
		},
	};
}
