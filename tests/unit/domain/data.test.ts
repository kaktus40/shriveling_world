import { describe, expect, it } from 'vitest';
import { identifyScientificDatasetFiles, ingestDataset, prepareDataset, type SourceFile } from '$lib/domain/data';

const validGeojson = '{"type":"FeatureCollection","features":[]}';

function scientificFiles(overrides: readonly SourceFile[] = []): SourceFile[] {
	return [
		{ name: 'cities.csv', text: 'cityCode,latitude,longitude,radius,cityName\n1,0,0,1,A' },
		{ name: 'transport_mode_speed.csv', text: 'transportModeCode,year,speedKPH\n1,2000,50' },
		{ name: 'transport_modes.csv', text: 'code,name,terrestrial\n1,Road,1' },
		{ name: 'transport_network.csv', text: 'transportModeCode,cityCodeDes,cityCodeOri\n1,2,1' },
		{ name: 'population.csv', text: 'cityCode,pop2000\n1,1000' },
		{ name: 'countries.geojson', text: validGeojson },
		...overrides,
	];
}

describe('domain data pipeline', () => {
	it('identifies the scientific dataset file contract', () => {
		const manifest = identifyScientificDatasetFiles(scientificFiles([
			{ name: 'income.csv', text: 'cityCode,income2000\n1,10' },
		]));

		expect(manifest.valid).toBe(true);
		expect(manifest.required.cities?.file.name).toBe('cities.csv');
		expect(manifest.required.transportModeSpeeds?.file.name).toBe('transport_mode_speed.csv');
		expect(manifest.required.transportModes?.file.name).toBe('transport_modes.csv');
		expect(manifest.required.transportNetwork?.file.name).toBe('transport_network.csv');
		expect(manifest.required.populations?.file.name).toBe('population.csv');
		expect(manifest.geojson?.file.name).toBe('countries.geojson');
		expect(manifest.extraCityFiles.map((entry) => entry.file.name)).toEqual(['income.csv']);
		expect(manifest.diagnostics.filter((diagnostic) => diagnostic.level === 'error')).toHaveLength(0);
	});

	it('rejects scientific bundles without a GeoJSON FeatureCollection', () => {
		const files = scientificFiles().filter((file) => file.name !== 'countries.geojson');
		const manifest = identifyScientificDatasetFiles(files);

		expect(manifest.valid).toBe(false);
		expect(manifest.diagnostics).toContainEqual({
			level: 'error',
			message: 'Missing required GeoJSON FeatureCollection boundary file.',
		});
	});

	it('reports missing mandatory scientific CSV files', () => {
		const files = scientificFiles().filter((file) => file.name !== 'transport_modes.csv');
		const manifest = identifyScientificDatasetFiles(files);

		expect(manifest.valid).toBe(false);
		expect(manifest.diagnostics.some((diagnostic) =>
			diagnostic.level === 'error' && diagnostic.message.startsWith('Missing required transportModes CSV'),
		)).toBe(true);
	});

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
