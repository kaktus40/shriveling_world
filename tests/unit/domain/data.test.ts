import { describe, expect, it } from 'vitest';
import {
	identifyScientificDatasetFiles,
	ingestDataset,
	mergeScientificDatasetFiles,
	computeTransportAlpha,
	prepareDataset,
	computeScientificTimeline,
	type SourceFile,
} from '$lib/domain/data';

const validGeojson = '{"type":"FeatureCollection","features":[]}';

function scientificFiles(overrides: readonly SourceFile[] = []): SourceFile[] {
	const overrideNames = new Set(overrides.map((file) => file.name));
	return [
		{ name: 'cities.csv', text: 'cityCode,latitude,longitude,radius,cityName\n1,0,0,1,A\n2,1,1,1,B' },
		{ name: 'transport_mode_speed.csv', text: 'transportModeCode,year,speedKPH\n1,2000,50' },
		{ name: 'transport_modes.csv', text: 'code,name,terrestrial\n1,Road,1' },
		{ name: 'transport_network.csv', text: 'transportModeCode,cityCodeDes,cityCodeOri\n1,2,1' },
		{ name: 'population.csv', text: 'cityCode,pop2000\n1,1000' },
		{ name: 'countries.geojson', text: validGeojson },
	].filter((file) => !overrideNames.has(file.name)).concat(overrides);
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

	it('merges scientific dataset files relationally', () => {
		const files = scientificFiles([
			{ name: 'income.csv', text: 'cityCode,incomeAmount\n1,5000\n2,6000' },
		]);
		const merged = mergeScientificDatasetFiles('demo-scientific', files);

		expect(merged.datasetKey).toBe('demo-scientific');
		expect(merged.roadCode).toBe(1);
		expect(merged.cities).toHaveLength(2);

		const cityA = merged.cities.find((c) => c.cityCode === 1) ?? merged.cities[0];
		expect(cityA.cityName).toBe('A');
		expect(cityA.populations?.cityCode).toBe(1);
		expect(cityA.populations?.pop2000).toBe(1000);
		expect(cityA.extraProperties.income?.incomeAmount).toBe(5000);

		expect(merged.transportModes).toHaveLength(1);
		expect(merged.transportModes[0].name).toBe('Road');
		expect(merged.transportModes[0].speedTab).toHaveLength(1);
		expect(merged.transportModes[0].speedTab[0].speedKPH).toBe(50);

		expect(merged.transportNetwork).toHaveLength(1);
		expect(merged.transportNetwork[0].cityCodeOri).toBe(1);
		expect(merged.transportNetwork[0].cityCodeDes).toBe(2);
		expect(merged.transportNetwork[0].origCityInfo?.cityName).toBe('A');
		expect(merged.transportNetwork[0].destCityInfo?.cityName).toBe('B');

		expect(cityA.edges).toHaveLength(1);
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

	it('calculates the scientific cone slope alpha correctly', () => {
		// If speed is equal to maxSpeed, alpha should be 0
		expect(computeTransportAlpha(100, 100)).toBe(0);
		// If speed is 0, alpha is PI/2 (vertical cone)
		expect(computeTransportAlpha(100, 0)).toBe(Math.PI / 2);
		// High speed (80) vs slower (50)
		const alphaFast = computeTransportAlpha(100, 80);
		const alphaSlow = computeTransportAlpha(100, 50);
		expect(alphaFast).toBeLessThan(alphaSlow);
	});

	it('produces deterministic alpha for identical inputs', () => {
		const alpha1 = computeTransportAlpha(200, 100);
		const alpha2 = computeTransportAlpha(200, 100);
		expect(alpha1).toBe(alpha2);
	});

	it('handles edge case: maxSpeed equals ambientSpeed at various magnitudes', () => {
		expect(computeTransportAlpha(1, 1)).toBe(0);
		expect(computeTransportAlpha(0.001, 0.001)).toBe(0);
		expect(computeTransportAlpha(1000, 1000)).toBe(0);
	});

	it('handles edge case: very small ambientSpeed approaches PI/2', () => {
		const alpha = computeTransportAlpha(100, 1e-10);
		expect(alpha).toBeGreaterThan(Math.PI / 2 - 1e-6);
		expect(alpha).toBeLessThanOrEqual(Math.PI / 2);
	});

	it('handles edge case: very high ambientSpeed approaches 0', () => {
		const alpha = computeTransportAlpha(100, 1e10);
		expect(alpha).toBeGreaterThanOrEqual(0);
		expect(alpha).toBeLessThan(1e-10);
	});

	it('monotonic: higher speed always produces lower alpha', () => {
		const speeds = [10, 20, 30, 40, 50, 60, 70, 80, 90, 99];
		const alphas = speeds.map((speed) => computeTransportAlpha(100, speed));
		for (let i = 1; i < alphas.length; i++) {
			expect(alphas[i]).toBeLessThan(alphas[i - 1]);
		}
	});

	it('monotonic: maxSpeed changes shift all alphas consistently', () => {
		const lowMax = [computeTransportAlpha(100, 50), computeTransportAlpha(100, 80)];
		const highMax = [computeTransportAlpha(200, 50), computeTransportAlpha(200, 80)];
		// With higher maxSpeed and same ambient speeds, alphas should be larger
		expect(highMax[0]).toBeGreaterThan(lowMax[0]);
		expect(highMax[1]).toBeGreaterThan(lowMax[1]);
	});

	it('computes the complete scientific timeline from merged files', () => {
		const files = scientificFiles([
			{ name: 'transport_modes.csv', text: 'code,name,terrestrial\n1,Road,1\n2,Rail,1' },
			{ name: 'transport_mode_speed.csv', text: 'transportModeCode,year,speedKPH\n1,2000,50\n2,1998,100\n2,2002,150' },
			{ name: 'transport_network.csv', text: 'transportModeCode,cityCodeDes,cityCodeOri,eYearBegin,eYearEnd\n1,2,1,2000,2000\n2,2,1,1998,2002' },
		]);

		const merged = mergeScientificDatasetFiles('timeline-test', files);
		const timeline = computeScientificTimeline(merged);

		// Span should be bound by Road's available speeds (2000 in this fixture, wait Road has 1 speed row at 2000,
		// so Road operational limits are 2000 to 2000.
		// Since global span is bounded by Road, it should be exactly 2000 to 2000.
		expect(timeline.span.begin).toBe(2000);
		expect(timeline.span.end).toBe(2000);

		const data2000 = timeline.yearlyData.get(2000);
		expect(data2000).toBeDefined();

		if (data2000) {
			// Rail speed interpolated at year 2000 (between 1998=100 and 2002=150 is 125)
			expect(data2000.modeSpeeds.get(2)).toBeCloseTo(125);
			// Road speed at 2000 is 50
			expect(data2000.modeSpeeds.get(1)).toBe(50);
			// maxSpeed is max of 50 and 125 = 125
			expect(data2000.maxSpeed).toBe(125);

			// Road alpha: atan(sqrt((125 / 50)^2 - 1)) = atan(sqrt(6.25 - 1)) = atan(sqrt(5.25)) ≈ 1.159
			expect(data2000.roadAlpha).toBeCloseTo(1.1592, 3);
			// Rail alpha is 0 because Rail has the maxSpeed (125/125 ratio = 1)
			expect(data2000.modeAlphas.get(2)).toBe(0);

			// Minimum terrestrial alpha is 0 (Rail)
			expect(data2000.terrestrialMinAlpha).toBe(0);
		}
	});

	it('reports and clamps terrestrial modes slower than Road', () => {
		const files = scientificFiles([
			{ name: 'transport_modes.csv', text: 'code,name,terrestrial\n1,Road,1\n2,Cart,1' },
			{ name: 'transport_mode_speed.csv', text: 'transportModeCode,year,speedKPH\n1,2000,50\n2,2000,30' },
			{ name: 'transport_network.csv', text: 'transportModeCode,cityCodeDes,cityCodeOri,eYearBegin,eYearEnd\n1,2,1,2000,2000\n2,2,1,2000,2000' },
		]);

		const merged = mergeScientificDatasetFiles('slow-terrestrial-test', files);
		const timeline = computeScientificTimeline(merged);
		const data2000 = timeline.yearlyData.get(2000);

		expect(data2000?.modeSpeeds.get(1)).toBe(50);
		expect(data2000?.modeSpeeds.get(2)).toBe(50);
		expect(data2000?.modeAlphas.get(2)).toBe(data2000?.roadAlpha);
		expect(timeline.diagnostics).toContainEqual({
			level: 'error',
			message: 'Terrestrial transport mode "Cart" (code 2) is slower than Road in 2000; clamped from 30 to 50 kph.',
		});
	});
});
