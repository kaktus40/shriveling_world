import { describe, it, expect, vi } from 'vitest';
import { createReplayCoordinator } from '$lib/shrivelingCore/internal/replay/coordinator';
import type { ComputeReplayBoundary, ComputeStageName } from '$lib/compute/core';

describe('createReplayCoordinator', () => {
	it('emits a resolved boundary after advanceTick + consumeReplayGate', async () => {
		const session = {
			markDirty: vi.fn(),
			advanceTick: vi.fn(() => true),
			consumeReplayGate: vi.fn(() => true),
			getDirtyStage: vi.fn(),
		};
		const emit = vi.fn();
		const schedule = vi.fn((task: () => void) => task());

		const coordinator = createReplayCoordinator(session, emit, schedule);

		coordinator.request({ yearChanged: true });
		expect(session.markDirty).toHaveBeenCalledWith('raw-cones-precompute');
		expect(emit).toHaveBeenCalledTimes(1);
		const boundary = emit.mock.calls[0][0] as ComputeReplayBoundary;
		expect(boundary.reason).toBe('year');
		expect(boundary.stage).toBe('raw-cones-precompute');
	});

	it('does nothing when disposed', () => {
		const session = {
			markDirty: vi.fn(),
			advanceTick: vi.fn(() => true),
			consumeReplayGate: vi.fn(() => true),
			getDirtyStage: vi.fn(),
		};
		const emit = vi.fn();
		const schedule = vi.fn();

		const coordinator = createReplayCoordinator(session, emit, schedule);
		coordinator.dispose();
		coordinator.request({ datasetChanged: true });
		expect(session.markDirty).not.toHaveBeenCalled();
		expect(emit).not.toHaveBeenCalled();
	});
});
