import { WebGl2ComputeBackend } from './webgl2-backend';
import { runCountryParityProof, type CountryParityResult } from './country-parity-proof';

export type { CountryParityResult as WebGl2CountryParityResult } from './country-parity-proof';

export async function runWebGl2CountryParityProof(canvas: HTMLCanvasElement): Promise<CountryParityResult> {
	const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: true });
	if (!gl) {
		return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: 'WebGL2 not available' };
	}

	try {
		const kernel = new WebGl2ComputeBackend(
			{ dispose() { /* no-op */ } } as unknown as import('@babylonjs/core/Engines/abstractEngine').AbstractEngine,
			gl,
		);
		return await runCountryParityProof(kernel);
	} catch (error) {
		return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: error instanceof Error ? error.message : String(error) };
	}
}
