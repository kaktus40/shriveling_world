import { describe, expect, it } from 'vitest';
import { loadReducedAppDataset } from '$lib/application/app';

describe('app dataset loading', () => {
	it('emits progress phases while preparing the reduced dataset', async () => {
		const phases: number[] = [];
		const prepared = await loadReducedAppDataset(async (event) => {
			if (typeof event === 'number') {
				phases.push(event);
				return;
			}
			if (event.kind === 'phase') {
				phases.push(event.phaseIndex);
			}
		});

		expect(prepared.datasetKey).toBe('demo-reduced');
		expect(phases).toEqual([0, 1, 2, 3, 4, 5]);
	});
});
