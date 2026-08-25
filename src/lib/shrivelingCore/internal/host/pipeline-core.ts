/**
 * shrivelingCore — PipelineHost implementation.
 *
 * Implements the public contract documented in `pipeline-host-api.ts`.
 * Zero Svelte dependencies. Every public entry point and internal stage is
 * timed and forwarded to the optional debug callback `onStep`.
 */

import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents';

import { loadRawDataset } from '$lib/shrivelingCore/internal/loaders/raw-dataset-loader';
import {
	buildLayerDescriptors,
	createLayerRuntime,
	applyReplayBoundary as applyBoundaryToLayers,
	type LayerBuildContext,
	type LayerRuntimeState,
} from '$lib/shrivelingCore/internal/layers/controllers';
import {
	createEventEmitter,
	type EventEmitter,
} from '$lib/shrivelingCore/internal/core';
import type {
	DatasetDescriptor,
	LoadDataInput,
	PipelineHost,
	PipelineHostInit,
	QueryExpression,
	QueryResult,
	PointerEventPayload,
	LoadDataProgressEvent,
} from '$lib/shrivelingCore/pipeline-host-api';
import { MeshType } from '$lib/shrivelingCore/pipeline-host-api';
import { BabylonEngineRegistry } from '$lib/compute/backends/engine-factory';
import type { BabylonEngineHandle } from '$lib/compute/backends/types';
import { WebGpuComputeBackend } from '$lib/compute/backends/webgpu-backend';
import { WebGl2ComputeBackend } from '$lib/compute/backends/webgl2-backend';
import {
	WebGpuCurveComputeBackend,
	WebGl2CurveComputeBackend,
	type CurveComputeKernel,
} from '$lib/compute/backends/curve-compute-backend';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { CountryComputeKernel } from '$lib/compute/backends/compute-backend';
import { WebGpuConeGpuEngine } from '$lib/compute/backends/webgpu-cone-runtime';
import { WebGl2ConeGpuEngine } from '$lib/compute/backends/webgl2-cone-runtime';
import type { ComputeReplayBoundary } from '$lib/compute/core';
import { angularPrecisionDegToAzimuthSampleCount } from '$lib/compute/shared/angular-precision';
import { prepareDatasetContext, type DatasetComputeContext } from '$lib/domain/cones';
import type { FinalConeRestrictionMode } from '$lib/domain/topology';
import type { PreparedAppDataset } from '$lib/application/app/dataset-loader';
import type { AppProjectionMode, ProjectionSettings } from '$lib/application/app/projection';
import { APP_DEFAULT_PROJECTION_SETTINGS } from '$lib/application/app/projection';
import type { CountrySettings } from '$lib/application/app/country-settings';
import { DEFAULT_COUNTRY_SETTINGS } from '$lib/application/app/country-settings';
import type { CitySettings } from '$lib/application/app/city-settings';
import type { CurveSettings } from '$lib/application/app/curve-settings';

type CoreProfile = 'webgl2' | 'webgpu';

export interface PipelineCoreOptions extends PipelineHostInit {
	/** Debug chronometry: called once per pipeline stage with its wall duration (ms). */
	readonly onStep?: (stepName: string, durationMs: number, meta?: Record<string, unknown>) => void;
}

const DEFAULT_CURVE_SETTINGS: CurveSettings = {
	pointsPerCurve: 32,
	tubeRadius: 0.004,
	visible: true,
	opacity: 1,
	color: [0.2, 0.6, 1],
};

const DEFAULT_CITY_SETTINGS: CitySettings = { visible: true };

interface ProfileGpuRuntime {
	engineHandle: BabylonEngineHandle | null;
	countryKernel: CountryComputeKernel | null;
	coneGpuEngine: ConeGpuEngine | null;
	curveKernel: CurveComputeKernel | null;
}

function createEmptyGpuRuntime(): ProfileGpuRuntime {
	return { engineHandle: null, countryKernel: null, coneGpuEngine: null, curveKernel: null };
}

export function createPipelineCore(init: PipelineCoreOptions): PipelineHost {
	const { engine, host, profile: initProfile = 'webgl2', onStep, pointerEventFilter } = init;
	let currentScene: Scene = init.scene;

	// ------------------------------------------------------------------
	// Debug chronometry
	// ------------------------------------------------------------------
	async function withStep<T>(
		stepName: string,
		fn: () => T | Promise<T>,
		meta?: () => Record<string, unknown> | undefined,
	): Promise<T> {
		const startedAt = performance.now();
		try {
			const result = await fn();
			onStep?.(stepName, performance.now() - startedAt, meta?.());
			return result;
		} catch (error) {
			onStep?.(`${stepName}:error`, performance.now() - startedAt, { error: String(error) });
			throw error;
		}
	}

	// ------------------------------------------------------------------
	// State
	// ------------------------------------------------------------------
	let disposed = false;
	let activeProfile: CoreProfile = initProfile;
	let dataset: PreparedAppDataset | null = null;
	let datasetDescriptor: DatasetDescriptor | null = null;
	let computeContext: DatasetComputeContext | null = null;
	let derivedConeLengthKm = 0;
	let activeYear: number | null = null;
	let runtimeReady = false;

	let projectionStart: AppProjectionMode = 'none';
	let projectionEnd: AppProjectionMode = 'none';
	let projectionPercent = 0;
	let projectionStartSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	let projectionEndSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;

	let coneAngularPrecision: 1 | 5 | 15 | 30 = 15;
	let coneSectorCount = 36;
	let coneNeighborLimit = 100;
	let coneRestrictionMode: FinalConeRestrictionMode = 'country-and-cones';
	let coneVisible = true;

	let curvePointsPerCurve = DEFAULT_CURVE_SETTINGS.pointsPerCurve;
	let curveTubeRadius = DEFAULT_CURVE_SETTINGS.tubeRadius;
	let curveVisible = DEFAULT_CURVE_SETTINGS.visible;
	let curveOpacity = DEFAULT_CURVE_SETTINGS.opacity;
	let curveColor: readonly [number, number, number] = DEFAULT_CURVE_SETTINGS.color;

	let countryInteriorPointSpacingDegrees = DEFAULT_COUNTRY_SETTINGS.interiorPointSpacingDegrees;
	let countryExtrusionPercent = 0;
	let countryMaterialOpacity = 1;

	let layerState: LayerRuntimeState | null = null;

	const gpuRuntimes: Record<CoreProfile, ProfileGpuRuntime> = {
		webgl2: createEmptyGpuRuntime(),
		webgpu: createEmptyGpuRuntime(),
	};
	gpuRuntimes[initProfile].engineHandle = {
		profile: initProfile,
		engine,
		dispose() { /* init-provided engine: owned by the caller */ },
	} as unknown as BabylonEngineHandle;

	const engineRegistry = new BabylonEngineRegistry();

	// Events
	const progressEmitter: EventEmitter<LoadDataProgressEvent> = createEventEmitter();
	const runtimeReadyEmitter: EventEmitter<void> = createEventEmitter();
	const replayBoundaryEmitter: EventEmitter<ComputeReplayBoundary> = createEventEmitter();
	const pipelineEventEmitter: EventEmitter<{ readonly type: string; readonly pending: boolean }> = createEventEmitter();
	const pointerMoveEmitter: EventEmitter<PointerEventPayload> = createEventEmitter();
	const pointerDownEmitter: EventEmitter<PointerEventPayload> = createEventEmitter();

	// ------------------------------------------------------------------
	// GPU runtime accessors
	// ------------------------------------------------------------------
	function extractWebGl2Context(handle: BabylonEngineHandle): WebGL2RenderingContext | null {
		return (handle.engine as unknown as { _gl?: WebGL2RenderingContext })._gl ?? null;
	}

	function ensureGpuRuntimeHandle(profile: CoreProfile): void {
		const runtime = gpuRuntimes[profile];
		if (runtime.engineHandle) return;
		const canvas = document.createElement('canvas');
		canvas.width = 64;
		canvas.height = 64;
		void engineRegistry.obtain(profile, canvas)
			.then((handle) => { runtime.engineHandle = handle; })
			.catch(() => { /* support detection reports availability */ });
	}

	function getGpuRuntime(profile: CoreProfile): ProfileGpuRuntime {
		ensureGpuRuntimeHandle(profile);
		return gpuRuntimes[profile];
	}

	function getConeGpuEngineSync(): ConeGpuEngine | null {
		const runtime = getGpuRuntime(activeProfile);
		if (runtime.coneGpuEngine) return runtime.coneGpuEngine;
		if (!runtime.engineHandle) return null;
		if (activeProfile === 'webgpu') {
			runtime.coneGpuEngine = new WebGpuConeGpuEngine(
				runtime.engineHandle.engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine,
			);
		} else {
			const gl = extractWebGl2Context(runtime.engineHandle);
			if (!gl) return null;
			runtime.coneGpuEngine = new WebGl2ConeGpuEngine(runtime.engineHandle.engine, gl);
		}
		return runtime.coneGpuEngine;
	}

	function getCurveKernelSync(): CurveComputeKernel | null {
		const runtime = getGpuRuntime(activeProfile);
		if (runtime.curveKernel) return runtime.curveKernel;
		if (!runtime.engineHandle) return null;
		if (activeProfile === 'webgpu') {
			runtime.curveKernel = new WebGpuCurveComputeBackend(
				runtime.engineHandle.engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine,
			);
		} else {
			const gl = extractWebGl2Context(runtime.engineHandle);
			if (!gl) return null;
			runtime.curveKernel = new WebGl2CurveComputeBackend(runtime.engineHandle.engine, gl);
		}
		return runtime.curveKernel;
	}

	function getCountryKernelSync(): CountryComputeKernel | null {
		const runtime = getGpuRuntime(activeProfile);
		if (runtime.countryKernel) return runtime.countryKernel;
		if (!runtime.engineHandle) return null;
		if (activeProfile === 'webgpu') {
			runtime.countryKernel = new WebGpuComputeBackend(
				runtime.engineHandle.engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine,
			);
		} else {
			const gl = extractWebGl2Context(runtime.engineHandle);
			if (!gl) return null;
			runtime.countryKernel = new WebGl2ComputeBackend(runtime.engineHandle.engine, gl);
		}
		return runtime.countryKernel;
	}

	// ------------------------------------------------------------------
	// Scene scaffolding & picking
	// ------------------------------------------------------------------
	function ensureSceneScaffolding(targetScene: Scene): void {
		if (!targetScene.getCameraByName('__core_camera')) {
			const camera = new ArcRotateCamera('__core_camera', -Math.PI / 2, Math.PI / 3, 3, Vector3.Zero(), targetScene);
			camera.lowerRadiusLimit = 1.02;
			camera.upperRadiusLimit = 6;
			camera.wheelDeltaPercentage = 0.01;
			void new HemisphericLight('__core_light', new Vector3(0, 1, 0), targetScene);
		}
		if (targetScene.clearColor && typeof targetScene.clearColor === 'object') {
			targetScene.clearColor = new Color4(0.02, 0.03, 0.05, 1);
		}
	}

	function classifyMesh(meshName: string): MeshType {
		const lower = meshName.toLowerCase();
		if (lower.includes('country')) return MeshType.Country;
		if (lower.includes('cone')) return MeshType.Cone;
		if (lower.includes('curve') || lower.includes('tube')) return MeshType.Curve;
		if (lower.includes('city')) return MeshType.City;
		return MeshType.Country;
	}

	function attachPickHandlers(targetScene: Scene): void {
		targetScene.onPointerObservable.add((pointerInfo) => {
			if (disposed) return;
			const pick = pointerInfo.pickInfo;
			if (!pick?.hit || !pick.pickedMesh) return;
			const meshType = classifyMesh(pick.pickedMesh.name);
			if (pointerEventFilter && !pointerEventFilter.has(meshType)) return;
			const payload: PointerEventPayload = {
				x: targetScene.pointerX,
				y: targetScene.pointerY,
				meshType,
			};
			if (pointerInfo.type === PointerEventTypes.POINTERMOVE) {
				pointerMoveEmitter.emit(payload);
			} else if (pointerInfo.type === PointerEventTypes.POINTERTAP || pointerInfo.type === PointerEventTypes.POINTERDOWN) {
				pointerDownEmitter.emit(payload);
			}
		});
	}

	attachPickHandlers(currentScene);
	ensureSceneScaffolding(currentScene);

	// ------------------------------------------------------------------
	// Render loop & resize ownership (fix c)
	// Le shell ne doit PAS piloter la boucle : le core possède runRenderLoop
	// et suit le resize de l'élément hôte. selectProfile rebranche la boucle
	// sur le nouvel engine — sinon écran noir après le switch.
	// ------------------------------------------------------------------
	let renderLoopEngine: import('@babylonjs/core/Engines/abstractEngine').AbstractEngine | null = null;

	function ownRenderLoop(handle: BabylonEngineHandle | null): void {
		if (!handle) return;
		const nextEngine = handle.engine;
		if (renderLoopEngine === nextEngine) return;
		try { renderLoopEngine?.stopRenderLoop(); } catch { /* ignore */ }
		renderLoopEngine = nextEngine;
		renderLoopEngine.runRenderLoop(() => {
			if (disposed || !currentScene) return;
			currentScene.render();
		});
	}

	const resizeObserver: ResizeObserver | null = typeof ResizeObserver !== 'undefined'
		? new ResizeObserver(() => {
			try { renderLoopEngine?.resize(); } catch { /* ignore */ }
		})
		: null;
	resizeObserver?.observe(host);

	ownRenderLoop(gpuRuntimes[initProfile].engineHandle);

	// ------------------------------------------------------------------
	// Layer orchestration
	// ------------------------------------------------------------------
	function buildLayerContext(): LayerBuildContext | null {
		if (!dataset) return null;
		return {
			scene: currentScene,
			dataset,
			projectionStart,
			projectionEnd,
			projectionPercent,
			projectionStartSettings,
			projectionEndSettings,
			countrySettings: { ...DEFAULT_COUNTRY_SETTINGS, interiorPointSpacingDegrees: countryInteriorPointSpacingDegrees },
			countryExtrusionPercent,
			countryMaterialOpacity,
			citySettings: { ...DEFAULT_CITY_SETTINGS },
			curveSettings: {
				pointsPerCurve: curvePointsPerCurve,
				tubeRadius: curveTubeRadius,
				visible: curveVisible,
				opacity: curveOpacity,
				color: [...curveColor] as [number, number, number],
			},
			coneSettings: {
				angularPrecisionDeg: coneAngularPrecision,
				sectorCount: coneSectorCount,
				neighborLimit: coneNeighborLimit,
				restrictionMode: coneRestrictionMode,
				coneLengthMeters: derivedConeLengthKm * 1000,
				visible: coneVisible,
			},
			coneGpuEngine: getConeGpuEngineSync(),
			curveKernel: getCurveKernelSync(),
		};
	}

	async function rebuildAllLayers(reason: string): Promise<void> {
		const context = buildLayerContext();
		if (!context || !dataset) return;
		await withStep(`layers:build(${reason})`, async () => {
			layerState ??= createLayerRuntime(context);
			const descriptors = buildLayerDescriptors(context, activeYear);
			const countryController = layerState.controllers.country;
			const coneController = layerState.controllers.cone;
			const curveController = layerState.controllers.curve;
			if (countryController) await countryController.build(descriptors.country, currentScene);
			if (coneController) await coneController.build(descriptors.cone, currentScene);
			if (curveController) await curveController.build(descriptors.curve, currentScene);
		}, () => ({ cities: dataset?.cities.length }));
	}

	// ------------------------------------------------------------------
	// Public API
	// ------------------------------------------------------------------
	const core: PipelineHost = {
		async loadData(input: LoadDataInput): Promise<void> {
			if (disposed) throw new Error('PipelineHost disposed');
			await withStep('loadData', async () => {
				const forwardProgress = (event: LoadDataProgressEvent): void => {
					progressEmitter.emit(event);
					input.onProgress?.(event);
				};
				dataset = await withStep('load:raw-dataset', () =>
					loadRawDataset(input.csvFiles, input.geojson, { onProgress: forwardProgress }),
				() => ({ bytes: input.csvFiles.reduce((n, b) => n + b.byteLength, 0) + input.geojson.byteLength }));
				datasetDescriptor = {
					cityCount: dataset.cities.length,
					edgeCount: dataset.edges.length,
					yearSpan: dataset.yearValues,
					firstYear: dataset.yearValues[0] ?? 0,
					lastYear: dataset.yearValues[dataset.yearValues.length - 1] ?? 0,
					countryCount: dataset.countryGeometries.length,
				};
				activeYear = dataset.yearValues.length > 0 ? dataset.yearValues[0] : null;

				if (input.profile && input.profile !== activeProfile) await core.selectProfile(input.profile);

				const coneEngine = getConeGpuEngineSync();
				if (coneEngine) {
					computeContext = await withStep('compute:dataset-context', () =>
						prepareDatasetContext(
							dataset!,
							coneSectorCount,
							coneNeighborLimit,
							coneEngine,
							coneAngularPrecisionToSampleCount(coneAngularPrecision),
						),
					() => ({ cities: dataset?.cities.length }));
					derivedConeLengthKm = computeContext.staticTown.coneLengthMeters / 1000;
				}

				await rebuildAllLayers('load-data');
				if (!runtimeReady) {
					runtimeReady = true;
					runtimeReadyEmitter.emit(undefined as void);
				}
			});
		},

		dispose(): void {
			if (disposed) return;
			disposed = true;
			try { renderLoopEngine?.stopRenderLoop(); } catch { /* ignore */ }
			renderLoopEngine = null;
			try { resizeObserver?.disconnect(); } catch { /* ignore */ }
			layerState?.controllers.country?.dispose();
			layerState?.controllers.cone?.dispose();
			layerState?.controllers.curve?.dispose();
			layerState = null;
			computeContext = null;
			dataset = null;
			datasetDescriptor = null;
			for (const profile of ['webgl2', 'webgpu'] as const) {
				if (profile === initProfile) continue; // caller-owned engine
				const runtime = gpuRuntimes[profile];
				try { runtime.coneGpuEngine?.dispose(); } catch { /* ignore */ }
				try { runtime.engineHandle?.dispose(); } catch { /* ignore */ }
			}
		},

		get dataset(): DatasetDescriptor | null {
			return datasetDescriptor;
		},

		get profile(): CoreProfile {
			return activeProfile;
		},

		async selectProfile(profile: CoreProfile): Promise<void> {
			if (disposed) throw new Error('PipelineHost disposed');
			if (profile === activeProfile) return;
			await withStep('selectProfile', async () => {
				const previous = getGpuRuntime(activeProfile);
				try { previous.countryKernel?.disposeResources?.(); } catch { /* ignore */ }
				previous.countryKernel = null;
				activeProfile = profile;
				const target = getGpuRuntime(profile);
				if (!target.engineHandle) {
					const canvas = document.createElement('canvas');
					canvas.width = 1280;
					canvas.height = 720;
					target.engineHandle = await engineRegistry.obtain(profile, canvas);
				}
				// Scenes are engine-bound: build a fresh scene on the target engine,
				// preserving logical state (settings/year/dataset).
				currentScene.dispose();
				currentScene = new Scene(target.engineHandle.engine);
				attachPickHandlers(currentScene);
				ensureSceneScaffolding(currentScene);
				ownRenderLoop(target.engineHandle);
				await rebuildAllLayers('select-profile');
				runtimeReadyEmitter.emit(undefined as void);
			}, () => ({ profile }));
		},

		get coneAngularPrecision() { return coneAngularPrecision; },
		setConeAngularPrecision(value) {
			if (coneAngularPrecision === value) return;
			coneAngularPrecision = value;
			void scheduleTopologyRebuild('cone-angular-precision');
		},

		get coneSectorCount() { return coneSectorCount; },
		setConeSectorCount(value) {
			if (coneSectorCount === value) return;
			coneSectorCount = value;
			computeContext = null;
			void scheduleTopologyRebuild('cone-sector-count');
		},

		get coneNeighborLimit() { return coneNeighborLimit; },
		setConeNeighborLimit(value) {
			if (coneNeighborLimit === value) return;
			coneNeighborLimit = value;
			computeContext = null;
			void scheduleTopologyRebuild('cone-neighbor-limit');
		},

		get coneRestrictionMode() { return coneRestrictionMode; },
		setConeRestrictionMode(value) {
			if (coneRestrictionMode === value) return;
			coneRestrictionMode = value;
			void scheduleTopologyRebuild('cone-restriction-mode');
		},

		get coneLengthKm() { return derivedConeLengthKm; },

		get coneVisible() { return coneVisible; },
		setConeVisible(value) {
			if (coneVisible === value) return;
			coneVisible = value;
			void scheduleTopologyRebuild('cone-visible');
		},

		get curvePointsPerCurve() { return curvePointsPerCurve; },
		setCurvePointsPerCurve(value) {
			if (curvePointsPerCurve === value) return;
			curvePointsPerCurve = value;
			void scheduleTopologyRebuild('curve-points-per-curve');
		},

		get curveTubeRadius() { return curveTubeRadius; },
		setCurveTubeRadius(value) {
			if (curveTubeRadius === value) return;
			curveTubeRadius = value;
			void scheduleTopologyRebuild('curve-tube-radius');
		},

		get curveVisible() { return curveVisible; },
		setCurveVisible(value) {
			if (curveVisible === value) return;
			curveVisible = value;
			void scheduleTopologyRebuild('curve-visible');
		},

		get curveOpacity() { return curveOpacity; },
		setCurveOpacity(value) {
			if (curveOpacity === value) return;
			curveOpacity = value;
			void scheduleTopologyRebuild('curve-opacity');
		},

		get curveColor() { return curveColor; },
		setCurveColor(value) {
			curveColor = value;
			void scheduleTopologyRebuild('curve-color');
		},

		get countryInteriorPointSpacingDegrees() { return countryInteriorPointSpacingDegrees; },
		setCountryInteriorPointSpacingDegrees(value) {
			if (countryInteriorPointSpacingDegrees === value) return;
			countryInteriorPointSpacingDegrees = value;
			void scheduleTopologyRebuild('country-interior-spacing');
		},

		get countryExtrusionPercent() { return countryExtrusionPercent; },
		setCountryExtrusionPercent(value) {
			if (countryExtrusionPercent === value) return;
			countryExtrusionPercent = value;
			void scheduleTopologyRebuild('country-extrusion');
		},

		get countryMaterialOpacity() { return countryMaterialOpacity; },
		setCountryMaterialOpacity(value) {
			countryMaterialOpacity = value;
			void scheduleTopologyRebuild('country-material-opacity');
		},

		get projectionStart() { return projectionStart; },
		setProjectionStart(value) {
			projectionStart = value as AppProjectionMode;
			void scheduleTopologyRebuild('projection-start');
		},

		get projectionEnd() { return projectionEnd; },
		setProjectionEnd(value) {
			projectionEnd = value as AppProjectionMode;
			void scheduleTopologyRebuild('projection-end');
		},

		get projectionPercent() { return projectionPercent; },
		setProjectionPercent(value) {
			projectionPercent = value;
			void scheduleTopologyRebuild('projection-percent');
		},

		setYear(year) {
			if (activeYear === year) return;
			activeYear = year;
			void scheduleTopologyRebuild('year');
		},

		queryCities(expression: QueryExpression): QueryResult {
			if (!dataset) return { matchedCityIndexes: [], diagnostics: [{ severity: 'warning' as const, code: 'no-dataset' }] };
			const matched: number[] = [];
			const cities = dataset.cities as unknown as readonly Record<string, unknown>[];
			for (let index = 0; index < cities.length; index += 1) {
				const city = cities[index];
				const results = expression.filters.map((filter) => evaluateFilter(city, filter));
				const pass = expression.logicalOperator === 'AND' ? results.every(Boolean) : results.some(Boolean);
				if (pass) matched.push(index);
			}
			return { matchedCityIndexes: matched, diagnostics: [] };
		},

		get onPointerMove() {
			return (callback: (event: PointerEventPayload) => void) => pointerMoveEmitter.on(callback);
		},
		get onPointerDown() {
			return (callback: (event: PointerEventPayload) => void) => pointerDownEmitter.on(callback);
		},
		get onRuntimeReady() {
			return (callback: () => void) => runtimeReadyEmitter.on(callback);
		},
		get onReplayBoundary() {
			return (callback: (boundary: ComputeReplayBoundary) => void) => replayBoundaryEmitter.on(callback);
		},
		get onPipelineEvent() {
			return (callback: (event: { readonly type: string; readonly pending: boolean }) => void) => pipelineEventEmitter.on(callback);
		},
		get onProgress() {
			return (callback: (event: LoadDataProgressEvent) => void) => progressEmitter.on(callback);
		},
	};

	// ------------------------------------------------------------------
	// Rebuild scheduling — TIERED (Lot B: DATASET / TOPOLOGY / ANNUEL)
	//
	// display            : replay léger de toutes les couches (projection, visibilité,
	//                      opacité/couleur, année, restriction) — pas de rebuild GPU topologie.
	// country-topology   : replay topologie pays uniquement (interior-spacing, extrusion).
	// topology           : replay topologie uniquement (sectorCount, neighborLimit,
	//                      azimuthSampleCount, transport_network) — invalide caches TOPOLOGY.
	// dataset-context    : recalcul du contexte canonique (static town + alpha chain + tpays)
	//                      puis replay topologie complet — requis quand angularPrecision
	//                      changent.
	// Les demandes sont coalescées par microtask en retenant le tier LE PLUS élevé
	// (dataset-context ⊃ topology ⊃ country-topology ⊃ final ⊃ display).
	// ------------------------------------------------------------------
	type RebuildTier = 'display' | 'final' | 'country-topology' | 'topology' | 'dataset-context';
	const TIER_RANK: Record<RebuildTier, number> = { display: 0, final: 1, 'country-topology': 2, topology: 3, 'dataset-context': 4 };
	const REASON_TIER: Record<string, RebuildTier> = {
		'cone-angular-precision': 'dataset-context',
		'cone-sector-count': 'topology',
		'cone-neighbor-limit': 'topology',
		'transport-network-changed': 'topology',
		'azimuth-sample-count': 'topology',
		'cone-restriction-mode': 'final',
		'year': 'final',
		'cone-visible': 'display',
		'curve-points-per-curve': 'display',
		'curve-tube-radius': 'display',
		'curve-visible': 'display',
		'curve-opacity': 'display',
		'curve-color': 'display',
		'country-material-opacity': 'display',
		'projection-start': 'display',
		'projection-end': 'display',
		'projection-percent': 'display',
		'country-interior-spacing': 'country-topology',
		'country-extrusion': 'country-topology',
	};

	let rebuildQueued = false;
	let pendingTier: RebuildTier | null = null;

	async function applyBoundary(boundaryStage: string, reason: string): Promise<void> {
		const context = buildLayerContext();
		if (!context || !layerState || !dataset) return;
		const descriptors = buildLayerDescriptors(context, activeYear);
		const boundary = { stage: boundaryStage, reason } as unknown as ComputeReplayBoundary;
		await withStep(`layers:${boundaryStage}(${reason})`, () =>
			applyBoundaryToLayers(layerState!, boundary, descriptors),
		() => ({ cities: dataset?.cities.length }));
	}

	async function flushRebuild(): Promise<void> {
		const tier = pendingTier;
		pendingTier = null;
		rebuildQueued = false;
		if (disposed || !tier || !dataset) return;

		if (tier === 'dataset-context') {
			const coneEngine = getConeGpuEngineSync();
			if (coneEngine) {
				computeContext = await withStep('compute:dataset-context', () =>
					prepareDatasetContext(
						dataset!,
						coneSectorCount,
						coneNeighborLimit,
						coneEngine,
						coneAngularPrecisionToSampleCount(coneAngularPrecision),
					),
				() => ({ cities: dataset?.cities.length }));
				derivedConeLengthKm = computeContext.staticTown.coneLengthMeters / 1000;
			}
			await applyBoundary('static-town-precompute', 'settings-change');
			return;
		}
		if (tier === 'topology') {
			await applyBoundary('static-town-precompute', 'topology-change');
			return;
		}
		if (tier === 'country-topology') {
			await applyBoundary('final-countries', 'country-settings');
			return;
		}
		if (tier === 'final') {
			await applyBoundary('final-cones-precompute', 'settings-change');
			return;
		}
		await applyBoundary('final-cones-precompute', 'display');
	}

	function scheduleTopologyRebuild(reason: string): void {
		const tier = REASON_TIER[reason] ?? 'final';
		pendingTier = pendingTier ? (TIER_RANK[tier] >= TIER_RANK[pendingTier] ? tier : pendingTier) : tier;
		if (rebuildQueued || disposed) return;
		rebuildQueued = true;
		void Promise.resolve().then(() => flushRebuild());
	}
	function scheduleDisplayRebuild(reason: string): void {
		scheduleTopologyRebuild(reason);
	}

	// Replay boundaries coming from compute internals are forwarded and applied to layers.
	replayBoundaryEmitter.on((boundary) => {
		if (disposed) return;
		void withStep(`replay:${boundary.stage}`, async () => {
			const context = buildLayerContext();
			if (!context || !layerState) return;
			const descriptors = buildLayerDescriptors(context, activeYear);
			await applyBoundaryToLayers(layerState, boundary, descriptors);
		});
	});

	// Internal pipeline events (raw-cones pending…) surfaced to the shell.
	setPipelineEventForwarding(pipelineEventEmitter);

	return core;
}

function coneAngularPrecisionToSampleCount(precisionDeg: 1 | 5 | 15 | 30): number {
	return angularPrecisionDegToAzimuthSampleCount(precisionDeg);
}

function evaluateFilter(city: Record<string, unknown>, filter: QueryExpression['filters'][number]): boolean {
	const raw = city[filter.fieldKey];
	switch (filter.comparator) {
		case 'empty': return raw === undefined || raw === null || raw === '';
		case 'not empty': return !(raw === undefined || raw === null || raw === '');
		case 'in': {
			const list = String(filter.value ?? '').split(',').map((s) => s.trim());
			return list.includes(String(raw));
		}
		default: break;
	}
	if (raw === undefined || raw === null) return false;
	if (typeof raw === 'number' && typeof filter.value === 'number') {
		switch (filter.comparator) {
			case '<': return raw < filter.value;
			case '<=': return raw <= filter.value;
			case '>': return raw > filter.value;
			case '>=': return raw >= filter.value;
			case '=': return raw === filter.value;
			case '<>': return raw !== filter.value;
		}
	}
	const left = String(raw);
	const right = String(filter.value ?? '');
	switch (filter.comparator) {
		case '=': return left === right;
		case '<>': return left !== right;
		case '<': return left < right;
		case '<=': return left <= right;
		case '>': return left > right;
		case '>=': return left >= right;
		default: return false;
	}
}

function setPipelineEventForwarding(emitter: EventEmitter<{ readonly type: string; readonly pending: boolean }>): void {
	void emitter; // wired by concrete compute backends through the event bus in a later iteration
}
