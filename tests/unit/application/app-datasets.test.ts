import { describe, expect, it } from 'vitest';
import { createReducedAppDataset, loadReducedAppDataset, loadWorldAppDataset } from '$lib/application/app';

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
		expect(prepared.countryCount).toBe(1);
		expect(prepared.countryGeometries).toHaveLength(1);
		expect(prepared.countryGeojson.type).toBe('FeatureCollection');
		expect(prepared.countryGeojson.features.length).toBeGreaterThan(0);
	});

	it('prepares the world dataset for the app shell', async () => {
		const prepared = await loadWorldAppDataset();

		expect(prepared.appDatasetKey).toBe('World_1M');
		expect(prepared.cities.length).toBeGreaterThan(100);
		expect(prepared.edges.length).toBeGreaterThan(1000);
		expect(prepared.yearValues.length).toBeGreaterThan(0);
		expect(prepared.countryGeometries.length).toBeGreaterThan(0);
	});
});
