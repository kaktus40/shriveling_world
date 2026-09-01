import { describe, expect, it } from 'vitest';
import { mergeScientificDatasetFiles, prepareDataset, ingestDataset } from '$lib/domain/dataset';
import { computeStaticTownPrecomputeOracle } from '../../helpers/static-town-oracle';
import { computePairDistanceAndAzimuthFromMatrices } from '$lib/domain/topology/static-town/pair-metrics';
import { buildCurveInvariantAtlas, type CurveInvariantAtlas } from '$lib/domain/topology/curve-invariants/curve-invariant-atlas';
import type { PairwiseTablePayload } from '$lib/compute/backends/pairwise-table-runtime';
import { readCityPositionEcef } from '$lib/domain/topology/static-town/pair-metrics';

function scientificDynamicFiles() {
	return [
		{ name: 'cities.csv', text: 'cityCode,latitude,longitude,radius,cityName\n1,0,0,1,A\n2,0,10,1,B\n3,10,0,1,C' },
		{ name: 'transport_modes.csv', text: 'code,name,terrestrial\n1,Road,1\n2,Rail,1\n3,Air,0\n4,Tram,1' },
		{ name: 'transport_mode_speed.csv', text: 'transportModeCode,year,speedKPH\n1,2000,50\n2,1998,100\n2,2002,150\n3,2000,80\n4,2000,100' },
		{ name: 'transport_network.csv', text: 'transportModeCode,cityCodeDes,cityCodeOri,eYearBegin,eYearEnd\n1,2,1,2000,2000\n2,2,1,1998,2002\n4,2,1,2000,2000\n3,3,1,2000,2000\n2,3,1,2001,2002' },
		{ name: 'population.csv', text: 'cityCode,pop2000\n1,1000\n2,2000\n3,3000' },
		{ name: 'countries.geojson', text: '{"type":"FeatureCollection","features":[]}' },
	];
}

function buildPairwiseTable(
	prepared: ReturnType<typeof prepareDataset>,
	staticTown: ReturnType<typeof computeStaticTownPrecomputeOracle>,
): PairwiseTablePayload {
	const cityCount = prepared.cities.length;
	const distanceRadians = new Float32Array(cityCount * cityCount);
	for (let origin = 0; origin < cityCount; origin += 1) {
		for (let destination = 0; destination < cityCount; destination += 1) {
			distanceRadians[origin * cityCount + destination] = computePairDistanceAndAzimuthFromMatrices(
				staticTown.cityNed2EcefMatrices,
				origin,
				destination,
			).distanceRadians;
		}
	}
	return { azimuthBits: new Uint32Array(cityCount * cityCount), distanceRadians };
}

describe('curve invariant atlas', () => {
	const merged = mergeScientificDatasetFiles('scientific-dynamic-town', scientificDynamicFiles());
	const prepared = prepareDataset(
		ingestDataset({
			datasetKey: merged.datasetKey,
			cities: merged.cities.map((city) => ({
				code: String(city.cityCode),
				name: city.cityName,
				latitudeDegrees: city.latitude,
				longitudeDegrees: city.longitude,
			})),
			edges: [],
		}),
	);
	const staticTown = computeStaticTownPrecomputeOracle(prepared, { sectorCount: 8, neighborLimit: 2 });
	const pairwiseTable = buildPairwiseTable(prepared, staticTown);
	const cityNed2EcefMatrices = staticTown.cityNed2EcefMatrices;

	it('retains only non-terrestrial (air/sea) edges', () => {
		const atlas = buildCurveInvariantAtlas(pairwiseTable, prepared, merged, cityNed2EcefMatrices);
		// Only the Air edge (code 3, A->C) is non-terrestrial.
		expect(atlas.edgeCount).toBe(1);
		expect(Array.from(atlas.edgeOriginIndexes)).toEqual([0]);
		expect(Array.from(atlas.edgeDestIndexes)).toEqual([2]);
	});

	it('reads distance radians from the pairwise table', () => {
		const atlas = buildCurveInvariantAtlas(pairwiseTable, prepared, merged, cityNed2EcefMatrices);
		const expected = computePairDistanceAndAzimuthFromMatrices(staticTown.cityNed2EcefMatrices, 0, 2).distanceRadians;
		expect(atlas.distanceRadians[0]).toBeCloseTo(expected, 6);
	});

	it('builds cubic bezier control points in ECEF from the chord AB', () => {
		const atlas = buildCurveInvariantAtlas(pairwiseTable, prepared, merged, cityNed2EcefMatrices);
		expect(atlas.curveControlPointsEcef).toHaveLength(16);
		const origin = readCityPositionEcef(cityNed2EcefMatrices, 0);
		const destination = readCityPositionEcef(cityNed2EcefMatrices, 2);
		const radius = 6_371_000;
		for (let component = 0; component < 3; component += 1) {
			expect(atlas.curveControlPointsEcef[component]).toBeCloseTo(origin[component], 0);
			expect(atlas.curveControlPointsEcef[12 + component]).toBeCloseTo(destination[component], 0);
		}
		// P and Q re-project the chord interpolations (1/4 and 3/4 of AB) onto the sphere.
		const ptemp = [
			origin[0] + (destination[0] - origin[0]) / 4,
			origin[1] + (destination[1] - origin[1]) / 4,
			origin[2] + (destination[2] - origin[2]) / 4,
		];
		const qtemp = [
			origin[0] + (3 * (destination[0] - origin[0])) / 4,
			origin[1] + (3 * (destination[1] - origin[1])) / 4,
			origin[2] + (3 * (destination[2] - origin[2])) / 4,
		];
		for (const [pointOffset, temp] of [
			[4, ptemp],
			[8, qtemp],
		] as const) {
			const length = Math.hypot(temp[0], temp[1], temp[2]);
			expect(Math.hypot(atlas.curveControlPointsEcef[pointOffset], atlas.curveControlPointsEcef[pointOffset + 1], atlas.curveControlPointsEcef[pointOffset + 2])).toBeCloseTo(radius, 0);
			for (let component = 0; component < 3; component += 1) {
				expect(atlas.curveControlPointsEcef[pointOffset + component]).toBeCloseTo((temp[component] / length) * radius, 0);
			}
		}
	});
});