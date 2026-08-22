import { describe, expect, it } from 'vitest';
import { deflate } from 'pako';
import { loadAppDataset } from '$lib/application/app';
import type { SourceFile } from '$lib/domain/dataset';

describe('app dataset loading', () => {
	it('emits progress phases while preparing a bundled dataset', async () => {
		const phases: number[] = [];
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
		const prepared = await loadAppDataset('scientific-test', async (event) => {
			if (typeof event === 'number') {
				phases.push(event);
				return;
			}
			if (event.kind === 'phase') {
				phases.push(event.phaseIndex);
			}
		}, fetchDataset);

		expect(prepared.datasetKey).toBe('scientific-test');
		expect(phases).toEqual([0, 1, 2, 3, 4, 5]);
	});

	it('loads scientific bundle alphas from the scientific timeline instead of populations', async () => {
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
		const roadAlpha = prepared.scientificTimeline.yearlyData.get(2000)?.roadAlpha;

		expect(roadAlpha).toBeDefined();
		expect(roadAlpha).toBeCloseTo(Math.PI / 3, 6);
	});
});
