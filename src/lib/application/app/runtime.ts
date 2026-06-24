import { createAppRuntime, warmAppRuntime, type AppRuntimeProfile, type AppRuntimeSession } from '../runtime';

/** Warmed runtime lifecycle used by the application shell. */
export interface AppShellRuntime {
	readonly runtime: AppRuntimeSession;
	readonly runtimeReady: Promise<void>;
	dispose(): Promise<void>;
}

/**
 * Browser-facing profiles warmed by the application shell.
 *
 * The CPU backend is intentionally excluded from the visible app surface and
 * remains reserved for characterization and oracle tests.
 */
const DEFAULT_APP_RUNTIME_PROFILES: readonly AppRuntimeProfile[] = ['webgl2', 'webgpu'];

/** Creates the persistent runtime lifecycle for the app shell. */
export function createAppShellRuntime(
	profiles: readonly AppRuntimeProfile[] = DEFAULT_APP_RUNTIME_PROFILES,
): AppShellRuntime {
	const runtime = createAppRuntime();

	return {
		runtime,
		runtimeReady: warmAppRuntime(runtime, profiles),
		async dispose(): Promise<void> {
			await runtime.dispose();
		},
	};
}
