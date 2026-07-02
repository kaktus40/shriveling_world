import { WebGl2ComputeBackend } from './webgl2-backend';
import { makeParityTestCountries, compareGpuVsCpu, type CountryParityResult } from './country-parity-proof';

export type { CountryParityResult as WebGl2CountryParityResult } from './country-parity-proof';

export async function runWebGl2CountryParityProof(canvas: HTMLCanvasElement): Promise<CountryParityResult> {
	const phases: Record<string, number | string> = {};

	const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: true });
	if (!gl) {
		return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: 'WebGL2 not available', phases };
	}
	phases.glCreated = 'yes';

	try {
		const kernel = new WebGl2ComputeBackend(
			{ dispose() { /* no-op */ } } as unknown as import('@babylonjs/core/Engines/abstractEngine').AbstractEngine,
			gl,
		);

		const countries = makeParityTestCountries();

		const context = kernel.prepare(countries);
		if (!context) {
			return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: 'prepare returned null', phases };
		}
		phases.contextPrepared = 'yes';

		const result = await kernel.dispatch(context, {
			countryGeometries: countries,
			datasetKey: 'parity-test',
			projectionStart: 'none',
			projectionEnd: 'none',
			projectionPercent: 0,
			projectionStartSettings: { globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
			projectionEndSettings: { globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
			extrusionPercent: 50,
		});
		phases.dispatchDone = 'yes';

		const gpuPositions = result.kind === 'readback' ? result.positions : new Float32Array(0);
		phases.readbackDone = 'yes';

		const { computeFinalCountriesCpu } = await import('$lib/domain/precompute/cpu');
		const cpuFinal = computeFinalCountriesCpu(
			countries, 'none', 'none', 0,
			{ globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
			{ globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
			50, 'parity-test',
		);

		kernel.dispose(context);

		return { ...compareGpuVsCpu(gpuPositions, cpuFinal.countryVertexPositions), phases };
	} catch (error) {
		return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: error instanceof Error ? error.message : String(error), phases };
	}
}
