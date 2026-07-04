import { expect, test } from '@playwright/test';

test('runs scientific preparation stages in the browser', async ({ page }) => {
	await page.goto('/app');

	const result = await page.evaluate(async () => {
		const data = await import('/src/lib/domain/data/index.ts');
		const precompute = await import('/src/lib/domain/precompute/index.ts');
		const shared = await import('/src/lib/compute/shared/index.ts');

		const files = [
			{ name: 'cities.csv', text: 'cityCode,latitude,longitude,radius,cityName\n1,0,0,1,A\n2,0,10,1,B\n3,10,0,1,C' },
			{ name: 'transport_modes.csv', text: 'code,name,terrestrial\n1,Road,1\n2,Rail,1' },
			{ name: 'transport_mode_speed.csv', text: 'transportModeCode,year,speedKPH\n1,2000,50\n2,1998,100\n2,2002,150' },
			{ name: 'transport_network.csv', text: 'transportModeCode,cityCodeDes,cityCodeOri,eYearBegin,eYearEnd\n1,2,1,2000,2000\n2,2,1,1998,2002\n2,3,1,1998,2002' },
			{ name: 'population.csv', text: 'cityCode,pop2000\n1,1000\n2,2000\n3,3000' },
			{ name: 'countries.geojson', text: '{"type":"FeatureCollection","features":[]}' },
		];

		const manifest = data.identifyScientificDatasetFiles(files);
		const merged = data.mergeScientificDatasetFiles('browser-scientific', files);
		const timeline = data.computeScientificTimeline(merged);
		const selectedYear = timeline.years.includes(2000) ? 2000 : timeline.years[0];
		const selectedYearData = timeline.yearlyData.get(selectedYear);
		if (!selectedYearData) throw new Error('missing selected scientific year');

		const roadAlphaDegrees = Object.fromEntries(
			timeline.years.map((year) => [year, (timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180 / Math.PI]),
		);
		const sourceDataset = data.ingestDataset({
			datasetKey: merged.datasetKey,
			cities: merged.cities.map((city) => ({
				code: String(city.cityCode),
				name: city.cityName,
				latitudeDegrees: city.latitude,
				longitudeDegrees: city.longitude,
				yearlyRoadAlphaDegrees: roadAlphaDegrees,
			})),
			edges: [],
		});
		const prepared = data.prepareDataset(sourceDataset);
		const staticTown = precompute.computeStaticTownPrecomputeCpu(prepared, { sectorCount: 4, neighborLimit: 2 });
		const dynamicTown = precompute.computeScientificDynamicTownPrecomputeForYearCpu(
			merged,
			timeline,
			prepared,
			staticTown,
			selectedYear,
		);

		return {
			manifestValid: manifest.valid,
			diagnosticErrors: manifest.diagnostics.filter((diagnostic) => diagnostic.level === 'error').length,
			roadCode: merged.roadCode,
			span: timeline.span,
			selectedYear,
			maxSpeed: selectedYearData.maxSpeed,
			roadAlpha: selectedYearData.roadAlpha,
			cityCount: prepared.cities.length,
			scientificEdgeCount: merged.transportNetwork.length,
			staticCityCount: staticTown.cityCount,
			matrixFloats: staticTown.cityNed2EcefMatrices.length,
			curveControlFloats: staticTown.cityPairCurveControlsEcef.length,
			expectedCurveControlFloats: shared.getStaticTownCurveControlFloatCount(prepared.cities.length),
			dynamicRoadAlpha: dynamicTown.roadAlpha,
			cityLinks: dynamicTown.cityLinks.length,
		};
	});

	expect(result.manifestValid).toBe(true);
	expect(result.diagnosticErrors).toBe(0);
	expect(result.roadCode).toBe(1);
	expect(result.span).toEqual({ begin: 2000, end: 2000 });
	expect(result.selectedYear).toBe(2000);
	expect(result.maxSpeed).toBe(125);
	expect(result.roadAlpha).toBeGreaterThan(0);
	expect(result.cityCount).toBe(3);
	expect(result.scientificEdgeCount).toBe(3);
	expect(result.staticCityCount).toBe(3);
	expect(result.matrixFloats).toBe(48);
	expect(result.curveControlFloats).toBe(result.expectedCurveControlFloats);
	expect(result.dynamicRoadAlpha).toBeGreaterThan(0);
	expect(result.cityLinks).toBeGreaterThan(0);
});
