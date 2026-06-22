import assert from 'node:assert/strict';
import { test } from 'vitest';
import { prepareBoundaryPrecompute } from '../../../src/lib/domain/geojson';
import { computeFinalCountryPrecomputeCpu } from '../../../src/lib/domain/precompute';
import { DEFAULT_PROJECTION_SETTINGS, projectGeographicPoint } from '../../../src/lib/shared/math';

const EPSILON = 1e-6;

function assertClose(actual: number, expected: number, epsilon = EPSILON): void {
	assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${actual} to be close to ${expected}`);
}

test('final country CPU projection preserves extruded topology and projects vertices once', () => {
	const boundary = prepareBoundaryPrecompute(
		{
			type: 'FeatureCollection',
			features: [
				{
					type: 'Feature',
					properties: { name: 'square' },
					geometry: {
						type: 'Polygon',
						coordinates: [
							[
								[0, 0],
								[1, 0],
								[1, 1],
								[0, 1],
								[0, 0],
							],
						],
					},
				},
			],
		},
		[],
		{
			countryExtrusionHeightMeters: 250,
		},
	);

	assert.equal(boundary.countryGeometries.length, 1);

	const sourceGeometry = boundary.countryGeometries[0];
	assert.ok(sourceGeometry);
	assert.ok(sourceGeometry.bottomVertexCount > 0);

	const finalCountries = computeFinalCountryPrecomputeCpu(boundary, {
		start: 'equirectangular',
		end: 'equirectangular',
		percent: 100,
		settings: DEFAULT_PROJECTION_SETTINGS,
	});

	assert.equal(finalCountries.countryCount, 1);
	assert.equal(finalCountries.countryGeometries.length, 1);

	const projectedGeometry = finalCountries.countryGeometries[0];
	assert.ok(projectedGeometry);
	assert.equal(projectedGeometry.vertices.length, sourceGeometry.vertices.length);
	assert.deepEqual(Array.from(projectedGeometry.uvs), Array.from(sourceGeometry.uvs));
	assert.deepEqual(Array.from(projectedGeometry.indexes), Array.from(sourceGeometry.indexes));
	assert.equal(projectedGeometry.extruded.begin, sourceGeometry.extruded.begin);
	assert.equal(projectedGeometry.extruded.end, sourceGeometry.extruded.end);

	const bottomSource = sourceGeometry.vertices.slice(0, 3);
	const topSource = sourceGeometry.vertices.slice(sourceGeometry.bottomVertexCount * 3, sourceGeometry.bottomVertexCount * 3 + 3);
	const bottomProjected = projectedGeometry.vertices.slice(0, 3);
	const topProjected = projectedGeometry.vertices.slice(sourceGeometry.bottomVertexCount * 3, sourceGeometry.bottomVertexCount * 3 + 3);

	const expectedBottom = projectGeographicPoint(
		bottomSource[0],
		bottomSource[1],
		bottomSource[2],
		{
			start: 'equirectangular',
			end: 'equirectangular',
			percent: 100,
			settings: DEFAULT_PROJECTION_SETTINGS,
		},
	);
	const expectedTop = projectGeographicPoint(
		topSource[0],
		topSource[1],
		topSource[2],
		{
			start: 'equirectangular',
			end: 'equirectangular',
			percent: 100,
			settings: DEFAULT_PROJECTION_SETTINGS,
		},
	);

	assertClose(bottomProjected[0], expectedBottom[0]);
	assertClose(bottomProjected[1], expectedBottom[1]);
	assertClose(bottomProjected[2], expectedBottom[2]);
	assertClose(topProjected[0], expectedTop[0]);
	assertClose(topProjected[1], expectedTop[1]);
	assertClose(topProjected[2], expectedTop[2]);
	assertClose(bottomProjected[0], topProjected[0]);
	assertClose(bottomProjected[1], topProjected[1]);
	assert.ok(topProjected[2] > bottomProjected[2]);
});
