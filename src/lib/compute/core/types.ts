/** Runtime profiles supported by the compute layer. */
export type ComputeBackendProfile = 'cpu' | 'webgl2' | 'webgpu';

/** Canonical stage names used by the replay rules. */
export type ComputeStageName =
	| 'ingestion'
	| 'prepare'
	| 'static-town-precompute'
	| 'dynamic-town-precompute'
	| 'raw-cones-precompute'
	| 'cone-intersections-precompute'
	| 'final-cones-precompute'
	| 'final-countries'
	| 'final-curves-precompute';

/** Reasons that can trigger a replay request. */
export type ComputeReplayReason =
	| 'dataset'
	| 'year'
	| 'projection'
	| 'country-extrusion'
	| 'profile'
	| 'display'
	| 'background-warmup'
	| 'neighbor-limit';

/** Shared projection selection contract. */
export interface ProjectionMixSelection {
	readonly begin: number;
	readonly end: number;
	readonly percent: number;
}

/** Snapshot of the current replay inputs. */
export interface ComputeReplayInput {
	readonly datasetKey: string;
	readonly year: number;
	readonly profile: ComputeBackendProfile;
	readonly projection: ProjectionMixSelection;
	readonly dirty: boolean;
	readonly tickCount: number;
}

/** Decision returned by the invalidation logic. */
export interface ComputeReplayBoundary {
	readonly stage: ComputeStageName;
	readonly reason: ComputeReplayReason;
}
