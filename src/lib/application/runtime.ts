/** Profiles that may host a persistent runtime in the rebuilt app. */
export type AppRuntimeProfile = 'cpu' | 'webgl2' | 'webgpu';

/** Snapshot of the warm state for one profile. */
export interface AppRuntimeProfileState {
	readonly profile: AppRuntimeProfile;
	readonly warm: boolean;
	readonly warmStartedAt?: number;
	readonly warmCompletedAt?: number;
}

/** Persistent runtime contract for the application shell. */
export interface AppRuntimeSession {
	readonly profiles: ReadonlyMap<AppRuntimeProfile, AppRuntimeProfileState>;
	ensureWarm(profile: AppRuntimeProfile): Promise<AppRuntimeProfileState>;
	getProfile(profile: AppRuntimeProfile): AppRuntimeProfileState;
	dispose(): Promise<void>;
}

function createProfileState(profile: AppRuntimeProfile): AppRuntimeProfileState {
	return {
		profile,
		warm: false,
	};
}

/** Creates the persistent app runtime used by the rebuilt application shell. */
export function createAppRuntime(): AppRuntimeSession {
	const profiles = new Map<AppRuntimeProfile, AppRuntimeProfileState>([
		['cpu', createProfileState('cpu')],
		['webgl2', createProfileState('webgl2')],
		['webgpu', createProfileState('webgpu')],
	]);

	async function ensureWarm(profile: AppRuntimeProfile): Promise<AppRuntimeProfileState> {
		const current = profiles.get(profile) ?? createProfileState(profile);
		if (current.warm) {
			return current;
		}
		const startedAt = Date.now();
		const nextState: AppRuntimeProfileState = {
			profile,
			warm: true,
			warmStartedAt: startedAt,
			warmCompletedAt: startedAt,
		};
		profiles.set(profile, nextState);
		return nextState;
	}

	return {
		profiles,
		ensureWarm,
		getProfile(profile: AppRuntimeProfile): AppRuntimeProfileState {
			return profiles.get(profile) ?? createProfileState(profile);
		},
		async dispose(): Promise<void> {
			profiles.clear();
		},
	};
}

/** Warms every profile that can be enabled by the current browser. */
export async function warmAppRuntime(
	session: AppRuntimeSession,
	profiles: readonly AppRuntimeProfile[],
): Promise<void> {
	await Promise.all(profiles.map((profile) => session.ensureWarm(profile)));
}
