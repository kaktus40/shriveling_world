import type { PreparedDataset } from '$lib/domain/data';
import {
	computeStaticTownPrecomputeCpu,
	computeDynamicTownPrecomputeForYearCpu,
	computeRawConePrecomputeCpu,
	ecefToUv,
	type StaticTownPrecompute,
	type RawConePrecompute,
	type FinalConeRestrictionMode,
	type ConeShape,
	type ConeIntersectionOraclePrecompute,
} from '$lib/domain/precompute';
import { runCpuConeIntersectionStage } from '$lib/compute/cpu/cone';
import { encodeFinalConeRestrictionMode } from '$lib/compute/shared/final-cone-restriction';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { ConeFinalizationInputUniforms } from '$lib/compute/shared/final-cone-geometry';
import { packCityMatricesColumns } from '$lib/compute/shared/final-cone-geometry';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import { projectAppGeographicPoint } from './projection';
import { ECEF_TO_APP_SCALE, scaleEcefVec4TriplesToAppPoints } from './geometry';
import type { ConeMeshDescriptor } from './cone-meshes';

export interface ConeFinalizationInput {
	readonly preparedDataset: PreparedDataset;
	readonly year: number;
	readonly angularPrecisionDeg: number;
	readonly restrictionMode: FinalConeRestrictionMode;
	readonly shape: ConeShape;
	readonly coneLengthMeters: number;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
}

// ── ECEF summit extraction ────────────────────────────────────────────────

function extractCitySummitsEcef(staticTown: StaticTownPrecompute, cityCount: number): Float32Array {
	const m = staticTown.cityNed2EcefMatrices;
	const summits = new Float32Array(cityCount * 3);
	for (let i = 0; i < cityCount; i++) {
		const matrixOffset = i * 16;
		summits[i * 3] = m[matrixOffset + 12];
		summits[i * 3 + 1] = m[matrixOffset + 13];
		summits[i * 3 + 2] = m[matrixOffset + 14];
	}
	return summits;
}

// ── GPU‑parallel UV buffer (cityCount × (azimuthSampleCount+1) × 2) ───────

function buildFinalConeUvsCpu(
	cityCount: number,
	azimuthSampleCount: number,
	citySummitsEcef: Float32Array,
	rimEcef: Float32Array,
): Float32Array {
	const uvs = new Float32Array(cityCount * (azimuthSampleCount + 1) * 2);
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const summitOffset = cityIndex * 3;
		const [apexU, apexV] = ecefToUv(
			citySummitsEcef[summitOffset] ?? 0,
			citySummitsEcef[summitOffset + 1] ?? 0,
			citySummitsEcef[summitOffset + 2] ?? 0,
		);
		const baseUvOffset = cityIndex * (azimuthSampleCount + 1) * 2;
		uvs[baseUvOffset] = apexU;
		uvs[baseUvOffset + 1] = apexV;

		for (let sampleIndex = 0; sampleIndex < azimuthSampleCount; sampleIndex += 1) {
			const rimOffset = cityIndex * azimuthSampleCount * 4 + sampleIndex * 4;
			const [rimU, rimV] = ecefToUv(
				rimEcef[rimOffset] ?? 0,
				rimEcef[rimOffset + 1] ?? 0,
				rimEcef[rimOffset + 2] ?? 0,
			);
			uvs[baseUvOffset + (sampleIndex + 1) * 2] = rimU;
			uvs[baseUvOffset + (sampleIndex + 1) * 2 + 1] = rimV;
		}
	}
	return uvs;
}

// ── Static town cache (once per dataset) ──────────────────────────────────

const staticTownCache = new Map<string, StaticTownPrecompute>();

function getOrComputeStaticTown(preparedDataset: PreparedDataset): StaticTownPrecompute {
	const cached = staticTownCache.get(preparedDataset.datasetKey);
	if (cached) return cached;

	const staticTown = computeStaticTownPrecomputeCpu(preparedDataset, {
		sectorCount: 4,
		neighborLimit: 64,
	});
	staticTownCache.set(preparedDataset.datasetKey, staticTown);
	return staticTown;
}

function clearStaticTownCache(): void {
	staticTownCache.clear();
}

// ── Intersection results cache (per dataset × year × angular precision) ──

const intersectionCacheKey = (
	datasetKey: string,
	year: number,
	angularPrecisionDeg: number,
): string => `${datasetKey}:${year}:${angularPrecisionDeg}`;

const intersectionCache = new Map<string, ConeIntersectionOraclePrecompute>();

function getOrComputeIntersections(
	staticTown: StaticTownPrecompute,
	rawCones: RawConePrecompute,
	dynamicTown: import('$lib/domain/precompute').DynamicTownPrecompute,
	datasetKey: string,
	year: number,
	angularPrecisionDeg: number,
): ConeIntersectionOraclePrecompute {
	const key = intersectionCacheKey(datasetKey, year, angularPrecisionDeg);
	const cached = intersectionCache.get(key);
	if (cached) return cached;

	const result = runCpuConeIntersectionStage(staticTown, rawCones, dynamicTown, 'oracle');
	intersectionCache.set(key, result);
	return result;
}

function clearIntersectionCache(): void {
	intersectionCache.clear();
}

// ── Background warming state ──────────────────────────────────────────────

let warmingCancelled = false;

function cancelWarming(): void {
	warmingCancelled = true;
}

// ── Public API ────────────────────────────────────────────────────────────

const AZIMUTH_SAMPLE_COUNT_CACHE = new Map<number, number>();

function azimuthSampleCountFromPrecision(angularPrecisionDeg: number): number {
	const cached = AZIMUTH_SAMPLE_COUNT_CACHE.get(angularPrecisionDeg);
	if (cached) return cached;
	const count = Math.max(3, Math.round(360 / angularPrecisionDeg));
	AZIMUTH_SAMPLE_COUNT_CACHE.set(angularPrecisionDeg, count);
	return count;
}

export async function computeConesCpu(
	input: ConeFinalizationInput,
	gpuEngine?: ConeGpuEngine | null,
): Promise<readonly ConeMeshDescriptor[]> {
	const { preparedDataset, year, angularPrecisionDeg, restrictionMode, shape, coneLengthMeters } = input;

	const cities = preparedDataset.cities;
	if (cities.length === 0) return [];

	const staticTown = getOrComputeStaticTown(preparedDataset);
	const dynamicTown = computeDynamicTownPrecomputeForYearCpu(preparedDataset, staticTown, year);
	const azimuthSampleCount = azimuthSampleCountFromPrecision(angularPrecisionDeg);
	const cityCount = Math.min(cities.length, staticTown.cityNed2EcefMatrices.length / 16);

	if (cityCount <= 0 || azimuthSampleCount <= 0) return [];

	let finalConeGeometry: Float32Array;
	let finalConeUvs: Float32Array;

	if (gpuEngine?.dispatchRoadConePipeline && shape === 'road') {
		const cityMatrices = packCityMatricesColumns(staticTown, cityCount);
		const restrictionModeIndex = encodeFinalConeRestrictionMode(restrictionMode);
		const finalUniforms: ConeFinalizationInputUniforms = {
			cityCount,
			azimuthSampleCount,
			restrictionMode: restrictionModeIndex,
			projectionStart: input.projectionStart,
			projectionEnd: input.projectionEnd,
			projectionPercent: input.projectionPercent,
			projectionStartSettings: input.projectionStartSettings,
			projectionEndSettings: input.projectionEndSettings,
		};
		const gpuOutput = await gpuEngine.dispatchRoadConePipeline({
			cityCount,
			azimuthSampleCount,
			coneLengthMeters,
			neighborLimit: staticTown.overlapCandidates.length / cityCount,
			cityMatrices,
			roadAlphaRadians: dynamicTown.roadAlphaRadians,
			overlapCandidates: staticTown.overlapCandidates,
			overlapCandidateCounts: staticTown.overlapCandidateCounts,
			restrictionMode: restrictionModeIndex,
			finalUniforms,
		});
		finalConeGeometry = gpuOutput.finalConeGeometry;
		finalConeUvs = gpuOutput.finalConeUvs;
	} else {
		let rawCones: RawConePrecompute;
		let coneIntersections: ConeIntersectionOraclePrecompute;
		const cityMatrices = packCityMatricesColumns(staticTown, cityCount);

		if (gpuEngine && shape === 'road') {
			await gpuEngine.prepareRawCones(cityCount, azimuthSampleCount, coneLengthMeters);
			const rawOutput = await gpuEngine.dispatchRawCones(cityMatrices, dynamicTown.roadAlphaRadians);
			rawCones = {
				cityCount,
				azimuthSampleCount,
				coneAlphaRadians: dynamicTown.roadAlphaRadians,
				shape,
				coneLengthMeters,
				rawConeRimEcef: rawOutput.rawConeRimEcef,
			};

			await gpuEngine.prepareConeIntersections(
				cityCount,
				azimuthSampleCount,
				staticTown.overlapCandidates.length / cityCount,
			);
			const intersectionOutput = await gpuEngine.dispatchConeIntersections(
				cityMatrices,
				rawCones.rawConeRimEcef,
				staticTown.overlapCandidates,
				staticTown.overlapCandidateCounts,
			);
			coneIntersections = {
				cityCount,
				azimuthSampleCount,
				coneIntersectionDistanceMeters: intersectionOutput.intersectionDistances,
				ciseledConeRimEcef: intersectionOutput.ciseledConeRimEcef,
				winningNeighborCityIndexes: intersectionOutput.winningNeighborCityIndexes,
				winningFaceIndexes: intersectionOutput.winningFaceIndexes,
				testedFaceCounts: intersectionOutput.testedFaceCounts,
			};
		} else {
			rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
				shape,
				azimuthSampleCount,
				coneLengthMeters,
			});

			coneIntersections = getOrComputeIntersections(
				staticTown,
				rawCones,
				dynamicTown,
				preparedDataset.datasetKey,
				year,
				angularPrecisionDeg,
			);
		}

		const selectedRim = selectConeRimSource(coneIntersections, rawCones, restrictionMode);
		const citySummitsEcef = extractCitySummitsEcef(staticTown, cityCount);

		if (gpuEngine) {
			await gpuEngine.prepareFinalCones(
				cityCount,
				azimuthSampleCount,
				coneIntersections.ciseledConeRimEcef,
				rawCones.rawConeRimEcef,
				cityMatrices,
			);

			const restrictionModeIndex = encodeFinalConeRestrictionMode(restrictionMode);
			const gpuOutput = await gpuEngine.dispatchFinalCones(restrictionModeIndex, {
				cityCount,
				azimuthSampleCount,
				restrictionMode: restrictionModeIndex,
				projectionStart: input.projectionStart,
				projectionEnd: input.projectionEnd,
				projectionPercent: input.projectionPercent,
				projectionStartSettings: input.projectionStartSettings,
				projectionEndSettings: input.projectionEndSettings,
			});
			finalConeGeometry = gpuOutput.finalConeGeometry;
			finalConeUvs = gpuOutput.finalConeUvs.length > 0
				? gpuOutput.finalConeUvs
				: buildFinalConeUvsCpu(cityCount, azimuthSampleCount, citySummitsEcef, selectedRim);
		} else {
			finalConeGeometry = new Float32Array(cityCount * azimuthSampleCount * 4);
			const ecefScale = ECEF_TO_APP_SCALE;
			for (let ci = 0; ci < cityCount; ci++) {
				for (let si = 0; si < azimuthSampleCount; si++) {
					const offset = (ci * azimuthSampleCount + si) * 4;
					const rx = selectedRim[offset] ?? 0;
					const ry = selectedRim[offset + 1] ?? 0;
					const rz = selectedRim[offset + 2] ?? 0;
					finalConeGeometry[offset] = rx * ecefScale;
					finalConeGeometry[offset + 1] = ry * ecefScale;
					finalConeGeometry[offset + 2] = rz * ecefScale;
					finalConeGeometry[offset + 3] = 1;
				}
			}
			finalConeUvs = buildFinalConeUvsCpu(cityCount, azimuthSampleCount, citySummitsEcef, selectedRim);
		}
	}

	// ── Build descriptors from final geometry + UVs ──────────────────────
	const descriptors: ConeMeshDescriptor[] = [];

	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const city = cities[cityIndex];
		if (!city) continue;

		const apex = projectAppGeographicPoint(
			city.longitudeRadians,
			city.latitudeRadians,
			0,
			input.projectionStart,
			input.projectionEnd,
			input.projectionPercent,
			input.projectionStartSettings,
			input.projectionEndSettings,
		);

		const bufferOffset = cityIndex * azimuthSampleCount * 4;
		const rimPoints: [number, number, number][] = [];
		for (let si = 0; si < azimuthSampleCount; si++) {
			const offset = bufferOffset + si * 4;
			rimPoints.push([
				finalConeGeometry[offset] ?? 0,
				finalConeGeometry[offset + 1] ?? 0,
				finalConeGeometry[offset + 2] ?? 0,
			]);
		}

		const uvOffset = cityIndex * (azimuthSampleCount + 1) * 2;
		const uvs = finalConeUvs.subarray(uvOffset, uvOffset + (azimuthSampleCount + 1) * 2);

		descriptors.push({
			name: `final-cone-${city.code}`,
			cityIndex: city.cityIndex,
			sampleCount: azimuthSampleCount,
			apex,
			rimPoints,
			uvs,
			color: [0.9, 0.7, 0.32],
			opacity: 0.68,
		});
	}

	// Warm remaining years in the background
	scheduleBackgroundWarming(preparedDataset, staticTown, azimuthSampleCount, angularPrecisionDeg, year, shape, coneLengthMeters, restrictionMode);

	return descriptors;
}

function selectConeRimSource(
	coneIntersections: ConeIntersectionOraclePrecompute,
	rawCones: RawConePrecompute,
	restrictionMode: FinalConeRestrictionMode,
): Float32Array {
	switch (restrictionMode) {
		case 'raw':
		case 'country-only':
			return rawCones.rawConeRimEcef;
		case 'cones-only':
		case 'country-and-cones':
		default:
			return coneIntersections.ciseledConeRimEcef;
	}
}

function scheduleBackgroundWarming(
	preparedDataset: PreparedDataset,
	staticTown: StaticTownPrecompute,
	azimuthSampleCount: number,
	angularPrecisionDeg: number,
	requestedYear: number,
	shape: ConeShape,
	coneLengthMeters: number,
	restrictionMode: FinalConeRestrictionMode,
): void {
	if (typeof requestIdleCallback === 'undefined') return;

	const datasetKey = preparedDataset.datasetKey;
	const years = preparedDataset.yearValues.filter((y) => y !== requestedYear);
	if (years.length === 0) return;

	warmingCancelled = false;

	requestIdleCallback(
		() => {
			if (warmingCancelled) return;
			for (const warmYear of years) {
				if (warmingCancelled) break;
				const key = intersectionCacheKey(datasetKey, warmYear, angularPrecisionDeg);
				if (intersectionCache.has(key)) continue;

				try {
					const dynamicTown = computeDynamicTownPrecomputeForYearCpu(preparedDataset, staticTown, warmYear);
					const rawCones = computeRawConePrecomputeCpu(staticTown, dynamicTown, {
						shape,
						azimuthSampleCount,
						coneLengthMeters,
					});
					getOrComputeIntersections(staticTown, rawCones, dynamicTown, datasetKey, warmYear, angularPrecisionDeg);
				} catch {
					// Background warming failure is non‑fatal
				}
			}
		},
		{ timeout: 8000 },
	);
}

export function disposeConeFinalizationRuntime(): void {
	cancelWarming();
	clearStaticTownCache();
	clearIntersectionCache();
}

export function invalidateConeIntersectionCache(): void {
	cancelWarming();
	clearIntersectionCache();
}
