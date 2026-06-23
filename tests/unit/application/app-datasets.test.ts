import { describe, expect, it } from 'vitest';
import { createReducedAppDataset, loadReducedAppDataset } from '$lib/application/app';

describe('app datasets', () => {
	it('exposes a reduced dataset for explicit loading', () => {
		const source = createReducedAppDataset();

		expect(source.datasetKey).toBe('demo-reduced');
		expect(source.cities).toHaveLength(2);
		expect(source.edges).toHaveLength(1);
	});

	it('prepares the reduced dataset for the app shell', async () => {
		const prepared = await loadReducedAppDataset();

		expect(prepared.datasetKey).toBe('demo-reduced');
		expect(prepared.cities.map((city) => city.code)).toEqual(['AMS', 'BRU']);
		expect(prepared.yearValues).toEqual([2024, 2025]);
	});
});
