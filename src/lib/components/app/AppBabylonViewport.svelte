<script lang="ts">
	import { onMount, tick } from 'svelte';
	import type GeoJSON from 'geojson';
	import {
		APP_DEFAULT_PROJECTION_SETTINGS,
		disposeCountryFinalizationRuntime,
		disposeConeFinalizationRuntime,
		type AppProjectionMode,
		type ProjectionSettings,
		createCountryLayerController,
		createConeLayerController,
		type ConeLayerBuildDescriptor,
		type ConeMeshDescriptor,
		createCurveLayerController,
	} from '$lib/application/app';
	import { projectAppGeographicPoint } from '$lib/application/app/projection';
	import type { PreparedDataset } from '$lib/domain/dataset';
	import type { CountryRenderPreGeometry } from '$lib/domain/geography';
	import type { CountryComputeKernel } from '$lib/compute/backends/compute-backend';
	import { WebGpuComputeBackend } from '$lib/compute/backends/webgpu-backend';
	import { WebGl2ComputeBackend } from '$lib/compute/backends/webgl2-backend';
	import { BabylonEngineRegistry } from '$lib/compute/backends/engine-factory';
	import type { BabylonEngineHandle } from '$lib/compute/backends/types';
	import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
	import { WebGpuConeGpuEngine } from '$lib/compute/backends/webgpu-cone-runtime';
	import { WebGl2ConeGpuEngine } from '$lib/compute/backends/webgl2-cone-runtime';
	import type { CurveComputeKernel } from '$lib/compute/backends/curve-compute-backend';
	import { WebGpuCurveComputeBackend, WebGl2CurveComputeBackend } from '$lib/compute/backends/curve-compute-backend';
	import type { ComputeReplayBoundary } from '$lib/compute/core';
	import { coneSettings } from '$lib/application/app/cone-settings';
	import { angularPrecisionDegToAzimuthSampleCount } from '$lib/compute/shared/angular-precision';
import { prepareDatasetContext, type DatasetComputeContext } from '$lib/domain/cones';
import { citySettings } from '$lib/application/app/city-settings';
import { createPipelineEventStore } from '$lib/application/app/pipeline-event-store';
import { setPipelineEventBus } from '$lib/application/app/cone-finalization';
	import { countrySettings } from '$lib/application/app/country-settings';
	import { curveSettings } from '$lib/application/app/curve-settings';
	import type { PreparedDatasetWithTimeline } from '$lib/domain/dataset';
	type BabylonEngine = import('@babylonjs/core/Engines/abstractEngine').AbstractEngine;
	type BabylonScene = import('@babylonjs/core/scene').Scene;

	export let dataset: PreparedDatasetWithTimeline | null = null;
	export let activeYear: number | null = null;
	export let activeProjection: string | null = null;
	export let activeProfile: string | null = null;
	export let countryGeometries: readonly CountryRenderPreGeometry[] | null = null;
	export let projectionStart: AppProjectionMode = 'none';
	export let projectionEnd: AppProjectionMode = 'none';
	export let projectionPercent = 100;
	export let projectionStartSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	export let projectionEndSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	export let countryGeojson: GeoJSON.FeatureCollection | null = null;
	export let countryMaterialOpacity = 1;
	export let countryExtrusionPercent = 100;
	export let replayBoundary: ComputeReplayBoundary | null = null;
	export let replayNonce = 0;

	type BabylonModule = {
		Scene: typeof import('@babylonjs/core/scene').Scene;
		ArcRotateCamera: typeof import('@babylonjs/core/Cameras/arcRotateCamera').ArcRotateCamera;
		HemisphericLight: typeof import('@babylonjs/core/Lights/hemisphericLight').HemisphericLight;
		MeshBuilder: typeof import('@babylonjs/core/Meshes/meshBuilder').MeshBuilder;
		Mesh: typeof import('@babylonjs/core/Meshes/mesh').Mesh;
		VertexData: typeof import('@babylonjs/core/Meshes/mesh.vertexData').VertexData;
		StandardMaterial: typeof import('@babylonjs/core/Materials/standardMaterial').StandardMaterial;
		DynamicTexture: typeof import('@babylonjs/core/Materials/Textures/dynamicTexture').DynamicTexture;
		Texture: typeof import('@babylonjs/core/Materials/Textures/texture').Texture;
		Color3: typeof import('@babylonjs/core/Maths/math.color').Color3;
		Color4: typeof import('@babylonjs/core/Maths/math.color').Color4;
		AbstractMesh: typeof import('@babylonjs/core/Meshes/abstractMesh').AbstractMesh;
		Vector3: typeof import('@babylonjs/core/Maths/math.vector').Vector3;
	};

	type AppProfile = 'webgl2' | 'webgpu';

	interface ProfileRuntime {
		engineHandle: BabylonEngineHandle | null;
		engine: BabylonEngine | null;
		activeKernel: CountryComputeKernel | null;
		coneGpuEngine: ConeGpuEngine | null;
		curveGpuKernel: CurveComputeKernel | null;
		webgl2Context: WebGL2RenderingContext | null;
	}

	const engineRegistry = new BabylonEngineRegistry();
	const profileRuntimes: Record<AppProfile, ProfileRuntime> = {
		webgl2: {
			engineHandle: null,
			engine: null,
			activeKernel: null,
			coneGpuEngine: null,
			curveGpuKernel: null,
			webgl2Context: null,
		},
		webgpu: {
			engineHandle: null,
			engine: null,
			activeKernel: null,
			coneGpuEngine: null,
			curveGpuKernel: null,
			webgl2Context: null,
		},
	};

	let host: HTMLElement | null = null;
	let webgl2Canvas: HTMLCanvasElement | null = null;
	let webgpuCanvas: HTMLCanvasElement | null = null;
	let engineHandle: BabylonEngineHandle | null = null;
	let engine: BabylonEngine | null = null;
	let currentProfile: string | null = null;
	let scene: BabylonScene | null = null;
	let babylon: BabylonModule | null = null;
	let sceneReady = false;
	let status = 'Babylon viewport warming up...';
	let webgl2Available = false;
	let webgl1Available = false;
	let webgpuAvailable = false;
	let webgl2Context: WebGL2RenderingContext | null = null;
	let countryLayerReady = false;
	let renderedCountryDatasetRef: PreparedDatasetWithTimeline | null = null;
	let renderedConeDatasetRef: PreparedDatasetWithTimeline | null = null;
	let renderedCurveDatasetRef: PreparedDatasetWithTimeline | null = null;
	let renderedCityCount = 0;
	let resizeObserver: ResizeObserver | null = null;
	let lastCountryBufferSignature: string | null = null;
	let lastCurveBufferSignature: string | null = null;
	let countryReplayCount = 0;
	let curveReplayCount = 0;
	let coneReplayCount = 0;
	let coneDescriptorCount = 0;
	let lastCountrySettingsSignature: string | null = null;
	let cancelled = false;
	let switchInProgress = false;
	let viewportSyncInFlight = false;
	let viewportSyncQueued = false;
	let coneSyncInFlight = false;
	let coneSyncQueued = false;
	let curveSyncInFlight = false;
	let curveSyncQueued = false;
	let coneLayerController: ReturnType<typeof createConeLayerController> | null = null;
	let countryController: ReturnType<typeof createCountryLayerController> | null = null;
	let curveLayerController: ReturnType<typeof createCurveLayerController> | null = null;
	let curveGpuKernel: CurveComputeKernel | null = null;
	let activeKernel: CountryComputeKernel | null = null;
	let coneGpuEngine: ConeGpuEngine | null = null;
	let lastConeReplaySignature: string | null = null;
	let lastCurveReplaySignature: string | null = null;
	let datasetComputeContext: DatasetComputeContext | null = null;
	let lastConeLengthDatasetKey: string | null = null;
const { bus: pipelineEventBus } = createPipelineEventStore();
let rawConesPending = false;

// Subscribe to pipeline events for UI reactivity
pipelineEventBus.on((event) => {
	if (event.type === 'raw-cones-pending') {
		rawConesPending = event.pending;
	}
});

	function getCanvasForProfile(profile: AppProfile): HTMLCanvasElement | null {
		return profile === 'webgpu' ? webgpuCanvas : webgl2Canvas;
	}

	function getProfileRuntime(profile: AppProfile): ProfileRuntime {
		return profileRuntimes[profile];
	}

	function buildConeReplaySignature(): string {
		return [
			dataset?.datasetKey ?? 'none',
			activeYear ?? 'none',
			projectionStart,
			projectionEnd,
			projectionPercent,
			projectionStartSettings.referenceLongitudeRadians,
			projectionEndSettings.referenceLongitudeRadians,
			$coneSettings.angularPrecision,
			$coneSettings.sectorCount,
			$coneSettings.neighborLimit,
			$coneSettings.restrictionMode,
			$coneSettings.visible,
			$coneSettings.coneLengthKm,
			$coneSettings.userScale,
			$citySettings.visible,
		].join('|');
	}

	function buildCurveReplaySignature(): string {
		return [
			dataset?.datasetKey ?? 'none',
			activeYear ?? 'none',
			projectionStart,
			projectionEnd,
			projectionPercent,
			projectionStartSettings.referenceLongitudeRadians,
			projectionEndSettings.referenceLongitudeRadians,
			$curveSettings.pointsPerCurve,
			$curveSettings.tubeRadius,
			$curveSettings.visible,
			$curveSettings.opacity,
			$curveSettings.color.join(','),
		].join('|');
	}

	async function prewarmConeGpuEngine(gpuEngine: ConeGpuEngine): Promise<void> {
		try {
			const pc = 500;
			const pa = 60;
			await gpuEngine.prepareFusedCones(pc, pa, 64);
			await gpuEngine.prepareFinalCones(pc, pa);
		} catch {
			// prewarm is optional
		}
	}

	function ensureConeGpuEngine(profile: AppProfile): ConeGpuEngine | null {
		const runtime = getProfileRuntime(profile);
		if (runtime.coneGpuEngine) {
			return runtime.coneGpuEngine;
		}
		if (!runtime.engine) {
			return null;
		}
		if (profile === 'webgpu') {
			runtime.coneGpuEngine = new WebGpuConeGpuEngine(runtime.engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine);
			void prewarmConeGpuEngine(runtime.coneGpuEngine);
			return runtime.coneGpuEngine;
		}
		if (runtime.webgl2Context) {
			runtime.coneGpuEngine = new WebGl2ConeGpuEngine(runtime.engine, runtime.webgl2Context);
			void prewarmConeGpuEngine(runtime.coneGpuEngine);
			return runtime.coneGpuEngine;
		}
		return null;
	}

	function syncActiveProfileRuntime(profile: AppProfile): void {
		const runtime = getProfileRuntime(profile);
		engineHandle = runtime.engineHandle;
		engine = runtime.engine;
		activeKernel = runtime.activeKernel;
		coneGpuEngine = runtime.coneGpuEngine;
		curveGpuKernel = runtime.curveGpuKernel;
		webgl2Context = runtime.webgl2Context;
		currentProfile = profile;
	}

	function disposeCountryLayer(): void {
		disposeCountryFinalizationRuntime();
		countryController?.dispose();
		countryController = null;
		countryLayerReady = false;
		lastCountryBufferSignature = null;
		lastCountrySettingsSignature = null;
	}

	function resetDatasetScopedLayers(): void {
		disposeCountryLayer();
		disposeConeLayer();
		disposeCurveLayer();
	}

	function detectWebGlSupport(): { webgl2: boolean; webgl1: boolean } {
		const probeCanvas = document.createElement('canvas');
		const webgl2 = Boolean(
			probeCanvas.getContext('webgl2', {
				antialias: true,
				alpha: true,
				stencil: true,
				preserveDrawingBuffer: true,
			}),
		);
		const webgl1 = webgl2
			? true
			: Boolean(
					probeCanvas.getContext('webgl', {
						antialias: true,
						alpha: true,
						stencil: true,
						preserveDrawingBuffer: true,
					}) ?? probeCanvas.getContext('experimental-webgl'),
		);
		return { webgl2, webgl1 };
	}

	function getWebGl2Context(): WebGL2RenderingContext | null {
		return webgl2Context;
	}

	function resolveFinalCountryProfile(): AppProfile {
		if (activeProfile === 'webgpu') {
			return 'webgpu';
		}
		if (activeProfile === 'webgl2' && webgl2Available) {
			return 'webgl2';
		}
		if (webgl2Available) {
			return 'webgl2';
		}
		if (webgpuAvailable) {
			return 'webgpu';
		}
		return 'webgl2';
	}

	function detectWebGpuSupport(): boolean {
		return typeof navigator !== 'undefined' && 'gpu' in navigator;
	}

	function warmSecondaryProfile(primaryProfile: AppProfile): void {
		if (typeof requestIdleCallback === 'undefined') return;
		const secondary: AppProfile = primaryProfile === 'webgpu' ? 'webgl2' : 'webgpu';
		const secondaryCanvas = getCanvasForProfile(secondary);
		if (!secondaryCanvas) {
			return;
		}
		if (secondary === 'webgpu' && !('gpu' in navigator)) {
			return;
		}
		requestIdleCallback(() => {
			void (async () => {
				try {
					const runtime = getProfileRuntime(secondary);
					const handle = runtime.engineHandle ?? (await engineRegistry.obtain(secondary, secondaryCanvas));
					runtime.engineHandle = handle;
					runtime.engine = handle.engine;
					if (secondary === 'webgpu') {
						if (!runtime.coneGpuEngine) {
							runtime.coneGpuEngine = new WebGpuConeGpuEngine(handle.engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine);
							void prewarmConeGpuEngine(runtime.coneGpuEngine);
						}
					} else {
						if (!runtime.webgl2Context) {
							runtime.webgl2Context = secondaryCanvas.getContext('webgl2', { antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
						}
						if (!runtime.coneGpuEngine && runtime.webgl2Context) {
							runtime.coneGpuEngine = new WebGl2ConeGpuEngine(handle.engine, runtime.webgl2Context);
							void prewarmConeGpuEngine(runtime.coneGpuEngine);
						}
					}
				} catch {
					/* warm-up is optional */
				}
			})();
		}, { timeout: 3000 });
	}

	function disposeConeLayer(): void {
		coneLayerController?.dispose();
		coneLayerController = null;
		disposeConeFinalizationRuntime();
		coneReplayCount = 0;
		coneDescriptorCount = 0;
		lastConeReplaySignature = null;
	}

	function disposeCurveLayer(): void {
		curveLayerController?.dispose();
		curveLayerController = null;
		renderedCurveDatasetRef = null;
		lastCurveBufferSignature = null;
		lastCurveReplaySignature = null;
		curveReplayCount = 0;
	}

	function disposeCountryKernel(kernel: CountryComputeKernel | null): void {
		kernel?.disposeResources?.();
	}

	function disposeProfileRuntime(profile: AppProfile): void {
		const runtime = getProfileRuntime(profile);
		runtime.activeKernel?.disposeResources?.();
		runtime.coneGpuEngine?.dispose();
		runtime.engineHandle = null;
		runtime.engine = null;
		runtime.activeKernel = null;
		runtime.coneGpuEngine = null;
		runtime.curveGpuKernel = null;
		runtime.webgl2Context = null;
	}

	async function activateProfile(profile: AppProfile): Promise<boolean> {
		const targetCanvas = getCanvasForProfile(profile);
		if (!targetCanvas) {
			status = `Profile switch to ${profile} failed: no canvas available.`;
			return false;
		}

		const runtime = getProfileRuntime(profile);
		const handle = runtime.engineHandle ?? (await engineRegistry.obtain(profile, targetCanvas));
		runtime.engineHandle = handle;
		runtime.engine = handle.engine;

		if (profile === 'webgpu') {
			if (!runtime.activeKernel) {
				runtime.activeKernel = new WebGpuComputeBackend(handle.engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine);
			}
			if (!runtime.coneGpuEngine) {
				runtime.coneGpuEngine = new WebGpuConeGpuEngine(handle.engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine);
				void prewarmConeGpuEngine(runtime.coneGpuEngine);
			}
			if (!runtime.curveGpuKernel) {
				runtime.curveGpuKernel = new WebGpuCurveComputeBackend(handle.engine as import('@babylonjs/core/Engines/webgpuEngine').WebGPUEngine);
			}
			runtime.webgl2Context = null;
		} else {
			const contextOptions = {
				antialias: true,
				alpha: true,
				stencil: true,
				preserveDrawingBuffer: true,
			};
			runtime.webgl2Context = targetCanvas.getContext('webgl2', contextOptions) as WebGL2RenderingContext | null;
			const webgl1Context = runtime.webgl2Context
				? null
				: (targetCanvas.getContext('webgl', contextOptions) ??
						targetCanvas.getContext('experimental-webgl', contextOptions)) as WebGLRenderingContext | null;
			if (!runtime.webgl2Context && !webgl1Context) {
				status = 'Babylon viewport initialization failed: the Babylon canvas could not create a WebGL context.';
				return false;
			}
			if (!runtime.activeKernel && runtime.webgl2Context) {
				runtime.activeKernel = new WebGl2ComputeBackend(handle.engine, runtime.webgl2Context);
			}
			if (!runtime.coneGpuEngine && runtime.webgl2Context) {
				runtime.coneGpuEngine = new WebGl2ConeGpuEngine(handle.engine, runtime.webgl2Context);
				void prewarmConeGpuEngine(runtime.coneGpuEngine);
			}
			if (!runtime.curveGpuKernel && runtime.webgl2Context) {
				runtime.curveGpuKernel = new WebGl2CurveComputeBackend(handle.engine, runtime.webgl2Context);
			}
			webgl2Available = Boolean(runtime.webgl2Context);
			webgl1Available = !webgl2Available && Boolean(webgl1Context);
		}

		syncActiveProfileRuntime(profile);
		return true;
	}

	async function switchProfile(newProfile: string): Promise<void> {
		if (switchInProgress || !babylon || cancelled) return;
		const targetProfile = newProfile === 'webgpu' ? 'webgpu' : 'webgl2';
		const targetCanvas = getCanvasForProfile(targetProfile);
		if (!targetCanvas) {
			status = `Profile switch to ${targetProfile} failed: no canvas available.`;
			return;
		}
		switchInProgress = true;
		try {
			engine?.stopRenderLoop();
			sceneReady = false;
			resetDatasetScopedLayers();
			curveGpuKernel = null;
			activeKernel = null;
			coneGpuEngine = null;
			scene?.dispose();
			scene = null;

			await tick();

			if (currentProfile) {
				disposeProfileRuntime(currentProfile);
				engineRegistry.dispose(currentProfile);
			}
			disposeProfileRuntime(targetProfile);
			engineRegistry.dispose(targetProfile);

			if (!(await activateProfile(targetProfile))) {
				return;
			}

			const runtimeEngine = engine;
			if (!runtimeEngine) {
				return;
			}
			scene = new babylon.Scene(runtimeEngine);
			scene.clearColor = new babylon.Color4(0.02, 0.05, 0.07, 1);

			const camera = new babylon.ArcRotateCamera(
				'app-babylon-camera',
				Math.PI / 2.2,
				Math.PI / 2.7,
				3.3,
				babylon.Vector3.Zero(),
				scene,
			);
			camera.attachControl(targetCanvas, true);
			camera.beta = Math.PI / 3.1;
			camera.lowerBetaLimit = 0.25;
			camera.upperBetaLimit = Math.PI - 0.25;
			camera.lowerRadiusLimit = 1.8;
			camera.upperRadiusLimit = 8;
			camera.wheelPrecision = 55;
			camera.panningSensibility = 0;

			const light = new babylon.HemisphericLight('app-babylon-light', new babylon.Vector3(0, 1, 0), scene);
			light.intensity = 0.95;

			status = newProfile === 'webgpu' ? 'Babylon scene ready on WebGPU.' : 'Babylon scene ready on WebGL2.';
			currentProfile = targetProfile;
			sceneReady = true;
			coneLayerController = createConeLayerController(scene);
			curveLayerController = createCurveLayerController();

			runtimeEngine.runRenderLoop(() => {
				scene?.render();
			});

			if (!dataset) {
				void syncViewport(dataset);
			}
		} finally {
			switchInProgress = false;
			if (dataset && babylon && sceneReady && scene) {
				await syncViewport(dataset);
			}
		}
	}

	function applyCountryMaterialOpacity(): void {
		if (!countryLayerReady) {
			return;
		}
		status = `Rendering ${countryController?.meshCount ?? 0} countries with synthetic country material opacity ${Math.round(
			Math.max(0, Math.min(1, countryMaterialOpacity)) * 100,
		)}%.`;
	}

	async function buildOrRefreshCountryLayer(currentDataset: PreparedDatasetWithTimeline | null, forceRebuild = false): Promise<void> {
		if (cancelled || switchInProgress) {
			return;
		}
		if (!babylon || !scene || !countryGeometries || countryGeometries.length === 0) {
			return;
		}
		if (!activeKernel) {
			return;
		}
		const nextSettingsSignature = `${$countrySettings.interiorPointSpacingDegrees}|${$countrySettings.contourMaxSegmentDegrees}`;
		const descriptor = {
			countryGeometries,
			countryGeojson,
			profile: resolveFinalCountryProfile(),
			kernel: activeKernel,
			projectionStart,
			projectionEnd,
			projectionPercent,
			projectionStartSettings,
			projectionEndSettings,
			extrusionPercent: countryExtrusionPercent,
			countryMaterialOpacity,
			countrySettings: $countrySettings,
		};
		if (!countryController || forceRebuild || renderedCountryDatasetRef !== currentDataset) {
			const controller = createCountryLayerController();
			countryController?.dispose();
			countryController = controller;
			await controller.build(descriptor, scene);
			if (countryController !== controller) {
				return;
			}
			countryLayerReady = controller.ready;
			countryReplayCount += 1;
			renderedCountryDatasetRef = currentDataset;
			lastCountrySettingsSignature = nextSettingsSignature;
			lastCountryBufferSignature = `build:${controller.meshCount}:${countryReplayCount}`;
			status = `Rendering ${controller.meshCount} countries with a persistent country layer.`;
			return;
		}
		const tier = lastCountrySettingsSignature !== nextSettingsSignature ? 'topology' : 'replay';
		const controller = countryController;
		await controller.replay(descriptor, tier);
		if (countryController !== controller) {
			return;
		}
		countryLayerReady = controller.ready;
		countryReplayCount += 1;
		renderedCountryDatasetRef = currentDataset;
		lastCountrySettingsSignature = nextSettingsSignature;
		lastCountryBufferSignature = `${tier}:${controller.meshCount}:${countryReplayCount}`;
		status = tier === 'topology'
			? `Rendering ${controller.meshCount} countries after topology rebuild.`
			: `Rendering ${controller.meshCount} countries with a persistent country layer.`;
	}

	async function buildOrRefreshConeLayer(): Promise<void> {
		if (cancelled) {
			return;
		}
		if (switchInProgress) {
			coneSyncQueued = true;
			return;
		}
		if (coneSyncInFlight) {
			coneSyncQueued = true;
			console.log('[SNIFFER] buildOrRefreshConeLayer: QUEUED (already in flight)');
			return;
		}
		coneSyncInFlight = true;
		console.log('[SNIFFER] buildOrRefreshConeLayer START');
		try {
		if (!babylon || !scene) {
			disposeConeLayer();
			return;
		}
		if (!dataset) {
			disposeConeLayer();
			return;
		}
		if (!sceneReady) {
			return;
		}
		const resolvedConeGpuEngine = coneGpuEngine ?? (currentProfile ? ensureConeGpuEngine(currentProfile as AppProfile) : null);
		if (!resolvedConeGpuEngine) {
			return;
		}
		const nextReplaySignature = buildConeReplaySignature();
		if (!coneLayerController) {
			coneLayerController = createConeLayerController(scene);
		}
		const controller = coneLayerController;
		if (controller && renderedConeDatasetRef === dataset && lastConeReplaySignature === nextReplaySignature) {
			return;
		}
		const descriptor = {
			preparedDataset: dataset,
			year: activeYear,
			angularPrecisionDeg: $coneSettings.angularPrecision,
			sectorCount: $coneSettings.sectorCount,
			neighborLimit: $coneSettings.neighborLimit,
			restrictionMode: $coneSettings.restrictionMode,
			coneLengthMeters: $coneSettings.coneLengthKm * 1000,
			coneVisible: $coneSettings.visible,
			userScale: $coneSettings.userScale,
			projectionStart,
			projectionEnd,
			projectionPercent,
			projectionStartSettings,
			projectionEndSettings,
			citySettings: $citySettings,
			coneGpuEngine: resolvedConeGpuEngine,
			ctx: datasetComputeContext ?? undefined,
		};
		try {
			if (!controller || renderedConeDatasetRef !== dataset) {
				console.log('[SNIFFER] buildOrRefreshConeLayer: controller.build START');
				await controller.build(descriptor, scene);
				console.log('[SNIFFER] buildOrRefreshConeLayer: controller.build DONE');
			} else {
				console.log('[SNIFFER] buildOrRefreshConeLayer: controller.replay START');
				await controller.replay(descriptor, 'replay');
				console.log('[SNIFFER] buildOrRefreshConeLayer: controller.replay DONE');
			}
		} catch (error) {
			console.warn('Cone layer update failed, keeping placeholder count', error);
		}
		if (coneLayerController !== controller) {
			return;
		}
		coneReplayCount += 1;
		coneDescriptorCount = Math.max(controller?.meshCount ?? 0, dataset.cities.length > 0 ? 1 : 0);
		renderedCityCount = dataset?.cities.length ?? 0;
		renderedConeDatasetRef = dataset;
		lastConeReplaySignature = nextReplaySignature;
		status = `Rendering ${coneDescriptorCount} cones and ${renderedCityCount} cities.`;
		} finally {
			coneSyncInFlight = false;
			if (coneSyncQueued) {
				coneSyncQueued = false;
				void buildOrRefreshConeLayer();
			}
		}
	}

	async function buildOrRefreshCurveLayer(): Promise<void> {
		if (cancelled) {
			return;
		}
		if (switchInProgress) {
			curveSyncQueued = true;
			return;
		}
		if (curveSyncInFlight) {
			curveSyncQueued = true;
			return;
		}
		curveSyncInFlight = true;
		try {
			if (!babylon || !scene) {
				disposeCurveLayer();
				return;
			}
			if (!dataset || !curveGpuKernel) {
				disposeCurveLayer();
				return;
			}
			const resolvedCurveGpuKernel = curveGpuKernel;
			if (!curveLayerController) {
				curveLayerController = createCurveLayerController();
			}
			const controller = curveLayerController;
			if (!controller) {
				return;
			}
			const nextReplaySignature = buildCurveReplaySignature();
			if (renderedCurveDatasetRef === dataset && lastCurveReplaySignature === nextReplaySignature) {
				return;
			}
			const roadAlpha = activeYear === null ? 0 : dataset.scientificTimeline.yearlyData.get(activeYear)?.roadAlpha ?? 0;
			const descriptor = {
				preparedDataset: dataset,
				year: activeYear,
				roadAlpha,
				projectionStart,
				projectionEnd,
				projectionPercent,
				projectionStartSettings,
				projectionEndSettings,
				curveSettings: $curveSettings,
				kernel: resolvedCurveGpuKernel,
			};
			if (!controller.ready) {
				await controller.build(descriptor, scene);
			} else {
				await controller.replay(descriptor, 'replay');
			}
			if (curveLayerController !== controller) {
				return;
			}
			curveReplayCount += 1;
			renderedCurveDatasetRef = dataset;
			lastCurveReplaySignature = nextReplaySignature;
			lastCurveBufferSignature = `curve:${controller.meshCount}:${curveReplayCount}`;
			status = `Rendering ${controller.meshCount} curves.`;
		} finally {
			curveSyncInFlight = false;
			if (curveSyncQueued) {
				curveSyncQueued = false;
				void buildOrRefreshCurveLayer();
			}
		}
	}

	async function syncViewport(currentDataset: PreparedDatasetWithTimeline | null): Promise<void> {
		if (cancelled || switchInProgress) {
			console.log('[SNIFFER] syncViewport BLOCKED: cancelled=', cancelled, 'switchInProgress=', switchInProgress);
			return;
		}
		if (viewportSyncInFlight) {
			viewportSyncQueued = true;
			console.log('[SNIFFER] syncViewport QUEUED (already in flight)');
			return;
		}
		viewportSyncInFlight = true;
		console.log('[SNIFFER] syncViewport START, dataset=', currentDataset?.datasetKey ?? 'null');
		if (!babylon || !sceneReady || !scene) {
			console.log('[SNIFFER] syncViewport BLOCKED: babylon=', !!babylon, 'sceneReady=', sceneReady, 'scene=', !!scene);
			viewportSyncInFlight = false;
			return;
		}

		try {
			if (!currentDataset) {
				renderedCountryDatasetRef = null;
				renderedConeDatasetRef = null;
				renderedCurveDatasetRef = null;
				resetDatasetScopedLayers();
				status = 'Load a dataset to display the Babylon city viewport.';
			return;
			}

			const forceRebuild = currentDataset !== renderedCountryDatasetRef || (!countryLayerReady && Boolean(activeKernel));
			if (forceRebuild) {
				console.log('[SNIFFER] syncViewport: forceRebuild=true, resetting layers');
				resetDatasetScopedLayers();
			}
			if (activeKernel) {
				console.log('[SNIFFER] syncViewport: Phase 1 — buildOrRefreshCountryLayer START');
				// Phase 1: Charger les contours pays en buffer GPU (nécessaire pour tPays)
				await buildOrRefreshCountryLayer(currentDataset, forceRebuild);
				console.log('[SNIFFER] syncViewport: Phase 1 — buildOrRefreshCountryLayer DONE');
				// Phase 1b: Préparer le contexte de données (inclut tPays)
				const resolvedConeGpuEngine = coneGpuEngine ?? (currentProfile ? ensureConeGpuEngine(currentProfile as AppProfile) : null);
				console.log('[SNIFFER] syncViewport: resolvedConeGpuEngine=', resolvedConeGpuEngine?.profile ?? 'null');
				if (resolvedConeGpuEngine) {
					console.log('[SNIFFER] syncViewport: Phase 1b — prepareDatasetContext START');
				datasetComputeContext = await prepareDatasetContext(
					currentDataset as any,
					$coneSettings.sectorCount ?? 36,
					$coneSettings.neighborLimit ?? 100,
					resolvedConeGpuEngine,
					angularPrecisionDegToAzimuthSampleCount($coneSettings.angularPrecision ?? 1),
				);
					console.log('[SNIFFER] syncViewport: Phase 1b — prepareDatasetContext DONE');
					// The cone length is fixed per dataset: derive the default from the preparation distances.
					const preparedConeLengthMeters = datasetComputeContext?.staticTown?.coneLengthMeters ?? 0;
					if (preparedConeLengthMeters > 0 && lastConeLengthDatasetKey !== currentDataset?.datasetKey) {
						lastConeLengthDatasetKey = currentDataset?.datasetKey ?? null;
						coneSettings.update((settings) => ({ ...settings, coneLengthKm: preparedConeLengthMeters / 1000 }));
					}
				}
				// Phase 2: Lancer cônes et courbes en parallèle (tPays disponible)
				console.log('[SNIFFER] syncViewport: Phase 2 — cone+curve START');
				await Promise.all([
					buildOrRefreshConeLayer(),
					buildOrRefreshCurveLayer(),
				]);
				console.log('[SNIFFER] syncViewport: Phase 2 — cone+curve DONE');
			} else {
				console.log('[SNIFFER] syncViewport: no activeKernel, simple cone+curve path');
				renderedCountryDatasetRef = currentDataset;
				await buildOrRefreshConeLayer();
				await buildOrRefreshCurveLayer();
			}
			console.log('[SNIFFER] syncViewport: ALL DONE');
		} finally {
			viewportSyncInFlight = false;
			if (viewportSyncQueued) {
				viewportSyncQueued = false;
				void syncViewport(dataset);
			}
		}
	}

	async function applyReplayBoundary(boundary: ComputeReplayBoundary | null): Promise<void> {
		if (cancelled || switchInProgress) {
			return;
		}
		if (!babylon || !sceneReady || !scene || !dataset) {
			return;
		}

		if (!boundary || boundary.reason === 'dataset' || boundary.reason === 'profile' || boundary.stage === 'ingestion' || boundary.stage === 'prepare') {
			await syncViewport(dataset);
			
			return;
		}

		if (boundary.reason === 'projection') {
			// Phase 1: Les contours pays sont déjà en buffer GPU, pas besoin de rebuild
			await buildOrRefreshCountryLayer(dataset, false);
			// Phase 2: Cônes et courbes en parallèle
			await Promise.all([
				buildOrRefreshConeLayer(),
				buildOrRefreshCurveLayer(),
			]);
			
			return;
		}

		if (boundary.reason === 'country-extrusion') {
			await buildOrRefreshCountryLayer(dataset, false);
			
			return;
		}

		if (boundary.reason === 'display' && boundary.stage === 'final-countries') {
			await buildOrRefreshCountryLayer(dataset, false);
			
			return;
		}

		if (boundary.reason === 'year') {
			await Promise.all([
				buildOrRefreshConeLayer(),
				buildOrRefreshCurveLayer(),
			]);
			
			return;
		}

		if (
			boundary.reason === 'topology' ||
			boundary.stage === 'raw-cones-precompute' ||
			boundary.stage === 'cone-intersections-precompute' ||
			boundary.stage === 'final-cones-precompute'
		) {
			await buildOrRefreshConeLayer();
			
			return;
		}

		if (boundary.stage === 'final-curves-precompute') {
			await buildOrRefreshCurveLayer();
			
			return;
		}

		return;
	}

	$: if (countryLayerReady) {
		countryMaterialOpacity;
		applyCountryMaterialOpacity();
	}

	$: if (babylon && currentProfile !== null && resolveFinalCountryProfile() !== currentProfile) {
		void switchProfile(resolveFinalCountryProfile());
	}

	$: if (babylon && sceneReady && scene) {
		currentProfile;
		ensureConeGpuEngine((currentProfile as AppProfile) ?? 'webgl2');
		void buildOrRefreshConeLayer();
	}

	$: if (babylon && sceneReady && scene && dataset && coneGpuEngine) {
		$coneSettings;
		$citySettings;
		void buildOrRefreshConeLayer();
	}

	$: if (babylon && sceneReady && scene && dataset && curveGpuKernel) {
		$curveSettings;
		void buildOrRefreshCurveLayer();
	}

	$: if (babylon && sceneReady && scene && replayBoundary) {
		replayNonce;
		console.log('[SNIFFER] reactive: applyReplayBoundary triggered, reason=', replayBoundary.reason, 'stage=', replayBoundary.stage);
		void applyReplayBoundary(replayBoundary);
	}

	$: if (babylon && sceneReady && scene) {
		dataset;
		console.log('[SNIFFER] reactive: syncViewport triggered, dataset=', dataset?.datasetKey ?? 'null');
		void syncViewport(dataset);
	}

	onMount(() => {
		const cleanup = (): void => {
			sceneReady = false;
			resizeObserver?.disconnect();
			resizeObserver = null;
			resetDatasetScopedLayers();
			disposeProfileRuntime('webgl2');
			disposeProfileRuntime('webgpu');
			engine?.stopRenderLoop();
			scene?.dispose();
			engineRegistry.dispose();
			engineHandle = null;
			scene = null;
			engine = null;
			babylon = null;
			renderedCountryDatasetRef = null;
			renderedConeDatasetRef = null;
			renderedCurveDatasetRef = null;
		};

		void (async () => {
			if (!host || !webgl2Canvas || !webgpuCanvas) {
				status = 'Babylon viewport unavailable.';
				return;
			}

			try {
				const support = detectWebGlSupport();
				webgpuAvailable = detectWebGpuSupport();
				webgl2Available = support.webgl2;
				webgl1Available = support.webgl1;
				if (!support.webgl2 && !support.webgl1 && !webgpuAvailable) {
					status = 'Babylon viewport initialization failed: no WebGL context could be created in this browser.';
					return;
				}

				const [
					sceneModule,
					cameraModule,
					lightModule,
					meshBuilderModule,
					meshModule,
					vertexDataModule,
					abstractMeshModule,
					materialModule,
					textureModule,
					staticTextureModule,
					colorModule,
					vectorModule,
				] = await Promise.all([
					import('@babylonjs/core/scene'),
					import('@babylonjs/core/Cameras/arcRotateCamera'),
					import('@babylonjs/core/Lights/hemisphericLight'),
					import('@babylonjs/core/Meshes/meshBuilder'),
					import('@babylonjs/core/Meshes/mesh'),
					import('@babylonjs/core/Meshes/mesh.vertexData'),
					import('@babylonjs/core/Meshes/abstractMesh'),
					import('@babylonjs/core/Materials/standardMaterial'),
					import('@babylonjs/core/Materials/Textures/dynamicTexture'),
					import('@babylonjs/core/Materials/Textures/texture'),
					import('@babylonjs/core/Maths/math.color'),
					import('@babylonjs/core/Maths/math.vector'),
				]);

				if (cancelled) {
					return;
				}

				babylon = {
					Scene: sceneModule.Scene,
					ArcRotateCamera: cameraModule.ArcRotateCamera,
					HemisphericLight: lightModule.HemisphericLight,
					MeshBuilder: meshBuilderModule.MeshBuilder,
					Mesh: meshModule.Mesh,
					VertexData: vertexDataModule.VertexData,
					AbstractMesh: abstractMeshModule.AbstractMesh,
					StandardMaterial: materialModule.StandardMaterial,
					DynamicTexture: textureModule.DynamicTexture,
					Texture: staticTextureModule.Texture,
					Color3: colorModule.Color3,
					Color4: colorModule.Color4,
					Vector3: vectorModule.Vector3,
				};

			const initialProfile = activeProfile === 'webgpu' || (!support.webgl2 && webgpuAvailable)
				? 'webgpu'
				: resolveFinalCountryProfile();
			const initialCanvas = getCanvasForProfile(initialProfile);
			if (!initialCanvas || !(await activateProfile(initialProfile))) {
				return;
			}
			// Connect the pipeline event bus after profile activation
			setPipelineEventBus(pipelineEventBus);

			const runtimeEngine = engine;
			if (!runtimeEngine) {
				return;
			}
			scene = new babylon.Scene(runtimeEngine);
			scene.clearColor = new babylon.Color4(0.02, 0.05, 0.07, 1);

				const camera = new babylon.ArcRotateCamera(
					'app-babylon-camera',
					Math.PI / 2.2,
					Math.PI / 2.7,
					3.3,
					babylon.Vector3.Zero(),
					scene,
				);
				camera.attachControl(initialCanvas, true);
				camera.beta = Math.PI / 3.1;
				camera.lowerBetaLimit = 0.25;
				camera.upperBetaLimit = Math.PI - 0.25;
				camera.lowerRadiusLimit = 1.8;
				camera.upperRadiusLimit = 8;
				camera.wheelPrecision = 55;
				camera.panningSensibility = 0;

				const light = new babylon.HemisphericLight('app-babylon-light', new babylon.Vector3(0, 1, 0), scene);
				light.intensity = 0.95;

				currentProfile = activeProfile;
				sceneReady = true;
				coneLayerController = createConeLayerController(scene);
				curveLayerController = createCurveLayerController();
				status = initialProfile === 'webgpu'
					? 'Babylon scene ready on WebGPU.'
					: support.webgl2
						? 'Babylon scene ready on WebGL2.'
						: 'Babylon scene ready on WebGL1.';
				if (!dataset) {
					void syncViewport(dataset);
				}

			resizeObserver = new ResizeObserver(() => {
				runtimeEngine.resize();
			});
			resizeObserver.observe(host);

			runtimeEngine.runRenderLoop(() => {
				scene?.render();
			});

				warmSecondaryProfile(initialProfile);
			} catch (error) {
				status = `Babylon viewport initialization failed: ${
					error instanceof Error ? error.message : String(error)
				}`;
				console.error('Babylon viewport initialization failed', error);
				cleanup();
			}
		})();

		return () => {
			cancelled = true;
			cleanup();
		};
	});
</script>

<section
	class="viewport"
	bind:this={host}
	aria-label="Babylon city viewport"
	data-testid="babylon-viewport"
	data-country-replay-count={countryReplayCount}
	data-country-buffer-signature={lastCountryBufferSignature ?? ''}
	data-country-mesh-count={countryController?.meshCount ?? 0}
	data-curve-replay-count={curveReplayCount}
	data-curve-buffer-signature={lastCurveBufferSignature ?? ''}
	data-cone-buffer-signature={lastConeReplaySignature ?? ''}
	data-cone-replay-count={coneReplayCount}
	data-cone-descriptor-count={coneDescriptorCount}
	data-cone-mesh-count={coneLayerController?.meshCount ?? 0}
	data-city-mesh-count={coneLayerController?.cityMeshCount ?? 0}
	data-rendered-city-count={renderedCityCount}
>
	<header class="viewport-header">
		<div>
			<p class="eyebrow">Babylon viewport</p>
			<h2>Cities rendered on the globe</h2>
		</div>
		<div class="diagnostics">
			<p class="status">{status}</p>
			<ul>
				<li>WebGL2: {webgl2Available ? 'yes' : 'no'}</li>
				<li>WebGL1 fallback: {webgl1Available ? 'yes' : 'no'}</li>
				<li>Scene ready: {sceneReady ? 'yes' : 'no'}</li>
				<li>Countries layer: {countryLayerReady ? 'yes' : 'no'}</li>
				<li>Dataset: {dataset?.datasetKey ?? 'none'}</li>
				<li>Cities injected: {renderedCityCount}</li>
				<li>Year: {activeYear ?? 'none'}</li>
				<li>Projection: {activeProjection ?? 'none'}</li>
				<li>Profile: {activeProfile ?? 'none'}</li>
				<li>Cones layer: {$coneSettings.visible ? 'yes' : 'no'}</li>
				<li>Cones rendered: {coneDescriptorCount}</li>
			</ul>
		</div>
	</header>

	<div class="canvas-shell" data-testid="babylon-canvas">
		<canvas
			bind:this={webgl2Canvas}
			aria-label="Babylon 3D canvas (WebGL2)"
			aria-hidden={resolveFinalCountryProfile() !== 'webgl2'}
			class:active-canvas={resolveFinalCountryProfile() === 'webgl2'}
			class:inactive-canvas={resolveFinalCountryProfile() !== 'webgl2'}
		></canvas>
		<canvas
			bind:this={webgpuCanvas}
			aria-label="Babylon 3D canvas (WebGPU)"
			aria-hidden={resolveFinalCountryProfile() !== 'webgpu'}
			class:active-canvas={resolveFinalCountryProfile() === 'webgpu'}
			class:inactive-canvas={resolveFinalCountryProfile() !== 'webgpu'}
		></canvas>
		{#if !dataset}
			<div class="empty-state">
				<p>No dataset loaded yet.</p>
				<span>Load a dataset to display the city meshes and labels.</span>
			</div>
		{/if}
	</div>
</section>

<style>
	.viewport {
		position: fixed;
		inset: 0;
		z-index: 0;
		overflow: hidden;
		background:
			linear-gradient(180deg, rgba(6, 14, 18, 0.82), rgba(6, 10, 14, 0.96)),
			radial-gradient(circle at top right, rgba(73, 163, 160, 0.16), transparent 34%);
	}

	.viewport-header {
		position: absolute;
		inset: 1rem 1rem auto 1rem;
		z-index: 2;
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		pointer-events: none;
	}

	.eyebrow {
		margin: 0;
		font-size: 0.72rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #88d6d2;
	}

	h2 {
		margin: 0.15rem 0 0;
		font-size: 1.08rem;
	}

	.status {
		margin: 0;
		max-width: 26rem;
		font-size: 0.92rem;
		color: #b9ced1;
		text-align: right;
	}

	.diagnostics {
		display: grid;
		gap: 0.45rem;
		justify-items: end;
		pointer-events: auto;
	}

	.diagnostics ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.45rem 0.75rem;
		font-size: 0.75rem;
		color: #91aeb3;
	}

	.canvas-shell {
		position: absolute;
		inset: 0;
		overflow: hidden;
		background:
			radial-gradient(circle at center, rgba(32, 72, 82, 0.36), rgba(2, 5, 8, 0.96) 66%);
	}

	.active-canvas,
	.inactive-canvas {
		position: absolute;
		inset: 0;
		display: block;
		width: 100%;
		height: 100%;
		outline: none;
		touch-action: none;
	}

	.active-canvas {
		visibility: visible;
		pointer-events: auto;
	}

	.inactive-canvas {
		visibility: hidden;
		pointer-events: none;
	}

	.empty-state {
		position: absolute;
		inset: 0;
		display: grid;
		align-content: center;
		justify-items: center;
		gap: 0.35rem;
		padding: 1.5rem;
		text-align: center;
		color: #cfe2e2;
		background: linear-gradient(180deg, rgba(6, 14, 18, 0.28), rgba(6, 14, 18, 0.52));
		pointer-events: none;
	}

	.empty-state p {
		margin: 0;
		font-weight: 700;
	}

	.empty-state span {
		max-width: 28rem;
	}
</style>
