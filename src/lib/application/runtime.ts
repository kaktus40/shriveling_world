import {
	createComputeSession,
	type ComputeBackendProfile,
	type ComputeSession,
	type ComputeSessionProfileState,
} from '$lib/compute/core';

/**
 * Profiles that may host a persistent runtime in the rebuilt app.
 *
 * The CPU profile remains available to tests and benchmarks through the
 * compute layer, but it is not exposed as an application choice.
 */
export type AppRuntimeProfile = ComputeBackendProfile;

/** Snapshot of the warm state for one profile. */
export type AppRuntimeProfileState = ComputeSessionProfileState;

/** Persistent runtime contract for the application shell. */
export interface AppRuntimeSession {
	readonly profiles: ReadonlyMap<AppRuntimeProfile, AppRuntimeProfileState>;
	readonly computeSession: ComputeSession;
	ensureWarm(profile: AppRuntimeProfile): Promise<AppRuntimeProfileState>;
	getProfile(profile: AppRuntimeProfile): AppRuntimeProfileState;
	dispose(): Promise<void>;
}

/** Creates the persistent app runtime used by the rebuilt application shell. */
export function createAppRuntime(): AppRuntimeSession {
	const computeSession = createComputeSession();

	return {
		get profiles(): ReadonlyMap<AppRuntimeProfile, AppRuntimeProfileState> {
			return computeSession.profiles;
		},
		computeSession,
		ensureWarm(profile: AppRuntimeProfile): Promise<AppRuntimeProfileState> {
			return computeSession.ensureWarm(profile);
		},
		getProfile(profile: AppRuntimeProfile): AppRuntimeProfileState {
			return computeSession.getProfile(profile);
		},
		async dispose(): Promise<void> {
			await computeSession.dispose();
		},
	};
}

/**
 * Warms every profile requested by the caller.
 *
 * The application shell only passes browser-facing profiles here; test code
 * may still warm `cpu` explicitly when it needs an oracle.
 */
export async function warmAppRuntime(
	session: AppRuntimeSession,
	profiles: readonly AppRuntimeProfile[],
): Promise<void> {
	await Promise.all(profiles.map((profile) => session.ensureWarm(profile)));
}
