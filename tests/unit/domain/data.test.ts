import { describe, expect, it } from 'vitest';
import { ingestDataset, prepareDataset } from '$lib/domain/data';

describe('domain data pipeline', () => {
	it('validates and prepares a dataset with stable city ordering', () => {
		const ingested = ingestDataset({
			datasetKey: 'demo',
			cities: [
				{
					code: 'BRU',
					name: 'Brussels',
					latitudeDegrees: 50.8503,
					longitudeDegrees: 4.3517,
					yearlyRoadAlphaDegrees: {
						2024: 10,
						2025: 12,
					},
				},
				{
					code: 'AMS',
					name: 'Amsterdam',
					latitudeDegrees: 52.3676,
					longitudeDegrees: 4.9041,
					yearlyRoadAlphaDegrees: {
						2024: 8,
						2025: 9,
					},
				},
			],
			edges: [
				{
					originCode: 'BRU',
					destinationCode: 'AMS',
				},
			],
		});

		const prepared = prepareDataset(ingested);

		expect(prepared.cities.map((city) => city.code)).toEqual(['AMS', 'BRU']);
		expect(prepared.cityIndexByCode.get('AMS')).toBe(0);
		expect(prepared.yearValues).toEqual([2024, 2025]);
		expect(prepared.cityLonLatRadians).toHaveLength(4);
		expect(prepared.yearlyRoadAlphaRadians.get(2024)).toHaveLength(2);
	});

	it('rejects edges that reference unknown city codes', () => {
		expect(() =>
			ingestDataset({
				datasetKey: 'demo',
				cities: [
					{
						code: 'PAR',
						name: 'Paris',
						latitudeDegrees: 48.8566,
						longitudeDegrees: 2.3522,
					},
				],
				edges: [
					{
						originCode: 'PAR',
						destinationCode: 'LON',
					},
				],
			}),
		).toThrow('unknown destination city code: LON');
	});
});

