import type { PreparedDatasetWithTimeline } from '$lib/domain/data';
import type { FinalConeRestrictionMode } from '$lib/domain/precompute';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import { projectAppGeographicPoint } from './projection';
import { APP_GLOBE_RADIUS } from './geometry';
import type { ConeMeshDescriptor } from './cone-layer-controller';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import {
	createConePipeline,
	type ConePreparedDataset,
	type ConePipelineInput,
	type ConePipeline,
} from '$lib/pipeline/cone';

// ── Singleton pipeline instance ─────────────────────────────────────────────

let pipeline: ConePipeline | null = null;

function getPipeline(): ConePipeline {
	if (!pipeline) {
		pipeline = createConePipeline();
	}
	return pipeline;
}

// ── Descriptor builder (app-specific, not in core pipeline) ─────────────────

function buildConeMeshDescriptors(
	finalConeGeometry: Float32Array,
	finalConeUvs: Float32Array,
	azimuthSampleCount: number,
	cityCount: number,
	cities: ReadonlyArray<{
		readonly code: string;
		readonly name: string;
		readonly cityIndex: number;
		readonly longitudeRadians: number;
		readonly latitudeRadians: number;
	}>,
	constants: {
		projectionStart: AppProjectionMode;
		projectionEnd: AppProjectionMode;
		projectionPercent: number;
		projectionStartSettings: ProjectionSettings;
		projectionEndSettings: ProjectionSettings;
	},
): ConeMeshDescriptor[] {
	const descriptors: ConeMeshDescriptor[] = [];
	for (let cityIndex = 0; cityIndex < cityCount; cityIndex += 1) {
		const city = cities[cityIndex];
		if (!city) continue;

		const apex = projectAppGeographicPoint(
			city.longitudeRadians,
			city.latitudeRadians,
			0,
			constants.projectionStart,
			constants.projectionEnd,
			constants.projectionPercent,
			constants.projectionStartSettings,
			constants.projectionEndSettings,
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
			cityName: city.name,
			azimuthSampleCount,
			apex,
			rimPoints,
			uvs,
			color: [0.9, 0.7, 0.32],
			opacity: 0.68,
		});
	}
	return descriptors;
}

// ── Public entry point ──────────────────────────────────────────────────────

export interface ConeFinalizationInput {
	readonly preparedDataset: ConePreparedDataset;
	readonly year: number;
	readonly angularPrecisionDeg: number;
	readonly neighborLimit?: number;
	readonly restrictionMode: FinalConeRestrictionMode;
	readonly coneLengthMeters: number;
	readonly userScale?: number;
	readonly stabilityLimit?: number;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly onRawConesPendingChange?: (pending: boolean) => void;
}

export async function computeCones(
	input: ConeFinalizationInput,
	gpuEngine?: ConeGpuEngine | null,
): Promise<readonly ConeMeshDescriptor[]> {
	const { preparedDataset, angularPrecisionDeg } = input;

	const cities = preparedDataset.cities;
	if (cities.length === 0) return [];

	const pipelineInput: ConePipelineInput = {
		...input,
		userScale: input.userScale ?? APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
	};

	const output = await getPipeline().run(pipelineInput, gpuEngine);
	if (output.finalConeGeometry.length === 0) return [];

	const azimuthSampleCount = Math.max(3, Math.round(360 / angularPrecisionDeg));
	const cityCount = Math.min(cities.length, output.finalConeGeometry.length / (azimuthSampleCount * 4));

	return buildConeMeshDescriptors(
		output.finalConeGeometry,
		output.finalConeUvs,
		azimuthSampleCount,
		cityCount,
		cities,
		input,
	);
}

export function disposeConeFinalizationRuntime(): void {
	if (pipeline) {
		pipeline.dispose();
		pipeline = null;
	}
}

export function invalidateConeIntersectionCache(): void {
	if (pipeline) {
		pipeline.invalidateIntersectionCache();
	}
}
