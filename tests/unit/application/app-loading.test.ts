import { describe, expect, it } from 'vitest';
import { loadReducedAppDataset } from '$lib/application/app';

describe('app dataset loading', () => {
	it('emits progress phases while preparing the reduced dataset', async () => {
		const phases: number[] = [];
		const prepared = await loadReducedAppDataset(async (phaseIndex) => {
			phases.push(phaseIndex);
		});

		expect(prepared.datasetKey).toBe('demo-reduced');
		expect(phases).toEqual([0, 1, 2, 3]);
	});
});
