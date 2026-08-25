import type { PreparedDatasetWithTimeline } from '$lib/domain/dataset';
import type { FinalConeRestrictionMode } from '$lib/domain/topology';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { BindableBuffer } from '$lib/compute/backends/types';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import { projectAppGeographicPoint } from './projection';
import { APP_GLOBE_RADIUS } from './geometry';
import type { ConeMeshDescriptor } from './cone-layer-controller';
import { EARTH_RADIUS_METERS } from '$lib/compute/shared/constants';
import { angularPrecisionDegToAzimuthSampleCount } from '$lib/compute/shared/angular-precision';
import { createConePipeline,
	type ConePreparedDataset,
	type ConePipelineInput,
	type ConePipeline,
} from '$lib/domain/cones';
import { prepareDatasetContext, type DatasetComputeContext } from '$lib/domain/cones';
import { PipelineEventBus } from './pipeline-event-bus';

// ── Singleton pipeline instance ─────────────────────────────────────────────

let pipeline: ConePipeline | null = null;
let pipelineEventBus: PipelineEventBus | null = null;

function getPipeline(): ConePipeline {
	if (!pipeline) {
		pipeline = createConePipeline(pipelineEventBus ?? undefined);
	}
	return pipeline;
}

export function setPipelineEventBus(bus: PipelineEventBus): void {
	pipelineEventBus = bus;
	if (pipeline) {
		pipeline = createConePipeline(bus);
	}
}

// ── Descriptor builder (app-specific, not in core pipeline) ─────────────────
// Note: exported for benchmarks; not part of the public API.

export function buildConeMeshDescriptors(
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

export function buildNativeConeMeshDescriptors(
	geometryBuffer: Extract<BindableBuffer, { readonly kind: 'native' }>,
	uvBuffer: Extract<BindableBuffer, { readonly kind: 'native' }>,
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
		descriptors.push({
			name: `final-cone-${city.code}`,
			cityIndex: city.cityIndex,
			cityName: city.name,
			azimuthSampleCount,
			apex,
			rimPoints: Array.from({ length: azimuthSampleCount }, () => apex as readonly [number, number, number]),
			uvs: new Float32Array((azimuthSampleCount + 1) * 2),
			color: [0.9, 0.7, 0.32],
			opacity: 0.68,
			nativeGeometryBuffer: geometryBuffer.dataBuffer,
			nativeGeometryByteOffset: cityIndex * azimuthSampleCount * 4 * Float32Array.BYTES_PER_ELEMENT,
			nativeUvBuffer: uvBuffer.dataBuffer,
			nativeUvByteOffset: cityIndex * (azimuthSampleCount + 1) * 2 * Float32Array.BYTES_PER_ELEMENT,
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
	readonly sectorCount?: number;
	readonly restrictionMode: FinalConeRestrictionMode;
	readonly coneLengthMeters: number;
	readonly userScale?: number;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
}

export async function computeCones(
	input: ConeFinalizationInput,
	gpuEngine?: ConeGpuEngine | null,
	ctx?: DatasetComputeContext,
): Promise<readonly ConeMeshDescriptor[]> {
	console.log('[SNIFFER] computeCones START, year=', input.year, 'cities=', input.preparedDataset.cities.length);
	const { preparedDataset, angularPrecisionDeg } = input;

	const cities = preparedDataset.cities;
	if (cities.length === 0) return [];

	const azimuthSampleCount = angularPrecisionDegToAzimuthSampleCount(angularPrecisionDeg);

	const pipelineInput: ConePipelineInput = {
		preparedDataset: input.preparedDataset,
		year: input.year,
		azimuthSampleCount,
		neighborLimit: input.neighborLimit,
		sectorCount: input.sectorCount,
		restrictionMode: input.restrictionMode,
		coneLengthMeters: input.coneLengthMeters,
		userScale: input.userScale ?? APP_GLOBE_RADIUS / EARTH_RADIUS_METERS,
		projectionStart: input.projectionStart,
		projectionEnd: input.projectionEnd,
		projectionPercent: input.projectionPercent,
		projectionStartSettings: input.projectionStartSettings,
		projectionEndSettings: input.projectionEndSettings,
	};

	console.log('[SNIFFER] computeCones: pipeline.run START');
	const output = await getPipeline().run(pipelineInput, gpuEngine, ctx);
	console.log('[SNIFFER] computeCones: pipeline.run DONE, kind=', output.kind);
	if (output.kind === 'float32' && output.finalConeGeometry.length === 0) return [];

	const cityCount = cities.length;

	if (output.kind === 'native') {
		return buildNativeConeMeshDescriptors(
			output.finalConeGeometry,
			output.finalConeUvs,
			azimuthSampleCount,
			cityCount,
			cities,
			input,
		);
	}

	return buildConeMeshDescriptors(
		output.finalConeGeometry,
		output.finalConeUvs,
		azimuthSampleCount,
		Math.min(cities.length, output.finalConeGeometry.length / (azimuthSampleCount * 4)),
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
