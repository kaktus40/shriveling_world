import type {
	PipelineHost,
	PipelineHostInit,
	LoadDataInput,
	LoadDataProgressEvent,
	DatasetDescriptor,
	QueryExpression,
	QueryResult,
	PointerEventPayload,
} from './pipeline-host-api';
import { MeshType } from './pipeline-host-api';
import type { ComputeInvalidationInput, ComputeReplayBoundary } from '$lib/compute/core';
import type { PreparedAppDataset } from '$lib/application/app/dataset-loader';
import { createReplayCoordinator } from './internal/replay/coordinator';
import { loadRawDataset } from './internal/loaders/raw-dataset-loader';
import { createLayerRuntime, buildLayerDescriptors, applyReplayBoundary, type LayerBuildContext, type LayerRuntimeState } from './internal/layers/controllers';
import { createEventEmitter } from './internal/core';
import { createComputeSession } from '$lib/compute/core/session';
import { createGpuContext, destroyGpuContext, type GpuContext } from '$lib/compute/backends/gpu-context';
import { createBabylonEngineOnContext, type BabylonEngineHandle } from '$lib/compute/backends/engine-factory';
import { Engine, Scene, ArcRotateCamera, HemisphericLight, Vector3, Color4 } from '@babylonjs/core';

type Listener<T> = (value: T) => void;

export interface PipelineHostState {
	readonly dataset: PreparedAppDataset | null;
	readonly profile: 'webgl2' | 'webgpu';
	readonly disposed: boolean;
	readonly layerState: LayerRuntimeState | null;
}

export function createPipelineHost(init: PipelineHostInit): PipelineHost {
	const { canvas, host: hostElement, profile: initProfile = 'webgl2', pointerEventFilter } = init;

	// GPU context + Babylon engine managed by host
	let gpuContext: GpuContext | null = null;
	let babylonHandle: BabylonEngineHandle | null = null;
	let engine: Engine | null = null;
	let scene: Scene | null = null;

	async function initializeEngineAndScene(profile: 'webgl2' | 'webgpu'): Promise<void> {
		// Destroy previous context if any
		if (gpuContext) {
			await destroyGpuContext(gpuContext);
		}

		// Create new GPU context
		gpuContext = await createGpuContext(profile, canvas, { requiredFeatures: ['timestamp-query'] });

		// Create Babylon engine on external context
		babylonHandle = await createBabylonEngineOnContext(profile, gpuContext);
		engine = babylonHandle.engine as Engine;

		// Create scene
		scene = new Scene(engine);
		scene.clearColor = new Color4(0, 0, 0, 0);

		// Default camera
		const camera = new ArcRotateCamera('camera', -Math.PI / 2, Math.PI / 2.5, 15, Vector3.Zero(), scene);
		camera.attachControl(canvas, true);
		camera.wheelPrecision = 50;
		camera.minZ = 0.01;
		camera.maxZ = 5000;

		// Default light
		new HemisphericLight('light', new Vector3(0, 1, 0), scene).intensity = 0.7;

		// Render loop
		engine.runRenderLoop(() => {
			if (scene) scene.render();
		});

		// Resize observer
		const resizeObserver = new ResizeObserver(() => engine.resize());
		resizeObserver.observe(hostElement);

		// Store cleanup
		(engine as any).__resizeObserver = resizeObserver;
	}

	// Initialize on creation
	await initializeEngineAndScene(initProfile);

	const computeSession = createComputeSession();
	const runtimeReadyEmitter = createEventEmitter<void>();
	const replayBoundaryEmitter = createEventEmitter<ComputeReplayBoundary>();
	const pipelineEventEmitter = createEventEmitter<{ readonly type: string; readonly pending: boolean }>();
	const progressEmitter = createEventEmitter<LoadDataProgressEvent>();
	const pointerMoveEmitter = createEventEmitter<PointerEventPayload>();
	const pointerDownEmitter = createEventEmitter<PointerEventPayload>();

	let dataset: PreparedAppDataset | null = null;
	let currentProfile: 'webgl2' | 'webgpu' = initProfile;
	let disposed = false;
	let layerState: LayerRuntimeState | null = null;

	let currentYear: number | null = null;
	let currentConeAngularPrecision: 1 | 5 | 15 | 30 = 15;
	let currentConeSectorCount: number = 36;
	let currentConeNeighborLimit: number = 100;
	let currentConeRestrictionMode: 'raw' | 'cones-only' | 'country-only' | 'country-and-cones' = 'country-and-cones';
	let currentConeVisible: boolean = true;
	let currentCurvePointsPerCurve: number = 50;
	let currentCurveTubeRadius: number = 0.008;
	let currentCurveVisible: boolean = true;
	let currentCurveOpacity: number = 0.3;
	let currentCurveColor: readonly [number, number, number] = [0.063, 0, 1];
	let currentCountryInteriorPointSpacingDegrees: number = 3;
	let currentCountryExtrusionPercent: number = 5;
	let currentCountryMaterialOpacity: number = 100;
	let currentProjectionStart: string = 'none';
	let currentProjectionEnd: string = 'none';
	let currentProjectionPercent: number = 100;

	const replayCoordinator = createReplayCoordinator(
		computeSession,
		(boundary) => replayBoundaryEmitter.emit(boundary),
		(task) => setTimeout(task, 0),
	);

	// Emit runtime ready after first frame
	engine.runRenderLoop(() => {
		if (scene) {
			scene.render();
			runtimeReadyEmitter.emit();
			engine.runRenderLoop(() => scene?.render());
		}
	});

	function ensureNotDisposed(): void {
		if (disposed) throw new Error('PipelineHost is disposed');
	}

	function disposeTrackedMeshes(): void {
		if (!scene) return;
		const trackedMeshRoots: string[] = [
			'country-layer-',
			'cone-layer-',
			'curve-layer-',
			'city-layer-',
		];
		for (const root of trackedMeshRoots) {
			const meshes = scene.meshes.filter((mesh) => mesh.name.startsWith(root));
			for (const mesh of meshes) {
				mesh.dispose();
			}
		}
	}

	function meshTypeFromName(name: string): MeshType {
		if (name.startsWith('country-layer-')) return MeshType.Country;
		if (name.startsWith('cone-layer-')) return MeshType.Cone;
		if (name.startsWith('curve-layer-')) return MeshType.Curve;
		if (name.startsWith('city-layer-')) return MeshType.City;
		return MeshType.Country;
	}

	function shouldEmitPointer(meshType: MeshType): boolean {
		if (!pointerEventFilter) return true;
		return pointerEventFilter.has(meshType);
	}

	async function initializeLayers(): Promise<void> {
		if (!dataset || !scene) return;
		const context: LayerBuildContext = {
			scene,
			dataset,
			projectionStart: currentProjectionStart as any,
			projectionEnd: currentProjectionEnd as any,
			projectionPercent: currentProjectionPercent,
			projectionStartSettings: {} as any,
			projectionEndSettings: {} as any,
			countrySettings: {
				interiorPointSpacingDegrees: currentCountryInteriorPointSpacingDegrees,
				contourMaxSegmentDegrees: 5,
			} as any,
			countryExtrusionPercent: currentCountryExtrusionPercent,
			countryMaterialOpacity: currentCountryMaterialOpacity,
			citySettings: { visible: true } as any,
			curveSettings: {
				pointsPerCurve: currentCurvePointsPerCurve,
				tubeRadius: currentCurveTubeRadius,
				visible: currentCurveVisible,
				opacity: currentCurveOpacity,
				color: currentCurveColor,
			} as any,
			coneSettings: {
				angularPrecisionDeg: currentConeAngularPrecision,
				sectorCount: currentConeSectorCount,
				neighborLimit: currentConeNeighborLimit,
				restrictionMode: currentConeRestrictionMode,
				coneLengthMeters: 2090855, // 2090.855 km in meters
				visible: currentConeVisible,
			},
			coneGpuEngine: null,
			curveKernel: null,
		};
		layerState = createLayerRuntime(context);
	}

	async function handleReplayBoundary(boundary: ComputeReplayBoundary): Promise<void> {
		if (!dataset || !layerState || !scene) return;
		const descriptors = buildLayerDescriptors(
			{
				scene,
				dataset,
				projectionStart: currentProjectionStart as any,
				projectionEnd: currentProjectionEnd as any,
				projectionPercent: currentProjectionPercent,
				projectionStartSettings: {} as any,
				projectionEndSettings: {} as any,
				countrySettings: {
					interiorPointSpacingDegrees: currentCountryInteriorPointSpacingDegrees,
					contourMaxSegmentDegrees: 5,
				} as any,
				countryExtrusionPercent: currentCountryExtrusionPercent,
				countryMaterialOpacity: currentCountryMaterialOpacity,
				citySettings: { visible: true } as any,
				curveSettings: {
					pointsPerCurve: currentCurvePointsPerCurve,
					tubeRadius: currentCurveTubeRadius,
					visible: currentCurveVisible,
					opacity: currentCurveOpacity,
					color: currentCurveColor,
				} as any,
				coneSettings: {
					angularPrecisionDeg: currentConeAngularPrecision,
					sectorCount: currentConeSectorCount,
					neighborLimit: currentConeNeighborLimit,
					restrictionMode: currentConeRestrictionMode,
					coneLengthMeters: 2090855,
					visible: currentConeVisible,
				},
				coneGpuEngine: null,
				curveKernel: null,
			},
			currentYear,
		);
		await applyReplayBoundary(layerState, boundary, descriptors);
	}

	return {
		async loadData(input: LoadDataInput): Promise<void> {
			ensureNotDisposed();
			const { csvFiles, geojson, profile: loadProfile, onProgress } = input;

			if (loadProfile && loadProfile !== currentProfile) {
				await selectProfile(loadProfile);
			}

			disposeTrackedMeshes();
			dataset = await loadRawDataset(csvFiles, geojson, { onProgress });

			await initializeLayers();

			Promise.resolve()
				.then(() => {
					// TODO: wire to actual cache builders once extracted.
				})
				.catch(() => {
					// Swallow background cache errors; they are non-blocking.
				});

			replayCoordinator.request({ datasetChanged: true });
		},

		dispose(): void {
			if (disposed) return;
			disposed = true;
			replayCoordinator.dispose();
			computeSession.dispose();
			if (engine) {
				(engine as any).__resizeObserver?.disconnect?.();
				engine.stopRenderLoop();
				engine.dispose();
			}
			if (babylonHandle) {
				babylonHandle.dispose();
			}
			if (gpuContext) {
				destroyGpuContext(gpuContext);
			}
			if (scene) {
				scene.dispose();
			}
		},

		get dataset(): DatasetDescriptor | null {
			if (!dataset) return null;
			return {
				cityCount: dataset.cities.length,
				edgeCount: dataset.edges.length,
				yearSpan: dataset.yearValues,
				firstYear: dataset.yearValues[0] ?? 0,
				lastYear: dataset.yearValues[dataset.yearValues.length - 1] ?? 0,
				countryCount: dataset.countryCount,
			};
		},

		get profile(): 'webgl2' | 'webgpu' {
			return currentProfile;
		},

		async selectProfile(profile: 'webgl2' | 'webgpu'): Promise<void> {
			ensureNotDisposed();
			if (profile === currentProfile) return;

			// Recreate engine + scene on new GPU context
			await initializeEngineAndScene(profile);
			currentProfile = profile;

			// Rebuild layers with new engine
			if (dataset) {
				await initializeLayers();
			}

			// Trigger full rebuild via replay coordinator
			return replayCoordinator.request({ profileChanged: true });
		},

		get coneAngularPrecision(): 1 | 5 | 15 | 30 {
			return currentConeAngularPrecision;
		},
		setConeAngularPrecision(value: 1 | 5 | 15 | 30): void {
			ensureNotDisposed();
			if (value === currentConeAngularPrecision) return;
			currentConeAngularPrecision = value;
			replayCoordinator.request({ angularPrecisionChanged: true });
		},

		get coneSectorCount(): number {
			return currentConeSectorCount;
		},
		setConeSectorCount(value: number): void {
			ensureNotDisposed();
			if (value === currentConeSectorCount) return;
			currentConeSectorCount = value;
			replayCoordinator.request({ sectorCountChanged: true });
		},

		get coneNeighborLimit(): number {
			return currentConeNeighborLimit;
		},
		setConeNeighborLimit(value: number): void {
			ensureNotDisposed();
			if (value === currentConeNeighborLimit) return;
			currentConeNeighborLimit = value;
			replayCoordinator.request({ neighborLimitChanged: true });
		},

		get coneRestrictionMode(): 'raw' | 'cones-only' | 'country-only' | 'country-and-cones' {
			return currentConeRestrictionMode;
		},
		setConeRestrictionMode(value: 'raw' | 'cones-only' | 'country-only' | 'country-and-cones'): void {
			ensureNotDisposed();
			if (value === currentConeRestrictionMode) return;
			currentConeRestrictionMode = value;
			replayCoordinator.request({ restrictionModeChanged: true });
		},

		get coneLengthKm(): number {
			return 2090.855;
		},

		get coneVisible(): boolean {
			return currentConeVisible;
		},
		setConeVisible(value: boolean): void {
			ensureNotDisposed();
			if (value === currentConeVisible) return;
			currentConeVisible = value;
			replayCoordinator.request({ coneVisibilityChanged: true });
		},

		get curvePointsPerCurve(): number {
			return currentCurvePointsPerCurve;
		},
		setCurvePointsPerCurve(value: number): void {
			ensureNotDisposed();
			if (value === currentCurvePointsPerCurve) return;
			currentCurvePointsPerCurve = value;
			replayCoordinator.request({ curvePointsChanged: true });
		},

		get curveTubeRadius(): number {
			return currentCurveTubeRadius;
		},
		setCurveTubeRadius(value: number): void {
			ensureNotDisposed();
			if (value === currentCurveTubeRadius) return;
			currentCurveTubeRadius = value;
			replayCoordinator.request({ curveTubeRadiusChanged: true });
		},

		get curveVisible(): boolean {
			return currentCurveVisible;
		},
		setCurveVisible(value: boolean): void {
			ensureNotDisposed();
			if (value === currentCurveVisible) return;
			currentCurveVisible = value;
			replayCoordinator.request({ curveVisibilityChanged: true });
		},

		get curveOpacity(): number {
			return currentCurveOpacity;
		},
		setCurveOpacity(value: number): void {
			ensureNotDisposed();
			if (value === currentCurveOpacity) return;
			currentCurveOpacity = value;
			replayCoordinator.request({ curveVisibilityChanged: true });
		},

		get curveColor(): readonly [number, number, number] {
			return currentCurveColor;
		},
		setCurveColor(value: readonly [number, number, number]): void {
			ensureNotDisposed();
			if (value[0] === currentCurveColor[0] && value[1] === currentCurveColor[1] && value[2] === currentCurveColor[2]) return;
			currentCurveColor = value;
			replayCoordinator.request({ curveVisibilityChanged: true });
		},

		get countryInteriorPointSpacingDegrees(): number {
			return currentCountryInteriorPointSpacingDegrees;
		},
		setCountryInteriorPointSpacingDegrees(value: number): void {
			ensureNotDisposed();
			if (value === currentCountryInteriorPointSpacingDegrees) return;
			currentCountryInteriorPointSpacingDegrees = value;
			replayCoordinator.request({ countryDensityChanged: true });
		},

		get countryExtrusionPercent(): number {
			return currentCountryExtrusionPercent;
		},
		setCountryExtrusionPercent(value: number): void {
			ensureNotDisposed();
			if (value === currentCountryExtrusionPercent) return;
			currentCountryExtrusionPercent = value;
			replayCoordinator.request({ countryExtrusionChanged: true });
		},

		get countryMaterialOpacity(): number {
			return currentCountryMaterialOpacity;
		},
		setCountryMaterialOpacity(value: number): void {
			ensureNotDisposed();
			if (value === currentCountryMaterialOpacity) return;
			currentCountryMaterialOpacity = value;
			replayCoordinator.request({ curveVisibilityChanged: true });
		},

		get projectionStart(): string {
			return currentProjectionStart;
		},
		setProjectionStart(value: string): void {
			ensureNotDisposed();
			if (value === currentProjectionStart) return;
			currentProjectionStart = value;
			replayCoordinator.request({ projectionChanged: true });
		},

		get projectionEnd(): string {
			return currentProjectionEnd;
		},
		setProjectionEnd(value: string): void {
			ensureNotDisposed();
			if (value === currentProjectionEnd) return;
			currentProjectionEnd = value;
			replayCoordinator.request({ projectionChanged: true });
		},

		get projectionPercent(): number {
			return currentProjectionPercent;
		},
		setProjectionPercent(value: number): void {
			ensureNotDisposed();
			if (value === currentProjectionPercent) return;
			currentProjectionPercent = value;
			replayCoordinator.request({ projectionChanged: true });
		},

		setYear(year: number): void {
			ensureNotDisposed();
			if (year === currentYear) return;
			currentYear = year;
			replayCoordinator.request({ yearChanged: true });
		},

		queryCities(_expression: QueryExpression): QueryResult {
			return { matchedCityIndexes: [], diagnostics: [] };
		},

		onPointerMove: (callback: (event: PointerEventPayload) => void) => {
			return pointerMoveEmitter.on((payload) => {
				if (!scene) return;
				const pickInfo = scene.pick(payload.x, payload.y);
				const meshType = pickInfo?.hit && pickInfo.pickedMesh ? meshTypeFromName(pickInfo.pickedMesh.name) : MeshType.Country;
				if (shouldEmitPointer(meshType)) {
					callback({ ...payload, meshType });
				}
			});
		},

		onPointerDown: (callback: (event: PointerEventPayload) => void) => {
			return pointerDownEmitter.on((payload) => {
				if (!scene) return;
				const pickInfo = scene.pick(payload.x, payload.y);
				const meshType = pickInfo?.hit && pickInfo.pickedMesh ? meshTypeFromName(pickInfo.pickedMesh.name) : MeshType.Country;
				if (shouldEmitPointer(meshType)) {
					callback({ ...payload, meshType });
				}
			});
		},

		onRuntimeReady: (callback: () => void) => {
			return runtimeReadyEmitter.on(callback);
		},

		onReplayBoundary: (callback: (boundary: ComputeReplayBoundary) => void) => {
			return replayBoundaryEmitter.on((boundary) => {
				void handleReplayBoundary(boundary).then(() => callback(boundary));
			});
		},

		onPipelineEvent: (callback: (event: { readonly type: string; readonly pending: boolean }) => void) => {
			return pipelineEventEmitter.on(callback);
		},

		onProgress: (callback: (event: LoadDataProgressEvent) => void) => {
			return progressEmitter.on(callback);
		},
	};
}