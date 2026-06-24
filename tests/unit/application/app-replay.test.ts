import { describe, expect, it, vi } from 'vitest';
import { createAppReplayCoordinator } from '$lib/application/app';
import { createComputeSession } from '$lib/compute/core';

describe('app replay coordinator', () => {
	it('coalesces heterogeneous invalidations behind the shared tick gate', async () => {
		const session = createComputeSession(2);
		const run = vi.fn();
		const scheduled: Array<() => void> = [];
		const coordinator = createAppReplayCoordinator(session, run, (task) => {
			scheduled.push(task);
		});

		coordinator.request({ datasetChanged: true });
		coordinator.request({ projectionChanged: true });

		expect(session.getDirtyStage()).toBe('final-countries');
		expect(scheduled).toHaveLength(1);

		scheduled.shift()?.();
		expect(run).not.toHaveBeenCalled();
		expect(scheduled).toHaveLength(1);

		scheduled.shift()?.();
		await Promise.resolve();

		expect(run).toHaveBeenCalledTimes(1);
		expect(session.getDirtyStage()).toBeUndefined();
	});
});
