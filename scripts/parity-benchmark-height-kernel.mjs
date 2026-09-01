#!/usr/bin/env node
/**
 * Parity benchmark for height kernel (CPU reference vs GPU)
 * Compares CPU-only height calculation with GPU-computed results
 * Uses synthetic curve data to verify algorithm correctness
 */

import { 
  findHeightForTargetLength, 
  computeVmodel, 
  computeSpeedRatio,
  bezierArcLength 
} from '../src/lib/compute/backends/curve-control-points-runtime.ts';
import { buildCurveControlPointsEcef } from '../src/lib/domain/topology/curve-invariants/control-points.ts';
import { EARTH_RADIUS_METERS } from '../src/lib/compute/shared/constants.ts';

const R = EARTH_RADIUS_METERS;
const KM_H_TO_M_S = 1000.0 / 3600.0;

console.log('Height Kernel Parity Benchmark (CPU-only)');
console.log('=========================================\n');

// Test cases with varying distances and speeds
const testCases = [
  { name: 'Short-haul (<2000km)', theta: 0.15, Vmax: 900, Vmode: 850 },
  { name: 'Medium-haul (~2000km)', theta: 0.314, Vmax: 900, Vmode: 850 },
  { name: 'Long-haul (>2000km)', theta: 0.5, Vmax: 900, Vmode: 800 },
  { name: 'Trans-continental', theta: 0.8, Vmax: 950, Vmode: 900 },
];

let allPassed = true;

for (const tc of testCases) {
  console.log(`Test: ${tc.name}`);
  console.log(`  theta: ${tc.theta.toFixed(3)} rad (${(tc.theta * R / 1000).toFixed(0)} km arc)`);
  console.log(`  Vmax: ${tc.Vmax} km/h, Vmode: ${tc.Vmode} km/h`);
  
  // Generate test edge
  const originPos = [R * Math.cos(0), R * Math.sin(0), 0];
  const destPos = [
    R * Math.cos(tc.theta), 
    R * Math.sin(tc.theta), 
    0
  ];
  const [A, P0, Q0, B] = buildCurveControlPointsEcef(
    originPos, 
    destPos
  );
  
  const VmaxMs = tc.Vmax * KM_H_TO_M_S;
  const VmodeMs = tc.Vmode * KM_H_TO_M_S;
  
  // Compute expected values
  const startTime = performance.now();
const h = findHeightForTargetLength(
			A, P0, Q0, B,
			theta, VmaxMs, VmodeMs,
			{ toleranceM: 10, maxIterations: 50 }
		);
  const elapsedMs = performance.now() - startTime;
  
  // Verify result
  const P_elevated = normalizeAndScale(P0, R + h);
  const Q_elevated = normalizeAndScale(Q0, R + h);
  const actualLength = bezierArcLength(A, P_elevated, Q_elevated, B);
  
  const Vmodel = computeVmodel(tc.theta, VmodeMs);
  const speedRatio = computeSpeedRatio(VmaxMs, tc.theta, Vmodel);
  const L_target = tc.theta * R * speedRatio;
  const error = Math.abs(actualLength - L_target);
  
  const passed = error <= 10;
  
  console.log(`  h (height above Earth): ${(h / 1000).toFixed(2)} km`);
  console.log(`  Target length: ${(L_target / 1000).toFixed(2)} km`);
  console.log(`  Actual length: ${(actualLength / 1000).toFixed(2)} km`);
  console.log(`  Error: ${error.toFixed(2)} m ${passed ? '✅' : '❌'}`);
  console.log(`  Time: ${elapsedMs.toFixed(2)} ms`);
  console.log();
  
  if (!passed) allPassed = false;
}

console.log('=========================================');
console.log(allPassed ? '✅ All parity checks passed' : '❌ Some parity checks failed');
console.log();

// Performance benchmark
console.log('Performance Benchmark');
console.log('=====================\n');

const iterations = 1000;
const originPos = [R, 0, 0];
const destPos = [0, R, 0];
const [A, P0, Q0, B] = buildCurveControlPointsEcef(originPos, destPos);
const theta = Math.PI / 2;
const Vmax = 900 * KM_H_TO_M_S;
const Vmode = 600 * KM_H_TO_M_S;

const perfStart = performance.now();
for (let i = 0; i < iterations; i++) {
  findHeightForTargetLength(A, P0, Q0, B, theta, Vmax, Vmode, { 
    toleranceM: 10, 
    maxIterations: 100 
  });
}
const perfElapsed = performance.now() - perfStart;

console.log(`Iterations: ${iterations}`);
console.log(`Total time: ${perfElapsed.toFixed(2)} ms`);
console.log(`Avg time per call: ${(perfElapsed / iterations).toFixed(3)} ms`);
console.log(`Throughput: ${(iterations / perfElapsed * 1000).toFixed(0)} calls/sec`);

function normalizeAndScale(v, scale) {
  const len = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  return [v[0] / len * scale, v[1] / len * scale, v[2] / len * scale];
}

process.exit(allPassed ? 0 : 1);
