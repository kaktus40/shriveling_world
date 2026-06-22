import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
	assembleBaseNetwork,
	inspectDatasetFiles,
	prepareDataset,
	resolveDatasetManifest,
	toStaticTownInput,
	type BaseNetwork,
	type SourceFile,
} from '../../../src/lib/domain/data';
import {
	computeCurveVertexBufferCpu,
	computeFinalCurveVertexBufferCpu,
	prepareCurveGeometryInput,
	prepareCurvePrecompute,
	computeStaticTownPrecomputeCpu,
} from '../../../src/lib/domain/precompute';
import { projectEcefPoint } from '../../../src/lib/shared/math';

function csv(name: string, text: string): SourceFile {
	return { name, text: text.trim() };
}

function buildBaseNetwork(): BaseNetwork {
	const files = [
		csv(
			'cities.csv',
			`
cityCode,latitude,longitude,radius,cityName
1,0,0,1000,A
2,0,10,1000,B
`,
		),
		csv(
			'transport_modes.csv',
			`
code,name,terrestrial
1,Road,1
2,Rail,1
`,
		),
		csv(
			'transport_mode_speeds.csv',
			`
transportModeCode,year,speedKPH
1,2010,100
2,2010,300
`,
		),
		csv(
			'transport_network.csv',
			`
cityCodeOri,cityCodeDes,transportModeCode,eYearBegin,eYearEnd
1,2,2,2010,2010
`,
		),
	];
	const inspected = inspectDatasetFiles(files);
	const manifest = resolveDatasetManifest(inspected);
	return assembleBaseNetwork({ files, manifest });
}

function assertTripletClose(actual: readonly number[], expected: readonly number[], epsilon = 1e-6): void {
	assert.equal(actual.length, expected.length);
	for (let index = 0; index < actual.length; index += 1) {
		assert.ok(Math.abs(actual[index] - expected[index]) <= epsilon);
	}
}

test('curve geometry CPU sampling preserves endpoints and produces dense vec4 positions', () => {
	const prepared = prepareDataset(buildBaseNetwork());
	const staticTown = computeStaticTownPrecomputeCpu(toStaticTownInput(prepared), {
		sectorCount: 4,
		neighborLimit: 1,
	});
	const curvePrecompute = prepareCurvePrecompute(prepared, staticTown);
	const geometryInput = prepareCurveGeometryInput(curvePrecompute, {
		year: 2010,
		pointsPerCurve: 2,
		curvePosition: 'above',
		coefficient: 1,
	});
	const geometry = computeCurveVertexBufferCpu(geometryInput);

	assert.equal(geometry.curveCount, 1);
	assert.equal(geometry.pointsPerCurve, 2);
	assert.equal(geometry.positions.length, 12);
	assert.equal(geometry.positions[3], 1);
	assert.equal(geometry.positions[7], 1);
	assert.equal(geometry.positions[11], 1);
	assert.deepEqual(Array.from(geometry.positions.slice(0, 4)), Array.from(staticTown.curveControlPointsEcef.slice(0, 4)));
	assert.deepEqual(Array.from(geometry.positions.slice(8, 12)), Array.from(staticTown.curveControlPointsEcef.slice(12, 16)));
});

test('final curve CPU emission applies the projection mix once', () => {
	const prepared = prepareDataset(buildBaseNetwork());
	const staticTown = computeStaticTownPrecomputeCpu(toStaticTownInput(prepared), {
		sectorCount: 4,
		neighborLimit: 1,
	});
	const curvePrecompute = prepareCurvePrecompute(prepared, staticTown);
	const geometryInput = prepareCurveGeometryInput(curvePrecompute, {
		year: 2010,
		pointsPerCurve: 2,
		curvePosition: 'above',
		coefficient: 1,
	});
	const geometry = computeCurveVertexBufferCpu(geometryInput);
	const finalGeometry = computeFinalCurveVertexBufferCpu(geometryInput, {
		start: 'none',
		end: 'equirectangular',
		percent: 100,
	});

	assert.equal(finalGeometry.curveCount, 1);
	assert.equal(finalGeometry.pointsPerCurve, 2);
	assert.notDeepEqual(
		Array.from(finalGeometry.positions.slice(0, 4)),
		Array.from(staticTown.curveControlPointsEcef.slice(0, 4)),
	);
	assertTripletClose(
		Array.from(finalGeometry.positions.slice(0, 3)),
		Array.from(projectEcefPoint(geometry.positions[0], geometry.positions[1], geometry.positions[2], {
			start: 'none',
			end: 'equirectangular',
			percent: 100,
		})),
	);
});

test('final curve CPU emission follows the same projection mix convention as cones', () => {
	const prepared = prepareDataset(buildBaseNetwork());
	const staticTown = computeStaticTownPrecomputeCpu(toStaticTownInput(prepared), {
		sectorCount: 4,
		neighborLimit: 1,
	});
	const curvePrecompute = prepareCurvePrecompute(prepared, staticTown);
	const geometryInput = prepareCurveGeometryInput(curvePrecompute, {
		year: 2010,
		pointsPerCurve: 2,
		curvePosition: 'above',
		coefficient: 1,
	});
	const geometry = computeCurveVertexBufferCpu(geometryInput);
	const finalGeometry = computeFinalCurveVertexBufferCpu(geometryInput, {
		start: 'none',
		end: 'equirectangular',
		percent: 50,
	});

	assert.equal(finalGeometry.curveCount, 1);
	assert.equal(finalGeometry.pointsPerCurve, 2);
	assertTripletClose(
		Array.from(finalGeometry.positions.slice(0, 3)),
		Array.from(projectEcefPoint(geometry.positions[0], geometry.positions[1], geometry.positions[2], {
			start: 'none',
			end: 'equirectangular',
			percent: 50,
		})),
	);
	assertTripletClose(
		Array.from(finalGeometry.positions.slice(4, 7)),
		Array.from(projectEcefPoint(geometry.positions[4], geometry.positions[5], geometry.positions[6], {
			start: 'none',
			end: 'equirectangular',
			percent: 50,
		})),
	);
});
