import type { Scene } from '@babylonjs/core/scene';
import type { ComputeReplayBoundary } from '$lib/compute/core';
import type { PreparedAppDataset } from '$lib/application/app/dataset-loader';
import { createCountryLayerController } from '$lib/application/app/country-layer-controller';
import { createConeLayerController } from '$lib/application/app/cone-layer-controller';
import { createCurveLayerController } from '$lib/application/app/curve-layer-controller';
import type { CountryLayerBuildDescriptor, CountryLayerReplayInput } from '$lib/application/app/country-layer-controller';
import type { ConeLayerBuildDescriptor, ConeLayerReplayInput } from '$lib/application/app/cone-layer-controller';
import type { CurveLayerBuildDescriptor } from '$lib/application/app/curve-layer-controller';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import type { CountrySettings } from '$lib/application/app/country-settings';
import type { CitySettings } from '$lib/application/app/city-settings';
import type { CurveSettings } from '$lib/application/app/curve-settings';
import type { FinalConeRestrictionMode } from '$lib/domain/precompute';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { CurveComputeKernel } from '$lib/compute/backends/curve-compute-backend';
import type { PersistentLayerController } from '$lib/application/app/persistent-layers';

export interface LayerControllers {
	readonly country: PersistentLayerController<CountryLayerBuildDescriptor, CountryLayerReplayInput> | null;
	readonly cone: PersistentLayerController<ConeLayerBuildDescriptor, ConeLayerReplayInput> | null;
	readonly curve: PersistentLayerController<CurveLayerBuildDescriptor, CurveLayerBuildDescriptor> | null;
}

export interface LayerBuildContext {
	readonly scene: Scene;
	readonly dataset: PreparedAppDataset;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly countrySettings: CountrySettings;
	readonly countryExtrusionPercent: number;
	readonly countryMaterialOpacity: number;
	readonly citySettings: CitySettings;
	readonly curveSettings: CurveSettings;
	readonly coneSettings: {
		readonly angularPrecisionDeg: number;
		readonly sectorCount: number;
		readonly neighborLimit: number;
		readonly restrictionMode: FinalConeRestrictionMode;
		readonly coneLengthMeters: number;
		readonly visible: boolean;
	};
	readonly coneGpuEngine: ConeGpuEngine | null;
	readonly curveKernel: CurveComputeKernel | null;
}

export interface LayerRuntimeState {
	readonly controllers: LayerControllers;
	readonly ready: boolean;
}

export function createLayerRuntime(context: LayerBuildContext): LayerRuntimeState {
	const countryController = createCountryLayerController();
	const coneController = createConeLayerController(context.scene);
	const curveController = createCurveLayerController();

	return {
		controllers: { country: countryController, cone: coneController, curve: curveController },
		ready: false,
	};
}

export function buildLayerDescriptors(
	context: LayerBuildContext,
	year: number | null,
): {
	country: CountryLayerBuildDescriptor;
	cone: ConeLayerBuildDescriptor;
	curve: CurveLayerBuildDescriptor;
} {
	const countryDescriptor: CountryLayerBuildDescriptor = {
		countryGeometries: context.dataset.countryGeometries,
		countryGeojson: context.dataset.countryGeojson,
		profile: 'webgl2',
		kernel: null,
		projectionStart: context.projectionStart,
		projectionEnd: context.projectionEnd,
		projectionPercent: context.projectionPercent,
		projectionStartSettings: context.projectionStartSettings,
		projectionEndSettings: context.projectionEndSettings,
		extrusionPercent: context.countryExtrusionPercent,
		countryMaterialOpacity: context.countryMaterialOpacity,
		countrySettings: context.countrySettings,
	};

	const coneDescriptor: ConeLayerBuildDescriptor = {
		preparedDataset: context.dataset as any,
		year,
		angularPrecisionDeg: context.coneSettings.angularPrecisionDeg,
		sectorCount: context.coneSettings.sectorCount,
		neighborLimit: context.coneSettings.neighborLimit,
		restrictionMode: context.coneSettings.restrictionMode,
		coneLengthMeters: context.coneSettings.coneLengthMeters,
		coneVisible: context.coneSettings.visible,
		projectionStart: context.projectionStart,
		projectionEnd: context.projectionEnd,
		projectionPercent: context.projectionPercent,
		projectionStartSettings: context.projectionStartSettings,
		projectionEndSettings: context.projectionEndSettings,
		citySettings: context.citySettings,
		coneGpuEngine: context.coneGpuEngine,
	};

	const curveDescriptor: CurveLayerBuildDescriptor = {
		preparedDataset: context.dataset as any,
		year,
		roadAlpha: 0,
		projectionStart: context.projectionStart,
		projectionEnd: context.projectionEnd,
		projectionPercent: context.projectionPercent,
		projectionStartSettings: context.projectionStartSettings,
		projectionEndSettings: context.projectionEndSettings,
		curveSettings: context.curveSettings,
		kernel: context.curveKernel,
	};

	return { country: countryDescriptor, cone: coneDescriptor, curve: curveDescriptor };
}

export async function applyReplayBoundary(
	state: LayerRuntimeState,
	boundary: ComputeReplayBoundary,
	descriptors: {
		country: CountryLayerBuildDescriptor;
		cone: ConeLayerBuildDescriptor;
		curve: CurveLayerBuildDescriptor;
	},
): Promise<void> {
	const { country, cone, curve } = state.controllers;
	const stage = boundary.stage;
	const reason = boundary.reason;

	if (stage === 'ingestion' || stage === 'prepare') {
		if (country) country.dispose();
		if (cone) cone.dispose();
		if (curve) curve.dispose();
		return;
	}

	if (stage === 'static-town-precompute' || reason === 'neighbor-limit') {
		if (cone) await cone.replay(descriptors.cone, 'topology');
		if (curve) await curve.replay(descriptors.curve, 'topology');
		if (country) await country.replay(descriptors.country, 'topology');
		return;
	}

	if (stage === 'final-cones-precompute' || reason === 'display') {
		if (cone) await cone.replay(descriptors.cone, 'replay');
		if (curve) await curve.replay(descriptors.curve, 'replay');
		if (country) await country.replay(descriptors.country, 'replay');
		return;
	}

	if (stage === 'final-countries' || reason === 'country-extrusion') {
		if (country) await country.replay(descriptors.country, 'topology');
		return;
	}

	if (stage === 'final-curves-precompute') {
		if (curve) await curve.replay(descriptors.curve, 'replay');
		return;
	}
}
