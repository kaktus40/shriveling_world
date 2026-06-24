import {
	resolveReplayBoundary,
	type ComputeInvalidationInput,
	type ComputeReplayBoundary,
	type ComputeSession,
	type ComputeStageName,
} from '$lib/compute/core';
import type { ReplayTaskScheduler } from '$lib/application/replay';

/** Central replay gate for the application shell. */
export interface AppReplayCoordinator {
	request(input: ComputeInvalidationInput): void;
	getDirtyStage(): ComputeStageName | undefined;
	dispose(): void;
}

function defaultScheduleReplayTask(task: () => void): void {
	if (typeof requestAnimationFrame === 'function') {
		requestAnimationFrame(() => task());
		return;
	}
	queueMicrotask(task);
}

/**
 * Creates a centralized replay coordinator backed by the persistent compute session.
 *
 * The coordinator owns the dirty stage, the shared tick counter, and the
 * browser-frame scheduling policy for the app shell.
 */
export function createAppReplayCoordinator(
	session: ComputeSession,
	run: (boundary: ComputeReplayBoundary) => Promise<void> | void,
	scheduleTask: ReplayTaskScheduler = defaultScheduleReplayTask,
): AppReplayCoordinator {
	let disposed = false;
	let scheduled = false;
	let latestBoundary: ComputeReplayBoundary | undefined;

	function flush(): void {
		if (disposed) {
			return;
		}
		scheduled = false;
		if (!session.advanceTick()) {
			schedule();
			return;
		}
		if (!session.consumeReplayGate()) {
			schedule();
			return;
		}
		const boundary = latestBoundary ?? resolveReplayBoundary({});
		latestBoundary = undefined;
		void Promise.resolve(run(boundary)).catch(() => undefined);
	}

	function schedule(): void {
		if (disposed || scheduled) {
			return;
		}
		scheduled = true;
		scheduleTask(flush);
	}

	return {
		request(input: ComputeInvalidationInput): void {
			if (disposed) {
				return;
			}
			latestBoundary = resolveReplayBoundary(input);
			session.markDirty(latestBoundary.stage);
			schedule();
		},
		getDirtyStage(): ComputeStageName | undefined {
			return session.getDirtyStage();
		},
		dispose(): void {
			disposed = true;
			scheduled = false;
			latestBoundary = undefined;
		},
	};
}
