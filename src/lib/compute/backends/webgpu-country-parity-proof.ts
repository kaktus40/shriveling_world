import { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { WebGpuComputeBackend, type WebGpuCountryContext } from './webgpu-backend';
import { makeParityTestCountries, compareGpuVsCpu, type CountryParityResult } from './country-parity-proof';

import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

export type { CountryParityResult as WebGpuCountryParityResult } from './country-parity-proof';

export async function runWebGpuCountryParityProof(canvas: HTMLCanvasElement): Promise<CountryParityResult> {
	const phases: Record<string, number | string> = {};
	let engine: WebGPUEngine | null = null;

	try {
		engine = new WebGPUEngine(canvas, { antialias: true });
		await engine.initAsync();
		phases.engineInit = 'yes';

		const kernel = new WebGpuComputeBackend(engine);
		const countries = makeParityTestCountries();

		const context = kernel.prepare(countries);
		if (!context) {
			return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: 'prepare returned null', phases };
		}
		phases.contextPrepared = 'yes';

		await kernel.dispatch(context, {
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

		// Read back from the native storage buffer (WebGPU-specific)
		const gpuContext = context as WebGpuCountryContext;
		const floatCount = context.vertexCount * 3;
		const readView = new Float32Array(floatCount);
		const readResult = await gpuContext.resources.outputStorage.read(0, undefined, readView, true);
		const gpuPositions = new Float32Array(readResult.buffer, readResult.byteOffset, floatCount);
		phases.readbackDone = 'yes';

		const { computeFinalCountriesCpu } = await import('$lib/domain/precompute/cpu');
		const cpuFinal = computeFinalCountriesCpu(
			countries, 'none', 'none', 0,
			{ globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
			{ globeRadius: 1, referenceLongitudeRadians: 0, referenceLatitudeRadians: 0, referenceHeightMeters: 0, standardParallel1Radians: 0, standardParallel2Radians: 0, zCoefficient: 1 },
			50, 'parity-test',
		);

		kernel.dispose(context);
		engine.dispose();
		engine = null;

		return { ...compareGpuVsCpu(gpuPositions, cpuFinal.countryVertexPositions), phases };
	} catch (error) {
		try { engine?.dispose(); } catch { /* ignore */ }
		return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: error instanceof Error ? error.message : String(error), phases };
	}
}
