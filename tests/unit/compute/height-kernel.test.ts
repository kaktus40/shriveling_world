import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { bezierArcLength, findHeightForTargetLength, computeVmodel, computeSpeedRatio } from '$lib/compute/backends/curve-control-points-runtime';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared';
import { buildCurveControlPointsEcef } from '$lib/domain/topology/curve-invariants/control-points';

describe('height kernel', () => {
	// =====================================================================
	// Shader validation: verify the fused S2+S3 compute shader exists
	// and contains required algorithm components
	// =====================================================================
	it('has height-kernel shader file with required bindings and loop', () => {
		const __filename = fileURLToPath(import.meta.url);
		const __dirname = dirname(__filename);
		const shaderPath = resolve(__dirname, '../../../src/lib/compute/kernels/curve-control-points/height-kernel/webgpu.wgsl');
		expect(existsSync(shaderPath)).toBe(true);
		const source = readFileSync(shaderPath, 'utf-8');
		expect(source).toContain('fn main');
		expect(source).toContain('@workgroup_size(64, 1, 1)');
		expect(source).toContain('var<uniform> u_Vmax');
		expect(source).toContain('var<uniform> u_theta');
		expect(source).toContain('var<storage, read> vmodeBuffer');
		expect(source).toContain('var<storage, read_write> hBuffer');
		expect(source).toContain('for (var iter = 0; iter < MAX_ITER');
		expect(source).toContain('abs(L_next - L_target)');
		expect(source).toContain('P_dir = P0 / len_P0');
		expect(source).toContain('speedRatio = (Vmax * theta) / (2.0 * Vmodel)');
		expect(source).toContain('Vmodel = (R_M * theta * Vmode) / DISTANCE_THRESHOLD_M');
		expect(source).toContain('P_next = P_dir * (R_M + h_next)');
	});

	const R = EARTH_RADIUS_METERS;
	const KM_H_TO_M_S = 1000.0 / 3600.0; // Conversion factor km/h to m/s
	const DISTANCE_THRESHOLD_M = 2000000.0; // 2000 km in meters

	describe('computeVmodel', () => {
		it('uses scaled Vmode when distance <= 2000km', () => {
			const theta = 0.1; // ~637 km arc (radians)
			const Vmode = 800 * KM_H_TO_M_S; // 800 km/h in m/s
			const Vmodel = computeVmodel(theta, Vmode);
			// Formula: Vmodel = (R_M * θ * Vmode) / 2000km
			const expected = (R * theta * Vmode) / DISTANCE_THRESHOLD_M;
			expect(Vmodel).toBeCloseTo(expected, 5);
		});

		it('uses raw Vmode when distance > 2000km', () => {
			const theta = 0.4; // ~2548 km arc (radians)
			const Vmode = 900 * KM_H_TO_M_S; // 900 km/h in m/s
			const Vmodel = computeVmodel(theta, Vmode);
			expect(Vmodel).toBe(Vmode);
		});
	});

	describe('computeSpeedRatio', () => {
		it('calculates speedRatio from Vmax, theta, and Vmodel', () => {
			// All speeds in m/s (SI units)
			const Vmax = 900 * KM_H_TO_M_S; // ~250 m/s
			const theta = 0.2; // radians
			const Vmodel = 800 * KM_H_TO_M_S; // ~222 m/s
			const speedRatio = computeSpeedRatio(Vmax, theta, Vmodel);
			const expected = (Vmax * theta) / (2 * Vmodel);
			expect(speedRatio).toBeCloseTo(expected, 5);
		});
	});

	describe('bezierArcLength', () => {
		it('calculates arc length for control points on sphere surface', () => {
			// Simple case: A and B on sphere, P and Q on sphere surface
			const A = [R, 0, 0] as [number, number, number];
			const B = [0, R, 0] as [number, number, number];
			const P = [R * 0.9, R * 0.1, 0] as [number, number, number];
			const Q = [R * 0.1, R * 0.9, 0] as [number, number, number];
			
			const length = bezierArcLength(A, P, Q, B);
			expect(length).toBeGreaterThan(0);
			expect(length).toBeLessThan(Math.PI * R * 1.5); // Less than 1.5x quarter circumference
		});
	});

	describe('findHeightForTargetLength', () => {
		it('finds h that achieves target arc length', () => {
			// Setup: two cities on equator, 90 degrees apart
			const originPos: [number, number, number] = [R, 0, 0];
			const destPos: [number, number, number] = [0, R, 0];
			const [A, P0, Q0, B] = buildCurveControlPointsEcef(originPos, destPos);
			
			const theta = Math.PI / 2; // 90 degrees in radians
			// Vmode < Vmax to get speedRatio > 1 (need longer curve)
			const Vmax = 900 * KM_H_TO_M_S; // ~250 m/s
			const Vmode = 600 * KM_H_TO_M_S; // ~167 m/s (slower)
			
			const h = findHeightForTargetLength(
				A, P0, Q0, B,
				theta, Vmax, Vmode,
				{ toleranceM: 10, maxIterations: 50 }
			) as number;
			
			// Verify by computing actual arc length with found h
			const P_elevated = normalizeAndScale(P0, R + h);
			const Q_elevated = normalizeAndScale(Q0, R + h);
			const actualLength = bezierArcLength(A, P_elevated, Q_elevated, B);
			
			// Target: L_target = theta * R * speedRatio (dimensionless speedRatio)
			const VmodelCalc = computeVmodel(theta, 600 * KM_H_TO_M_S);
			const speedRatio = computeSpeedRatio(Vmax, theta, VmodelCalc);
			const L_target = theta * R * speedRatio;

			// Should be within tolerance (10 meters)
			expect(Math.abs(actualLength - L_target)).toBeLessThanOrEqual(10);
		});

	it('converges quickly with early exit', () => {
		const originPos: [number, number, number] = [R * 0.8, R * 0.6, 0];
		const destPos: [number, number, number] = [R * 0.3, R * 0.95, 0];
		const [A, P0, Q0, B] = buildCurveControlPointsEcef(originPos, destPos);
		
		// Need speedRatio > 1 for elevation to be needed
		// speedRatio = (Vmax * theta) / (2 * Vmodel)
		// With theta=1.0, Vmax=900, Vmodel=400: speedRatio = (250 * 1.0) / (2 * 111) = 1.12 > 1
		const result = findHeightForTargetLength(
			A, P0, Q0, B,
			1.0, // radians - larger angle for speedRatio > 1
			900 * KM_H_TO_M_S, // Vmax m/s
			400 * KM_H_TO_M_S, // Vmode m/s (slower than Vmax)
			{ toleranceM: 10, maxIterations: 100, returnIterations: true }
		) as { h: number; iterations: number };
		
		// Should converge in reasonable number of iterations
		expect(result.iterations).toBeLessThan(30);
	});

	it('returns h=0 when speedRatio <= 1 (no elevation needed)', () => {
		const originPos: [number, number, number] = [R, 0, 0];
		const destPos: [number, number, number] = [0, R, 0];
		const [A, P0, Q0, B] = buildCurveControlPointsEcef(originPos, destPos);
		
		// Small angle with Vmax not much larger than Vmode gives speedRatio < 1
		// theta=0.3, Vmax=800, Vmodel=500: speedRatio = (222 * 0.3) / (2 * 139) = 0.24 < 1
		const result = findHeightForTargetLength(
			A, P0, Q0, B,
			0.3, // small radians
			800 * KM_H_TO_M_S, // Vmax
			500 * KM_H_TO_M_S, // Vmode close to Vmax
			{ toleranceM: 10, maxIterations: 100, returnIterations: true }
		) as { h: number; iterations: number };
		
		// Should return immediately with h=0
		expect(result.h).toBe(0);
		expect(result.iterations).toBe(0);
	});
	});
});

function normalizeAndScale(v: number[], scale: number): [number, number, number] {
	const len = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
	return [v[0] / len * scale, v[1] / len * scale, v[2] / len * scale];
}
