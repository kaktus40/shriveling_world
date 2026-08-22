import { describe, it, expect, vi } from 'vitest';
import { createLayerRuntime, buildLayerDescriptors, applyReplayBoundary, type LayerBuildContext } from '$lib/shrivelingCore/internal/layers/controllers';
import type { ComputeReplayBoundary } from '$lib/compute/core';

describe('createLayerRuntime', () => {
	it('creates country, cone and curve controllers', () => {
		const context: LayerBuildContext = {
			scene: {} as any,
			dataset: {
				cities: [],
				edges: [],
				yearValues: [2020],
				countryGeometries: [],
				countryGeojson: { type: 'FeatureCollection', features: [] },
				countryContourBuffer: new Float32Array(),
				countryContourNVectorBuffer: new Float32Array(),
				countryContourOffsets: new Int32Array(),
				countryContourSizes: new Int32Array(),
				cityContourIndexes: new Int32Array(),
				appDatasetKey: 'test',
				countryCount: 0,
			} as any,
			projectionStart: 'none',
			projectionEnd: 'none',
			projectionPercent: 100,
			projectionStartSettings: {} as any,
			projectionEndSettings: {} as any,
			countrySettings: { interiorPointSpacingDegrees: 3, contourMaxSegmentDegrees: 5 },
			countryExtrusionPercent: 5,
			countryMaterialOpacity: 100,
			citySettings: { visible: true } as any,
			curveSettings: { pointsPerCurve: 50, tubeRadius: 0.008, visible: true, opacity: 0.3, color: [0, 0, 1] } as any,
			coneSettings: {
				angularPrecisionDeg: 15,
				sectorCount: 36,
				neighborLimit: 100,
				restrictionMode: 'country-and-cones',
				coneLengthMeters: 2090.855,
				visible: true,
			},
			coneGpuEngine: null,
			curveKernel: null,
		};

		const state = createLayerRuntime(context);
		expect(state.controllers.country).toBeTruthy();
		expect(state.controllers.cone).toBeTruthy();
		expect(state.controllers.curve).toBeTruthy();
		expect(state.ready).toBe(false);
	});
});

describe('buildLayerDescriptors', () => {
	it('builds valid descriptors for all layers', () => {
		const context: LayerBuildContext = {
			scene: {} as any,
			dataset: {
				cities: [],
				edges: [],
				yearValues: [2020],
				countryGeometries: [],
				countryGeojson: { type: 'FeatureCollection', features: [] },
				countryContourBuffer: new Float32Array(),
				countryContourNVectorBuffer: new Float32Array(),
				countryContourOffsets: new Int32Array(),
				countryContourSizes: new Int32Array(),
				cityContourIndexes: new Int32Array(),
				appDatasetKey: 'test',
				countryCount: 0,
			} as any,
			projectionStart: 'none',
			projectionEnd: 'none',
			projectionPercent: 100,
			projectionStartSettings: {} as any,
			projectionEndSettings: {} as any,
			countrySettings: { interiorPointSpacingDegrees: 3, contourMaxSegmentDegrees: 5 },
			countryExtrusionPercent: 5,
			countryMaterialOpacity: 100,
			citySettings: { visible: true } as any,
			curveSettings: { pointsPerCurve: 50, tubeRadius: 0.008, visible: true, opacity: 0.3, color: [0, 0, 1] } as any,
			coneSettings: {
				angularPrecisionDeg: 15,
				sectorCount: 36,
				neighborLimit: 100,
				restrictionMode: 'country-and-cones',
				coneLengthMeters: 2090.855,
				visible: true,
			},
			coneGpuEngine: null,
			curveKernel: null,
		};

		const descriptors = buildLayerDescriptors(context, 2020);
		expect(descriptors.country.year).toBeUndefined();
		expect(descriptors.cone.year).toBe(2020);
		expect(descriptors.curve.year).toBe(2020);
	});
});

describe('applyReplayBoundary', () => {
	it('calls dispose on ingestion stage', async () => {
		const country = { dispose: vi.fn() };
		const cone = { dispose: vi.fn() };
		const curve = { dispose: vi.fn() };
		const state = {
			controllers: { country: country as any, cone: cone as any, curve: curve as any },
			ready: true,
		};
		const descriptors = {
			country: {} as any,
			cone: {} as any,
			curve: {} as any,
		};
		const boundary = { stage: 'ingestion', reason: 'dataset' } as ComputeReplayBoundary;

		await applyReplayBoundary(state, boundary, descriptors);
		expect(country.dispose).toHaveBeenCalled();
		expect(cone.dispose).toHaveBeenCalled();
		expect(curve.dispose).toHaveBeenCalled();
	});

	it('calls replay with topology on static-town stage', async () => {
		const country = { replay: vi.fn() };
		const cone = { replay: vi.fn() };
		const curve = { replay: vi.fn() };
		const state = {
			controllers: { country: country as any, cone: cone as any, curve: curve as any },
			ready: true,
		};
		const descriptors = {
			country: { projectionStart: 'none' } as any,
			cone: { year: 2020 } as any,
			curve: { year: 2020 } as any,
		};
		const boundary = { stage: 'static-town-precompute', reason: 'neighbor-limit' } as ComputeReplayBoundary;

		await applyReplayBoundary(state, boundary, descriptors);
		expect(cone.replay).toHaveBeenCalledWith(descriptors.cone, 'topology');
		expect(curve.replay).toHaveBeenCalledWith(descriptors.curve, 'topology');
		expect(country.replay).toHaveBeenCalledWith(descriptors.country, 'topology');
	});
});
