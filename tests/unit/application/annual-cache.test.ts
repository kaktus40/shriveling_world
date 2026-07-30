import { describe, expect, it } from 'vitest';
import { createAnnualCache } from '$lib/application/app/annual-cache';

describe('annual cache priority', () => {
	it('computes the requested year before idle years', async () => {
		const tasks: Array<() => void> = [];
		const order: number[] = [];
		const cache = createAnnualCache(async (year: number) => {
			order.push(year);
			return year * 10;
		}, (task) => {
			tasks.push(task);
		});

		cache.schedule([2024, 2025, 2026], 2025);
		const requested = cache.get(2025);

		while (tasks.length > 0) {
			const task = tasks.shift();
			if (!task) continue;
			task();
			await Promise.resolve();
		}

		expect(await requested).toBe(20250);
		expect(order).toEqual([2025, 2024, 2026]);
	});
});
