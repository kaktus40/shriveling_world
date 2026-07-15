import {
	CITY_NED2ECEF_MATRIX_STRIDE,
	type ConeAlphaSampleBuffers,
	type DynamicTownPrecompute,
	type RawConePrecomputeOptions,
} from './types';

const TWO_PI = 2 * Math.PI;

export const RAW_CONE_RIM_ECEF_STRIDE = 4;

export function computeConeAlphaSamplesCpu(
	dynamicTown: DynamicTownPrecompute,
	options: Pick<RawConePrecomputeOptions, 'azimuthSampleCount' | 'attenuationRadians'>,
): ConeAlphaSampleBuffers {
	validateAlphaOptions(dynamicTown, options);
	const cityCount = dynamicTown.citiesDict.length / 2;
	const coneAlphaRadians = new Float32Array(cityCount * options.azimuthSampleCount);

	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		for (let sampleIndex = 0; sampleIndex < options.azimuthSampleCount; sampleIndex += 1) {
			const azimuthRadians = getRawConeAzimuthRadians(sampleIndex, options.azimuthSampleCount);
			const alphaOffset = cityIndex * options.azimuthSampleCount + sampleIndex;
			coneAlphaRadians[alphaOffset] = selectConeAlpha(dynamicTown, cityIndex, azimuthRadians, options);
		}
	}

	return { cityCount, azimuthSampleCount: options.azimuthSampleCount, coneAlphaRadians };
}

export function getRawConeAzimuthRadians(sampleIndex: number, azimuthSampleCount: number): number {
	if (!Number.isSafeInteger(sampleIndex) || sampleIndex < 0 || sampleIndex >= azimuthSampleCount) {
		throw new RangeError('sampleIndex must be a valid raw-cone azimuth sample index');
	}
	if (!Number.isSafeInteger(azimuthSampleCount) || azimuthSampleCount < 3) {
		throw new RangeError('azimuthSampleCount must be a safe integer greater than or equal to 3');
	}
	return (sampleIndex * TWO_PI) / azimuthSampleCount;
}

export function buildRawConeLocalNedDirection(
	azimuthRadians: number,
	alphaRadians: number,
	coneLengthMeters: number,
): readonly [northMeters: number, eastMeters: number, downMeters: number] {
	if (!Number.isFinite(azimuthRadians) || !Number.isFinite(alphaRadians) || !Number.isFinite(coneLengthMeters)) {
		throw new RangeError('azimuthRadians, alphaRadians, and coneLengthMeters must be finite');
	}
	if (coneLengthMeters <= 0) {
		throw new RangeError('coneLengthMeters must be strictly positive');
	}
	const horizontalLength = coneLengthMeters * Math.cos(alphaRadians);
	return [
		horizontalLength * Math.cos(azimuthRadians),
		horizontalLength * Math.sin(azimuthRadians),
		coneLengthMeters * Math.sin(alphaRadians),
	];
}

function selectConeAlpha(
	dynamicTown: DynamicTownPrecompute,
	cityIndex: number,
	azimuthRadians: number,
	options: Pick<RawConePrecomputeOptions, 'attenuationRadians'>,
): number {
	const roadAlpha = dynamicTown.roadAlpha;
	const attenuationRadians = options.attenuationRadians ?? 0.2617993878;

	const first = dynamicTown.citiesDict[cityIndex * 2];
	const last = dynamicTown.citiesDict[cityIndex * 2 + 1];
	if (first < 0 || last < first) {
		return roadAlpha;
	}
	let infAzimuth = azimuthRadians - TWO_PI;
	let infAlpha = roadAlpha;
	let supAzimuth = azimuthRadians + TWO_PI;
	let supAlpha = roadAlpha;
	let deltaInf = TWO_PI;
	let deltaSup = TWO_PI;

	for (let linkIndex = first; linkIndex <= last; linkIndex += 1) {
		const pairOffset = linkIndex * 2;
		const linkAzimuth = dynamicTown.cityLinks[pairOffset];
		const linkAlpha = dynamicTown.cityLinks[pairOffset + 1];
		const infDistance = positiveModulo(azimuthRadians - linkAzimuth, TWO_PI);
		if (infDistance < deltaInf) {
			deltaInf = infDistance;
			infAzimuth = azimuthRadians - infDistance;
			infAlpha = linkAlpha;
		}
		const supDistance = positiveModulo(linkAzimuth - azimuthRadians, TWO_PI);
		if (supDistance < deltaSup) {
			deltaSup = supDistance;
			supAzimuth = azimuthRadians + supDistance;
			supAlpha = linkAlpha;
		}
	}

	if (deltaInf > attenuationRadians) {
		infAzimuth = azimuthRadians - attenuationRadians;
		infAlpha = roadAlpha;
	}
	if (deltaSup > attenuationRadians) {
		supAzimuth = azimuthRadians + attenuationRadians;
		supAlpha = roadAlpha;
	}

	const t = Math.min(1, Math.max(0, (azimuthRadians - infAzimuth) / (supAzimuth - infAzimuth)));
	return infAlpha + smoothstep01(t) * (supAlpha - infAlpha);
}

function positiveModulo(value: number, modulus: number): number {
	return ((value % modulus) + modulus) % modulus;
}

function smoothstep01(t: number): number {
	return t * t * (3 - 2 * t);
}

function validateAlphaOptions(
	dynamicTown: DynamicTownPrecompute,
	options: Pick<RawConePrecomputeOptions, 'azimuthSampleCount' | 'attenuationRadians'>,
): void {
	if (!Number.isSafeInteger(options.azimuthSampleCount) || options.azimuthSampleCount < 3) {
		throw new RangeError('azimuthSampleCount must be a safe integer greater than or equal to 3');
	}
	const attenuationRadians = options.attenuationRadians ?? 0.2617993878;
	if (!Number.isFinite(attenuationRadians) || attenuationRadians <= 0 || attenuationRadians > TWO_PI) {
		throw new RangeError('attenuationRadians must belong to ]0, 2 PI] for cone interpolation');
	}
	const cityCount = dynamicTown.citiesDict.length / 2;
	if (
		dynamicTown.citiesDict.length !== cityCount * 2 ||
		dynamicTown.cityFastestTerrestrialAlphaRadians.length !== cityCount ||
		dynamicTown.cityLinks.length % 2 !== 0
	) {
		throw new RangeError('dynamic-town buffers are inconsistent');
	}
	const linkCount = dynamicTown.cityLinks.length / 2;
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const first = dynamicTown.citiesDict[cityIndex * 2];
		const last = dynamicTown.citiesDict[cityIndex * 2 + 1];
		if ((first === -1 && last === -1) || (first >= 0 && last >= first && last < linkCount)) {
			continue;
		}
		{
			throw new RangeError('dynamic-town city link ranges are inconsistent');
		}
	}
}
