import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { deflate } from 'pako';
import { loadAppDataset } from '$lib/application/app';
import { WORLD_APP_DATASET_KEY } from '$lib/application/app/dataset-loader';
import type { SourceFile } from '$lib/domain/dataset';

describe('app datasets', () => {
	it('prepares a bundled dataset for the app shell', async () => {
		const files: SourceFile[] = [
			{ name: 'cities.csv', text: 'cityCode,latitude,longitude,radius,cityName\n1,0,0,1,A\n2,0,10,1,B' },
			{ name: 'transport_modes.csv', text: 'code,name,terrestrial\n1,Road,1\n2,Rail,1' },
			{ name: 'transport_mode_speed.csv', text: 'transportModeCode,year,speedKPH\n1,2000,50\n2,2000,100' },
			{ name: 'transport_network.csv', text: 'transportModeCode,cityCodeDes,cityCodeOri,eYearBegin,eYearEnd\n1,2,1,2000,2000\n2,2,1,2000,2000' },
			{ name: 'population.csv', text: 'cityCode,pop2000\n1,1\n2,999999' },
			{ name: 'countries.geojson', text: '{"type":"FeatureCollection","features":[]}' },
		];
		const compressed = deflate(JSON.stringify(files));
		const fetchDataset: typeof fetch = async () => new Response(compressed, { status: 200 });
		const prepared = await loadAppDataset('scientific-test', undefined, fetchDataset);

		expect(prepared.datasetKey).toBe('scientific-test');
		expect(prepared.cities.map((city) => city.code)).toEqual(['1', '2']);
		expect(prepared.yearValues).toEqual([2000]);
		expect(prepared.countryGeojson.type).toBe('FeatureCollection');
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
