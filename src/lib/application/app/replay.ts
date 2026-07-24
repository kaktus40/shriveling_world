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
	request(input: ComputeInvalidationInput): void | Promise<void>;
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
	let requestVersion = 0;
	let replayPromise: Promise<void> | null = null;
	let replayResolve: (() => void) | null = null;

	function ensureReplayPromise(): Promise<void> {
		if (replayPromise) {
			return replayPromise;
		}
		replayPromise = new Promise<void>((resolve) => {
			replayResolve = resolve;
		});
		return replayPromise;
	}

	function settleReplayPromise(): void {
		replayResolve?.();
		replayResolve = null;
		replayPromise = null;
	}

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
		const runVersion = requestVersion;
		const boundary = latestBoundary ?? resolveReplayBoundary({});
		latestBoundary = undefined;
		void Promise.resolve(run(boundary))
			.catch(() => undefined)
			.finally(() => {
				if (!disposed && runVersion === requestVersion && !scheduled) {
					settleReplayPromise();
				}
			});
	}

	function schedule(): void {
		if (disposed || scheduled) {
			return;
		}
		scheduled = true;
		scheduleTask(flush);
	}

	return {
		request(input: ComputeInvalidationInput): Promise<void> | void {
			if (disposed) {
				return Promise.resolve();
			}
			requestVersion += 1;
			latestBoundary = resolveReplayBoundary(input);
			session.markDirty(latestBoundary.stage);
			schedule();
			return ensureReplayPromise();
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
