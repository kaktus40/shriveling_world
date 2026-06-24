import { describe, expect, it, vi } from 'vitest';
import { createReplayScheduler } from '$lib/application/replay';

describe('replay scheduler', () => {
	it('coalesces rapid requests into one flush', async () => {
		const run = vi.fn();
		const scheduled: Array<() => void> = [];
		const scheduler = createReplayScheduler(run, (task) => {
			scheduled.push(task);
		}, 1);

		scheduler.request();
		scheduler.request();

		expect(scheduled).toHaveLength(1);
		scheduled[0]?.();
		expect(run).not.toHaveBeenCalled();

		expect(scheduled).toHaveLength(2);
		scheduled[0]?.();
		await Promise.resolve();

		expect(run).toHaveBeenCalledTimes(1);
	});

	it('allows a new request after a completed flush', async () => {
		const run = vi.fn();
		const scheduled: Array<() => void> = [];
		const scheduler = createReplayScheduler(run, (task) => {
			scheduled.push(task);
		}, 1);

		scheduler.request();
		expect(scheduled).toHaveLength(1);
		scheduled.shift()?.();
		expect(scheduled).toHaveLength(1);
		scheduled.shift()?.();
		await Promise.resolve();
		await Promise.resolve();
		scheduler.request();

		expect(scheduled).toHaveLength(1);
		scheduled.shift()?.();
		expect(scheduled).toHaveLength(1);
		scheduled.shift()?.();
		await Promise.resolve();

		expect(run).toHaveBeenCalledTimes(2);
	});
});
