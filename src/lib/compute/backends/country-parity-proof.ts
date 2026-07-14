import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { computeFinalCountriesCpu } from '$lib/domain/precompute';
import type { CountryComputeKernel } from './compute-backend';
import type { ProjectionSettings } from '$lib/application/app/projection';
import { readBackWebGl2Float32Buffer } from '$lib/compute/webgl2/pass-utils';
import { type WebGpuCountryContext } from './webgpu-backend';
import { WebGl2ComputeBackend, type WebGl2CountryContext } from './webgl2-backend';

export interface CountryParityResult {
	readonly success: boolean;
	readonly totalGpuVertices: number;
	readonly totalCpuVertices: number;
	readonly mismatchedVertices: number;
	readonly firstMismatch?: { index: number; gpu: number; cpu: number };
	readonly maxDelta: number;
	readonly error?: string;
	readonly phases?: Record<string, number | string>;
}

export function makeParityTestCountries(): CountryRenderPreGeometry[] {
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

const PARITY_DEFAULT_SETTINGS: ProjectionSettings = {
	globeRadius: 1,
	referenceLongitudeRadians: 0,
	referenceLatitudeRadians: 0,
	referenceHeightMeters: 0,
	standardParallel1Radians: 0,
	standardParallel2Radians: 0,
	zCoefficient: 1,
};

const PARITY_TOLERANCE = 0.001;

export async function runCountryParityProof(
	kernel: CountryComputeKernel,
): Promise<CountryParityResult> {
	const phases: Record<string, number | string> = {};

	try {
		const countries = makeParityTestCountries();

		const context = kernel.prepare(countries);
		if (!context) {
			return { success: false, totalGpuVertices: 0, totalCpuVertices: 0, mismatchedVertices: 0, maxDelta: 0, error: 'prepare returned null', phases };
		}
		phases.contextPrepared = 'yes';

		const result = await kernel.dispatch(context, {
			countryGeometries: countries,
			projectionStart: 'none',
			projectionEnd: 'none',
			projectionPercent: 0,
			projectionStartSettings: PARITY_DEFAULT_SETTINGS,
			projectionEndSettings: PARITY_DEFAULT_SETTINGS,
			extrusionPercent: 50,
		});
		phases.dispatchDone = 'yes';

		if (result.kind !== 'native') {
			throw new Error('Final-country dispatch must return a native buffer');
		}

		let gpuPositions: Float32Array;
		if (kernel.profile === 'webgpu') {
			const gpuContext = context as WebGpuCountryContext;
			const floatCount = context.vertexCount * 3;
			const readView = new Float32Array(floatCount);
			const readResult = await gpuContext.resources.outputStorage.read(0, undefined, readView, true);
			gpuPositions = new Float32Array(readResult.buffer, readResult.byteOffset, floatCount);
		} else {
			const glContext = context as WebGl2CountryContext;
			const gl = (kernel as WebGl2ComputeBackend).getGl();
			gpuPositions = readBackWebGl2Float32Buffer(gl, gl.ARRAY_BUFFER, glContext.resources.outputBuffer, context.vertexCount * 3);
		}
		phases.readbackDone = 'yes';

		const cpuFinal = computeFinalCountriesCpu(
			countries,
			'none',
			'none',
			0,
			PARITY_DEFAULT_SETTINGS,
			PARITY_DEFAULT_SETTINGS,
			50,
		);
		phases.cpuDone = 'yes';

		const comparison = compareGpuVsCpu(gpuPositions, cpuFinal.countryVertexPositions);

		kernel.dispose(context);

		return { ...comparison, phases };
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

export function compareGpuVsCpu(gpuPositions: Float32Array, cpuPositions: Float32Array): Omit<CountryParityResult, 'phases' | 'error'> {
	let mismatchedVertices = 0;
	let maxDelta = 0;
	let firstMismatch: { index: number; gpu: number; cpu: number } | undefined;

	for (let i = 0; i < gpuPositions.length; i++) {
		const delta = Math.abs(gpuPositions[i] - cpuPositions[i]);
		if (delta > maxDelta) maxDelta = delta;
		if (delta > PARITY_TOLERANCE) {
			if (mismatchedVertices === 0) {
				firstMismatch = { index: i, gpu: gpuPositions[i], cpu: cpuPositions[i] };
			}
			mismatchedVertices++;
		}
	}

	return {
		success: mismatchedVertices === 0,
		totalGpuVertices: gpuPositions.length,
		totalCpuVertices: cpuPositions.length,
		mismatchedVertices,
		firstMismatch,
		maxDelta,
	};
}
