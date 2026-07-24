import type { RawConePrecompute } from '$lib/domain/precompute';

export interface BuildRawConePrecomputeInput {
	readonly cityCount: number;
	readonly azimuthSampleCount: number;
	readonly coneLengthMeters: number;
	readonly attenuationRadians?: number;
	readonly roadAlpha: number;
	readonly rawConeRimEcef: Float32Array;
}

export function buildRawConePrecompute(input: BuildRawConePrecomputeInput): RawConePrecompute {
	const rayCount = input.cityCount * input.azimuthSampleCount;
	const coneAlphaRadians = new Float32Array(rayCount).fill(input.roadAlpha);
	return {
		cityCount: input.cityCount,
		azimuthSampleCount: input.azimuthSampleCount,
		coneLengthMeters: input.coneLengthMeters,
		attenuationRadians: input.attenuationRadians,
		coneAlphaRadians,
		rawConeRimEcef: input.rawConeRimEcef,
	};
}
