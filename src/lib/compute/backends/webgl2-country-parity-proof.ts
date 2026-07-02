import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { computeFinalCountriesCpu } from '$lib/domain/precompute/cpu';
import { WebGl2ComputeBackend } from './webgl2-backend';
import {
	prepareWebGl2FinalCountriesContext,
	disposeWebGl2FinalCountriesContext,
	runWebGl2FinalCountriesPass,
} from '$lib/compute/webgl2/passes/final-countries';
import { readBackWebGl2Float32Buffer } from '$lib/compute/webgl2/pass-utils';

export interface WebGl2CountryParityResult {
	readonly success: boolean;
	readonly totalGpuVertices: number;
	readonly totalCpuVertices: number;
	readonly mismatchedVertices: number;
	readonly firstMismatch?: { index: number; gpu: number; cpu: number };
	readonly maxDelta: number;
	readonly error?: string;
	readonly phases?: Record<string, number | string>;
}

function makeTestCountries(): CountryRenderPreGeometry[] {
	return [
		{
			sourceFeatureId: 0,
			sourceContourId: 0,
			vertices: new Float32Array([
				0.1, 0.2, 0, 0.3, 0.4, 0, 0.5, 0.6, 0, 0.1, 0.2, 1,
				0.3, 0.4, 1, 0.5, 0.6, 1,
			]),
			uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 1]),
			indexes: new Uint32Array([0, 1, 2]),
			bottomVertexCount: 3,
			extruded: { begin: 0, end: 0 },
		},
		{
			sourceFeatureId: 1,
			sourceContourId: 0,
			vertices: new Float32Array([
				0.7, 0.8, 0, 0.9, 1.0, 0, 1.1, 1.2, 0,
				0.7, 0.8, 1, 0.9, 1.0, 1, 1.1, 1.2, 1,
			]),
			uvs: new Float32Array([0, 0, 1, 0, 0.5, 1, 0, 0, 1, 0, 0.5, 1]),
			indexes: new Uint32Array([0, 1, 2]),
			bottomVertexCount: 3,
			extruded: { begin: 0, end: 0 },
		},
	];
}

export async function runWebGl2CountryParityProof(
	canvas: HTMLCanvasElement,
): Promise<WebGl2CountryParityResult> {
	const phases: Record<string, number | string> = {};

	const gl = canvas.getContext('webgl2', {
		antialias: true,
		alpha: true,
		stencil: true,
		preserveDrawingBuffer: true,
	});
	if (!gl) {
		return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: 'WebGL2 not available', phases };
	}
	phases.glCreated = 'yes';

	try {
		const backend = new WebGl2ComputeBackend({ dispose(): void { /* no-op engine mock */ }, getCaps(): null { return null; } } as unknown as import('@babylonjs/core/Engines/abstractEngine').AbstractEngine, gl);
		phases.backendCreated = 'yes';

		const countries = makeTestCountries();

		const context = prepareWebGl2FinalCountriesContext(backend, countries);
		if (!context) {
			return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: 'prepareWebGl2FinalCountriesContext returned null', phases };
		}
		phases.contextPrepared = 'yes';

		const defaultSettings = {
			globeRadius: 1,
			referenceLongitudeRadians: 0,
			referenceLatitudeRadians: 0,
			referenceHeightMeters: 0,
			standardParallel1Radians: 0,
			standardParallel2Radians: 0,
			zCoefficient: 1,
		};

		const result = await runWebGl2FinalCountriesPass(context, {
			countryGeometries: countries,
			datasetKey: 'parity-test',
			projectionStart: 'none',
			projectionEnd: 'none',
			projectionPercent: 0,
			projectionStartSettings: defaultSettings,
			projectionEndSettings: defaultSettings,
			extrusionPercent: 50,
		});

		phases.computePassDone = 'yes';

		const floatCount = context.vertexCount * 3;
		const gpuPositions = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, context.outputBuffer, floatCount);
		phases.readbackDone = 'yes';

		const cpuFinal = computeFinalCountriesCpu(
			countries,
			'none',
			'none',
			0,
			defaultSettings,
			defaultSettings,
			50,
			'parity-test',
		);
		const cpuPositions = cpuFinal.countryVertexPositions;
		phases.cpuDone = 'yes';

		const totalVertices = gpuPositions.length;
		let mismatchedVertices = 0;
		let maxDelta = 0;
		let firstMismatch: { index: number; gpu: number; cpu: number } | undefined;
		const tolerance = 0.001;

		for (let i = 0; i < totalVertices; i++) {
			const delta = Math.abs(gpuPositions[i] - cpuPositions[i]);
			if (delta > maxDelta) {
				maxDelta = delta;
			}
			if (delta > tolerance) {
				if (mismatchedVertices === 0) {
					firstMismatch = { index: i, gpu: gpuPositions[i], cpu: cpuPositions[i] };
				}
				mismatchedVertices++;
			}
		}

		disposeWebGl2FinalCountriesContext(context);

		return {
			success: mismatchedVertices === 0,
			totalGpuVertices: gpuPositions.length,
			totalCpuVertices: cpuPositions.length,
			mismatchedVertices,
			firstMismatch,
			maxDelta,
			phases,
		};
	} catch (error) {
		return {
			success: false,
			totalGpuVertices: 0,
			totalCpuVertices: 0,
			mismatchedVertices: 0,
			maxDelta: 0,
			error: error instanceof Error ? error.message : String(error),
			phases,
		};
	}
}
