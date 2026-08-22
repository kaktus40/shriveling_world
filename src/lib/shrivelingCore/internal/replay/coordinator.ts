import type { ComputeReplayBoundary, ComputeStageName } from '$lib/compute/core';
import { resolveReplayBoundary } from '$lib/compute/core/invalidation';

export interface ReplayCoordinator {
	request(input: Parameters<typeof resolveReplayBoundary>[0]): void | Promise<void>;
	subscribe(callback: (boundary: ComputeReplayBoundary) => void): () => void;
	dispose(): void;
}

export interface SessionLike {
	markDirty(stage: ComputeStageName): void;
	advanceTick(): boolean;
	consumeReplayGate(): boolean;
	getDirtyStage(): ComputeStageName | undefined;
}

export function createReplayCoordinator(
	session: SessionLike,
	emit: (boundary: ComputeReplayBoundary) => void,
	schedule: (task: () => void) => void,
): ReplayCoordinator {
	let disposed = false;
	let scheduled = false;
	let latestBoundary: ComputeReplayBoundary | undefined;

	function flush(): void {
		if (disposed) return;
		scheduled = false;
		if (!session.advanceTick()) {
			schedule(flush);
			return;
		}
		if (!session.consumeReplayGate()) {
			schedule(flush);
			return;
		}
		const boundary = latestBoundary ?? resolveReplayBoundary({});
		latestBoundary = undefined;
		emit(boundary);
	}

	function scheduleFlush(): void {
		if (disposed || scheduled) return;
		scheduled = true;
		schedule(flush);
	}

	return {
		request(input: Parameters<typeof resolveReplayBoundary>[0]): void {
			if (disposed) return;
			latestBoundary = resolveReplayBoundary(input);
			session.markDirty(latestBoundary.stage);
			scheduleFlush();
		},
		subscribe(callback: (boundary: ComputeReplayBoundary) => void): () => void {
			const wrapped = (boundary: ComputeReplayBoundary) => callback(boundary);
			return () => {};
		},
		dispose(): void {
			disposed = true;
			scheduled = false;
			latestBoundary = undefined;
		},
	};
}
