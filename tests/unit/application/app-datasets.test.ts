import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { createReducedAppDataset, loadAppDataset, loadReducedAppDataset } from '$lib/application/app';
import { WORLD_APP_DATASET_KEY } from '$lib/application/app/load-reduced-dataset';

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
		expect(prepared.countryCount).toBe(2);
		expect(prepared.countryGeometries).toHaveLength(2);
		expect(prepared.countryGeojson.type).toBe('FeatureCollection');
		expect(prepared.countryGeojson.features.length).toBeGreaterThan(0);
	});

	it('prepares the world dataset for the app shell', async () => {
		const mockFetch = async (input: string | URL | Request): Promise<Response> => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
			if (url !== `/datasets/${WORLD_APP_DATASET_KEY}`) {
				throw new Error(`Unexpected dataset request: ${url}`);
			}
			const data = await readFile(`static/datasets/${WORLD_APP_DATASET_KEY}`);
			return new Response(data);
		};
		const prepared = await loadAppDataset(WORLD_APP_DATASET_KEY, undefined, mockFetch);

		expect(prepared.appDatasetKey).toBe('World_1M');
		expect(prepared.cities.length).toBeGreaterThan(100);
		expect(prepared.edges.length).toBeGreaterThan(1000);
		expect(prepared.yearValues.length).toBeGreaterThan(0);
		expect(prepared.countryGeometries.length).toBeGreaterThan(0);
	});
});
