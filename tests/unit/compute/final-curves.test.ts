import { describe, expect, it } from 'vitest';
import finalCurvesWebGl2Source from '$lib/compute/kernels/final-curves/webgl2.vert?raw';
import finalCurvesWebGpuSource from '$lib/compute/kernels/final-curves/webgpu.wgsl?raw';
import { buildCurveUniformBlock } from '$lib/compute/shared/final-curve-geometry';
import { WebGpuCurveComputeBackend } from '$lib/compute/backends/curve-compute-backend';
import { ingestDataset, prepareDataset } from '$lib/domain/dataset';
import {
	clampPointsPerCurve,
	computeCurveOutputByteLength,
	curveTotalSamples,
} from '../../helpers/final-curve-geometry';
import { APP_DEFAULT_PROJECTION_SETTINGS } from '$lib/application/app';

describe('final-curves helpers', () => {
	it('clamps the user points-per-curve range and computes flat output sizes', () => {
		expect(clampPointsPerCurve(1)).toBe(5);
		expect(clampPointsPerCurve(42)).toBe(42);
		expect(clampPointsPerCurve(999)).toBe(360);
		expect(curveTotalSamples(12, 7)).toBe(84);
		expect(computeCurveOutputByteLength(12, 7)).toBe(12 * 7 * 4 * Float32Array.BYTES_PER_ELEMENT);
	});

	it('packs the shared projection block with roadAlpha in the curve uniform payload', () => {
		const uniforms = buildCurveUniformBlock({
			curveCount: 3,
			pointsPerCurve: 10,
			roadAlpha: Math.PI / 4,
			projectionStart: 'none',
			projectionEnd: 'Mercator',
			projectionPercent: 50,
			projectionStartSettings: APP_DEFAULT_PROJECTION_SETTINGS,
			projectionEndSettings: APP_DEFAULT_PROJECTION_SETTINGS,
		});

		expect(uniforms).toHaveLength(24);
		expect(uniforms[0]).toBe(30);
		expect(uniforms[1]).toBe(3);
		expect(uniforms[2]).toBe(10);
		expect(uniforms[3]).toBeCloseTo(Math.PI / 4, 6);
		expect(uniforms[4]).toBe(0);
		expect(uniforms[5]).toBe(2);
		expect(uniforms[6]).toBe(50);
	});
});

describe('final-curves kernels', () => {
	it('project and sample curves from static control points before Babylon extrudes the mesh', () => {
		expect(finalCurvesWebGpuSource).toContain('cubic_bezier');
		expect(finalCurvesWebGpuSource).toContain('ecef_to_geographic');
		expect(finalCurvesWebGpuSource).toContain('project_display');
		expect(finalCurvesWebGl2Source).toContain('cubicBezier');
		expect(finalCurvesWebGl2Source).toContain('ecef_to_geographic');
		expect(finalCurvesWebGl2Source).toContain('project_display');
	});

	it('keeps curve precompute storage compact at four control points per edge', () => {
		const prepared = prepareDataset(
			ingestDataset({
				datasetKey: 'final-curves-compactness-test',
				cities: [
					{ code: 'AAA', name: 'A', latitudeDegrees: 0, longitudeDegrees: 0, yearlyRoadAlphaDegrees: { 2024: 1 } },
					{ code: 'BBB', name: 'B', latitudeDegrees: 1, longitudeDegrees: 1, yearlyRoadAlphaDegrees: { 2024: 1 } },
				],
				edges: [{ originCode: 'AAA', destinationCode: 'BBB' }],
			}),
		);
		const backend = new WebGpuCurveComputeBackend({} as any);
		const context = backend.prepare({ ...prepared, scientificTimeline: { span: { begin: 2024, end: 2024 }, years: [2024], yearlyData: new Map(), diagnostics: [] } } as never, 2024);

		expect(context?.curveCount).toBe(1);
		expect(context?.curveControls).toHaveLength(16);
	});
});
