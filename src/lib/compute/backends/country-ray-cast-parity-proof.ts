import { buildNVectorBuffer } from '$lib/domain/geojson/geometry';
import type { CountryContour, LonLatRadians } from '$lib/domain/geojson/types';
import { pointInRing } from '$lib/domain/geojson/geometry';
import { computeTpaysCpu, type TpaysCpuInput } from '$lib/domain/precompute/cpu/country-ray-cast';

const DEG = Math.PI / 180;

export interface CountryRayCastParityResult {
	readonly success: boolean;
	readonly totalGpuValues: number;
	readonly totalCpuValues: number;
	readonly mismatchedValues: number;
	readonly firstMismatch?: { index: number; gpu: number; cpu: number };
	readonly maxDelta: number;
	readonly error?: string;
	readonly phases?: Record<string, number | string>;
}

export interface CountryRayCastGpuPayload {
	readonly cityData: Float32Array;
	readonly contourMeta: Float32Array;
	readonly contourNVectorBuffer: Float32Array;
	readonly rayCount: number;
}

export interface CountryRayCastDispatchInput extends TpaysCpuInput {
	readonly cityData?: Float32Array;
	readonly contourMeta?: Float32Array;
}

export interface CountryRayCastKernel<TContext> {
	readonly profile: 'webgl2' | 'webgpu';
	prepare(input: TpaysCpuInput): TContext | null;
	dispatch(context: TContext, input: TpaysCpuInput): Promise<Float32Array>;
	dispose(context: TContext): void;
}

export function buildCountryRayCastGpuPayload(input: TpaysCpuInput): CountryRayCastGpuPayload {
	const { cityLonLatRadians, cityCount, contours, countryContourOffsets, countryContourSizes, countryContourNVectorBuffer, azimuthSampleCount } = input;
	const cityData = new Float32Array(cityCount * 4);
	const contourMeta = new Float32Array(contours.length * 4);

	for (let contourIndex = 0; contourIndex < contours.length; contourIndex += 1) {
		const metaOffset = contourIndex * 4;
		contourMeta[metaOffset] = countryContourOffsets[contourIndex] ?? -1;
		contourMeta[metaOffset + 1] = countryContourSizes[contourIndex] ?? 0;
	}

	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const lon = cityLonLatRadians[cityIndex * 2] ?? 0;
		const lat = cityLonLatRadians[cityIndex * 2 + 1] ?? 0;
		let contourIndex = -1;
		const cityPoint: LonLatRadians = [lon, lat];
		for (let idx = 0; idx < contours.length; idx += 1) {
			const ring = contours[idx]?.ring;
			if (ring && pointInRing(cityPoint, ring)) {
				contourIndex = idx;
				break;
			}
		}
		const dataOffset = cityIndex * 4;
		cityData[dataOffset] = lon;
		cityData[dataOffset + 1] = lat;
		cityData[dataOffset + 2] = contourIndex;
	}

	return {
		cityData,
		contourMeta,
		contourNVectorBuffer: input.countryContourNVectorBuffer,
		rayCount: cityCount * azimuthSampleCount,
	};
}

export function makeCountryRayCastParityScenario(): TpaysCpuInput {
	const ring: LonLatRadians[] = [
		[-10 * DEG, -10 * DEG],
		[10 * DEG, -10 * DEG],
		[10 * DEG, 10 * DEG],
		[-10 * DEG, 10 * DEG],
	];
	const contours: CountryContour[] = [
		{
			featureIndex: 0,
			contourIndex: 0,
			properties: { name: 'ParityCountry' },
			ring,
		},
	];

	return {
		cityLonLatRadians: new Float32Array([0, 0]),
		cityCount: 1,
		contours,
		countryContourNVectorBuffer: buildNVectorBuffer(ring),
		countryContourOffsets: new Int32Array([0]),
		countryContourSizes: new Int32Array([4]),
		azimuthSampleCount: 4,
	};
}

export function compareTpays(gpuTpays: Float32Array, cpuTpays: Float32Array): Omit<CountryRayCastParityResult, 'phases' | 'error'> {
	let mismatchedValues = 0;
	let maxDelta = 0;
	let firstMismatch: { index: number; gpu: number; cpu: number } | undefined;

	const count = Math.max(gpuTpays.length, cpuTpays.length);
	for (let index = 0; index < count; index += 1) {
		const gpu = gpuTpays[index] ?? Number.NaN;
		const cpu = cpuTpays[index] ?? Number.NaN;
		const delta = Math.abs(gpu - cpu);
		if (Number.isFinite(delta) && delta > maxDelta) {
			maxDelta = delta;
		}
		if (!Number.isFinite(delta) || delta > 5) {
			if (mismatchedValues === 0) {
				firstMismatch = { index, gpu, cpu };
			}
			mismatchedValues += 1;
		}
	}

	return {
		success: mismatchedValues === 0,
		totalGpuValues: gpuTpays.length,
		totalCpuValues: cpuTpays.length,
		mismatchedValues,
		firstMismatch,
		maxDelta,
	};
}

export async function runCountryRayCastParityProof<TContext>(
	kernel: CountryRayCastKernel<TContext>,
	input: TpaysCpuInput,
): Promise<CountryRayCastParityResult> {
	const phases: Record<string, number | string> = {};

	try {
		const context = kernel.prepare(input);
		if (!context) {
			return { success: false, totalGpuValues: 0, totalCpuValues: 0, mismatchedValues: 0, maxDelta: 0, error: 'prepare returned null', phases };
		}
		phases.contextPrepared = 'yes';

		const gpuTpays = await kernel.dispatch(context, input);
		phases.dispatchDone = 'yes';

		const cpuTpays = computeTpaysCpu(input);
		phases.cpuDone = 'yes';

		kernel.dispose(context);

		return { ...compareTpays(gpuTpays, cpuTpays), phases };
	} catch (error) {
		return {
			success: false,
			totalGpuValues: 0,
			totalCpuValues: 0,
			mismatchedValues: 0,
			maxDelta: 0,
			error: error instanceof Error ? error.message : String(error),
			phases,
		};
	}
}
