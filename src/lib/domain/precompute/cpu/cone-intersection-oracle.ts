import {
	UNUSED_INDEX,
	type ConeIntersectionOraclePrecompute,
	type ConeIntersectionStaticInput,
	type RawConePrecompute,
} from '../types';
import { RAW_CONE_RIM_ECEF_STRIDE } from './raw-cone-cpu';
import { RAY_ORIGIN_EPSILON_METERS } from './cone-intersection-constants';
import {
	intersectRayTriangleDoubleSided,
	isPreferredIntersection,
	readCitySummit,
	readRawRim,
	validateInputs,
} from './cone-intersection-support';

export function computeConeIntersectionOracleCpu(
	staticInput: ConeIntersectionStaticInput,
	rawCones: RawConePrecompute,
	options?: { includeDebugMetadata?: boolean },
): ConeIntersectionOraclePrecompute {
	validateInputs(staticInput, rawCones);
	const { cityCount, azimuthSampleCount, rawConeRimEcef } = rawCones;
	const rayCount = cityCount * azimuthSampleCount;
	const includeDebugMetadata = options?.includeDebugMetadata === true;
	const coneIntersectionDistanceMeters = includeDebugMetadata ? new Float32Array(rayCount) : undefined;
	const ciseledConeRimEcef = new Float32Array(rawConeRimEcef);
	const winningNeighborCityIndexes = includeDebugMetadata ? new Uint32Array(rayCount) : undefined;
	const winningFaceIndexes = includeDebugMetadata ? new Uint32Array(rayCount) : undefined;
	const testedFaceCounts = includeDebugMetadata ? new Uint32Array(rayCount) : undefined;
	winningNeighborCityIndexes?.fill(UNUSED_INDEX);
	winningFaceIndexes?.fill(UNUSED_INDEX);

	const rayOrigin: [number, number, number] = [0, 0, 0];
	const rayDirection: [number, number, number] = [0, 0, 0];
	const triangleSummit: [number, number, number] = [0, 0, 0];
	const triangleRim0: [number, number, number] = [0, 0, 0];
	const triangleRim1: [number, number, number] = [0, 0, 0];

	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		readCitySummit(staticInput.cityNed2EcefMatrices, cityIndex, rayOrigin);
		const candidateOffset = cityIndex * staticInput.neighborLimit;
		const candidateCount = staticInput.overlapCandidateCounts[cityIndex];

		for (let sampleIndex = 0; sampleIndex < azimuthSampleCount; sampleIndex += 1) {
			const rayIndex = cityIndex * azimuthSampleCount + sampleIndex;
			const rimOffset = rayIndex * RAW_CONE_RIM_ECEF_STRIDE;
			rayDirection[0] = rawConeRimEcef[rimOffset] - rayOrigin[0];
			rayDirection[1] = rawConeRimEcef[rimOffset + 1] - rayOrigin[1];
			rayDirection[2] = rawConeRimEcef[rimOffset + 2] - rayOrigin[2];
			const rawDistanceMeters = Math.hypot(rayDirection[0], rayDirection[1], rayDirection[2]);
			if (!(rawDistanceMeters > RAY_ORIGIN_EPSILON_METERS)) {
				throw new RangeError('raw cone rays must have a strictly positive finite length');
			}
			rayDirection[0] /= rawDistanceMeters;
			rayDirection[1] /= rawDistanceMeters;
			rayDirection[2] /= rawDistanceMeters;
			let bestDistanceMeters = rawDistanceMeters;
			let winningNeighborCityIndex = UNUSED_INDEX;
			let winningFaceIndex = UNUSED_INDEX;
			let testedFaceCount = 0;

			for (let candidateIndex = 0; candidateIndex < candidateCount; candidateIndex += 1) {
				const neighborCityIndex = staticInput.overlapCandidates[candidateOffset + candidateIndex];
				readCitySummit(staticInput.cityNed2EcefMatrices, neighborCityIndex, triangleSummit);

				for (let faceIndex = 0; faceIndex < azimuthSampleCount; faceIndex += 1) {
					const nextFaceIndex = (faceIndex + 1) % azimuthSampleCount;
					readRawRim(rawCones, neighborCityIndex, faceIndex, triangleRim0);
					readRawRim(rawCones, neighborCityIndex, nextFaceIndex, triangleRim1);
					testedFaceCount += 1;
					const distanceMeters = intersectRayTriangleDoubleSided(
						rayOrigin,
						rayDirection,
						triangleSummit,
						triangleRim0,
						triangleRim1,
						bestDistanceMeters,
					);
					if (
						distanceMeters !== undefined &&
						isPreferredIntersection(
							distanceMeters,
							neighborCityIndex,
							faceIndex,
							bestDistanceMeters,
							winningNeighborCityIndex,
							winningFaceIndex,
						)
					) {
						bestDistanceMeters = distanceMeters;
						winningNeighborCityIndex = neighborCityIndex;
						winningFaceIndex = faceIndex;
					}
				}
			}

			if (includeDebugMetadata) {
				coneIntersectionDistanceMeters![rayIndex] = bestDistanceMeters;
				winningNeighborCityIndexes![rayIndex] = winningNeighborCityIndex;
				winningFaceIndexes![rayIndex] = winningFaceIndex;
				testedFaceCounts![rayIndex] = testedFaceCount;
			}
			if (winningNeighborCityIndex !== UNUSED_INDEX) {
				ciseledConeRimEcef[rimOffset] = rayOrigin[0] + rayDirection[0] * bestDistanceMeters;
				ciseledConeRimEcef[rimOffset + 1] = rayOrigin[1] + rayDirection[1] * bestDistanceMeters;
				ciseledConeRimEcef[rimOffset + 2] = rayOrigin[2] + rayDirection[2] * bestDistanceMeters;
				ciseledConeRimEcef[rimOffset + 3] = 1;
			}
		}
	}

	const output: ConeIntersectionOraclePrecompute = {
		cityCount,
		azimuthSampleCount,
		ciseledConeRimEcef,
	};
	if (!includeDebugMetadata) return output;
	return {
		...output,
		coneIntersectionDistanceMeters,
		winningNeighborCityIndexes,
		winningFaceIndexes,
		testedFaceCounts,
	};
}
