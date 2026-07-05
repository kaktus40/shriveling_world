import { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { CountryRayCastParityResult } from './country-ray-cast-parity-proof';
import { makeCountryRayCastParityScenario, runCountryRayCastParityProof } from './country-ray-cast-parity-proof';
import { WebGpuCountryRayCastBackend } from './webgpu-country-ray-cast';

import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

export async function runWebGpuCountryRayCastParityProof(canvas: HTMLCanvasElement): Promise<CountryRayCastParityResult> {
	const engine = new WebGPUEngine(canvas, { antialias: false });
	await engine.initAsync();
	const backend = new WebGpuCountryRayCastBackend(engine);
	try {
		return await runCountryRayCastParityProof(backend, makeCountryRayCastParityScenario());
	} finally {
		engine.dispose();
	}
}
