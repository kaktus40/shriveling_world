import type { CountryRenderPreGeometry } from '$lib/domain/geojson';
import { computeFinalCountriesCpu } from '$lib/domain/precompute/cpu';
import type { CountryComputeKernel } from './compute-backend';
import type { ProjectionSettings } from '$lib/application/app/projection';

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
			datasetKey: 'parity-test',
			projectionStart: 'none',
			projectionEnd: 'none',
			projectionPercent: 0,
			projectionStartSettings: PARITY_DEFAULT_SETTINGS,
			projectionEndSettings: PARITY_DEFAULT_SETTINGS,
			extrusionPercent: 50,
		});
		phases.dispatchDone = 'yes';

		let gpuPositions: Float32Array;
		if (result.kind === 'native') {
			// WebGPU: read back the storage buffer
			const storage = (kernel as unknown as { getEngine: () => { _dummyReadStorageBuffer?: (buf: unknown) => Float32Array } }).getEngine();
			void storage;
			// For WebGPU native path, the parity proof reads back via the outputStorage.
			// The kernel interface doesn't expose the storage buffer, so we handle this per-profile.
			throw new Error('Native path requires profile-specific readback — use runWebGpuCountryParityProof instead');
		} else {
			gpuPositions = result.positions;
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
			'parity-test',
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
