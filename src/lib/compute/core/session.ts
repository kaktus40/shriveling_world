import { createAnnualCache, type AnnualCache, type AnnualReplayPayload } from './annual-cache';
import type { ComputeBackendProfile, ComputeStageName } from './types';

/** Per-profile warm state persisted across the route lifetime. */
export interface ComputeSessionProfileState {
	readonly profile: ComputeBackendProfile;
	readonly warm: boolean;
	readonly warmStartedAt?: number;
	readonly warmCompletedAt?: number;
}

/** Persistent compute session used by the rebuilt app. */
export interface ComputeSession {
	readonly profiles: ReadonlyMap<ComputeBackendProfile, ComputeSessionProfileState>;
	readonly annualCache: AnnualCache<AnnualReplayPayload>;
	readonly dirtyTickThreshold: number;
	getProfile(profile: ComputeBackendProfile): ComputeSessionProfileState;
	ensureWarm(profile: ComputeBackendProfile): Promise<ComputeSessionProfileState>;
	markDirty(stage: ComputeStageName): void;
	advanceTick(): boolean;
	consumeReplayGate(): boolean;
	getDirtyStage(): ComputeStageName | undefined;
	dispose(): Promise<void>;
}

function createProfileState(profile: ComputeBackendProfile): ComputeSessionProfileState {
	return {
		profile,
		warm: false,
	};
}

/** Creates a long-lived compute session with a background cache. */
export function createComputeSession(dirtyTickThreshold = 10): ComputeSession {
	const profiles = new Map<ComputeBackendProfile, ComputeSessionProfileState>([
		['cpu', createProfileState('cpu')],
		['webgl2', createProfileState('webgl2')],
		['webgpu', createProfileState('webgpu')],
	]);
	const annualCache = createAnnualCache<AnnualReplayPayload>();
	let dirtyStage: ComputeStageName | undefined;
	let dirty = false;
	let tickCount = 0;

	return {
		profiles,
		annualCache,
		dirtyTickThreshold,
		getProfile(profile: ComputeBackendProfile): ComputeSessionProfileState {
			return profiles.get(profile) ?? createProfileState(profile);
		},
		async ensureWarm(profile: ComputeBackendProfile): Promise<ComputeSessionProfileState> {
			const current = profiles.get(profile) ?? createProfileState(profile);
			if (current.warm) {
				return current;
			}
			const startedAt = Date.now();
			const warmState: ComputeSessionProfileState = {
				profile,
				warm: true,
				warmStartedAt: startedAt,
				warmCompletedAt: startedAt,
			};
			profiles.set(profile, warmState);
			return warmState;
		},
		markDirty(stage: ComputeStageName): void {
			dirtyStage = stage;
			dirty = true;
			tickCount = 0;
		},
		advanceTick(): boolean {
			if (!dirty) {
				return false;
			}
			tickCount += 1;
			return tickCount >= dirtyTickThreshold;
		},
		consumeReplayGate(): boolean {
			if (!dirty || tickCount < dirtyTickThreshold) {
				return false;
			}
			dirty = false;
			tickCount = 0;
			dirtyStage = undefined;
			return true;
		},
		getDirtyStage(): ComputeStageName | undefined {
			return dirtyStage;
		},
		async dispose(): Promise<void> {
			profiles.clear();
			annualCache.clear();
			dirtyStage = undefined;
			dirty = false;
			tickCount = 0;
		},
	};
}

