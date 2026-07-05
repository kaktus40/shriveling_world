import type { CountryRayCastParityResult } from './country-ray-cast-parity-proof';
import { makeCountryRayCastParityScenario, runCountryRayCastParityProof } from './country-ray-cast-parity-proof';
import { WebGl2CountryRayCastBackend } from './webgl2-country-ray-cast';

export async function runWebGl2CountryRayCastParityProof(canvas: HTMLCanvasElement): Promise<CountryRayCastParityResult> {
	const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
	if (!gl) {
		return { success: false, totalGpuValues: 0, totalCpuValues: 0, mismatchedValues: 0, maxDelta: 0, error: 'WebGL2 not available' };
	}
	const backend = new WebGl2CountryRayCastBackend({} as never, gl);
	return runCountryRayCastParityProof(backend, makeCountryRayCastParityScenario());
}
