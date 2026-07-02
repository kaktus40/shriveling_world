import { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { computeFinalCountriesCpu } from '$lib/domain/precompute/cpu';
import { WebGpuComputeBackend } from './webgpu-backend';
import {
	prepareWebGpuFinalCountriesContext,
	disposeWebGpuFinalCountriesContext,
	runWebGpuFinalCountriesPass,
} from '$lib/compute/webgpu/passes/final-countries';

import '@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader';

export interface WebGpuCountryParityResult {
	readonly success: boolean;
	readonly totalGpuVertices: number;
	readonly totalCpuVertices: number;
	readonly mismatchedVertices: number;
	readonly firstMismatch?: { index: number; gpu: number; cpu: number };
	readonly maxDelta: number;
	readonly gpuPositions?: number[];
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

export async function runWebGpuCountryParityProof(
	canvas: HTMLCanvasElement,
): Promise<WebGpuCountryParityResult> {
	const phases: Record<string, number | string> = {};
	let engine: WebGPUEngine | null = null;

	try {
		engine = new WebGPUEngine(canvas, { antialias: true });
		phases.engineCreated = 'yes';
		await engine.initAsync();
		phases.engineInit = 'yes';

		const backend = new WebGpuComputeBackend(engine);
		phases.backendCreated = 'yes';

		const countries = makeTestCountries();

		const context = prepareWebGpuFinalCountriesContext(backend, countries);
		if (!context) {
			return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: 'prepareWebGpuFinalCountriesContext returned null', phases };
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

		const result = await runWebGpuFinalCountriesPass(context, {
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

		const outputStorage = context.outputStorage;
		const floatCount = context.vertexCount * 3;
		const readView = new Float32Array(floatCount);
		const readResult = await outputStorage.read(0, undefined, readView, true);
		const gpuPositions = new Float32Array(readResult.buffer, readResult.byteOffset, floatCount);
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

		disposeWebGpuFinalCountriesContext(context);
		engine.dispose();
		engine = null;

		return {
			success: mismatchedVertices === 0,
			totalGpuVertices: gpuPositions.length,
			totalCpuVertices: cpuPositions.length,
			mismatchedVertices,
			firstMismatch,
			maxDelta,
			gpuPositions: Array.from(gpuPositions),
			phases,
		};
	} catch (error) {
		try { engine?.dispose(); } catch { /* ignore */ }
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
