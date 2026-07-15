import {
	CITY_NED2ECEF_MATRIX_STRIDE,
	type DynamicTownPrecompute,
	type RawConePrecompute,
	type RawConePrecomputeOptions,
	type StaticTownPrecompute,
} from '$lib/domain/precompute';
import {
	RAW_CONE_RIM_ECEF_STRIDE,
	computeConeAlphaSamplesCpu,
	buildRawConeLocalNedDirection,
	getRawConeAzimuthRadians,
} from '$lib/domain/precompute/raw-cone-cpu';

export function buildRawConePrecomputeFixture(
	staticTown: StaticTownPrecompute,
	dynamicTown: DynamicTownPrecompute,
	options: RawConePrecomputeOptions,
): RawConePrecompute {
	if (staticTown.cityNed2EcefMatrices.length / CITY_NED2ECEF_MATRIX_STRIDE !== dynamicTown.citiesDict.length / 2) {
		throw new RangeError('static and dynamic city counts must match');
	}
	if (!Number.isFinite(options.coneLengthMeters) || options.coneLengthMeters <= 0) {
		throw new RangeError('coneLengthMeters must be finite and strictly positive');
	}

	const alphaSamples = computeConeAlphaSamplesCpu(dynamicTown, options);
	const cityCount = alphaSamples.cityCount;
	const rawConeRimEcef = new Float32Array(cityCount * alphaSamples.azimuthSampleCount * RAW_CONE_RIM_ECEF_STRIDE);

	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const matrixOffset = cityIndex * CITY_NED2ECEF_MATRIX_STRIDE;
		for (let sampleIndex = 0; sampleIndex < alphaSamples.azimuthSampleCount; sampleIndex += 1) {
			const sampleOffset = cityIndex * alphaSamples.azimuthSampleCount + sampleIndex;
			const alphaRadians = alphaSamples.coneAlphaRadians[sampleOffset];
			const azimuthRadians = getRawConeAzimuthRadians(sampleIndex, alphaSamples.azimuthSampleCount);
			const [northMeters, eastMeters, downMeters] = buildRawConeLocalNedDirection(
				azimuthRadians,
				alphaRadians,
				options.coneLengthMeters,
			);
			const outputOffset = sampleOffset * RAW_CONE_RIM_ECEF_STRIDE;

			rawConeRimEcef[outputOffset] =
				staticTown.cityNed2EcefMatrices[matrixOffset] * northMeters +
				staticTown.cityNed2EcefMatrices[matrixOffset + 4] * eastMeters +
				staticTown.cityNed2EcefMatrices[matrixOffset + 8] * downMeters +
				staticTown.cityNed2EcefMatrices[matrixOffset + 12];
			rawConeRimEcef[outputOffset + 1] =
				staticTown.cityNed2EcefMatrices[matrixOffset + 1] * northMeters +
				staticTown.cityNed2EcefMatrices[matrixOffset + 5] * eastMeters +
				staticTown.cityNed2EcefMatrices[matrixOffset + 9] * downMeters +
				staticTown.cityNed2EcefMatrices[matrixOffset + 13];
			rawConeRimEcef[outputOffset + 2] =
				staticTown.cityNed2EcefMatrices[matrixOffset + 2] * northMeters +
				staticTown.cityNed2EcefMatrices[matrixOffset + 6] * eastMeters +
				staticTown.cityNed2EcefMatrices[matrixOffset + 10] * downMeters +
				staticTown.cityNed2EcefMatrices[matrixOffset + 14];
			rawConeRimEcef[outputOffset + 3] = 1;
		}
	}

	return {
		...alphaSamples,
		coneLengthMeters: options.coneLengthMeters,
		attenuationRadians: options.attenuationRadians,
		rawConeRimEcef,
	};
}
