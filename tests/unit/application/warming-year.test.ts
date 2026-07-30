import { describe, expect, it } from 'vitest';
import { createWarmingYearTracker } from '$lib/application/app';

describe('warming year tracker', () => {
	it('keeps the latest year active until it settles', () => {
		const tracker = createWarmingYearTracker();
		const firstToken = tracker.begin(2024);
		const secondToken = tracker.begin(2025);

		expect(tracker.get()).toBe(2025);

		tracker.settle(firstToken);
		expect(tracker.get()).toBe(2025);

		tracker.settle(secondToken);
		expect(tracker.get()).toBe(null);
	});
});
