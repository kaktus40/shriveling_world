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
import type { ComputeReplayBoundary } from '$lib/compute/core';
import type { PreparedAppDataset } from '$lib/application/app/dataset-loader';
import { loadAppDataset } from '$lib/application/app/dataset-loader';
import { createAppReplayCoordinator } from '$lib/application/app/replay';
import { createComputeSession } from '$lib/compute/core/session';

type Listener<T> = (value: T) => void;

function createEventEmitter<T>(): { on: (fn: Listener<T>) => () => void; emit: (value: T) => void } {
	const listeners = new Set<Listener<T>>();
	return {
		on(fn: Listener<T>): () => void {
			listeners.add(fn);
			return () => { listeners.delete(fn); };
		},
		emit(value: T): void {
			for (const fn of listeners) fn(value);
		},
	};
}

export function initPipelineHost(init: PipelineHostInit): PipelineHost {
	const { engine, scene, host: hostElement, profile: initProfile = 'webgl2', pointerEventFilter } = init;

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

	// Track meshs created by the host so we can reset them on reload.
	const trackedMeshRoots: string[] = [
		'country-layer-',
		'cone-layer-',
		'curve-layer-',
		'city-layer-',
	];

	function disposeTrackedMeshes(): void {
		for (const root of trackedMeshRoots) {
			const meshes = scene.meshes.filter((mesh) => mesh.name.startsWith(root));
			for (const mesh of meshes) {
				mesh.dispose();
			}
		}
	}

	const replayCoordinator = createAppReplayCoordinator(
		computeSession,
		(boundary) => replayBoundaryEmitter.emit(boundary),
		(task) => setTimeout(task, 0),
	);

	function ensureNotDisposed(): void {
		if (disposed) throw new Error('PipelineHost is disposed');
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

	return {
		async loadData(input: LoadDataInput): Promise<void> {
			ensureNotDisposed();
			const { csvFiles, geojson, profile: loadProfile, onProgress } = input;

			// 1. Update profile if specified in loadData.
			if (loadProfile && loadProfile !== currentProfile) {
				currentProfile = loadProfile;
				// TODO: switch GPU engine context if needed
			}

			// 2. Reset all existing Babylon.js meshs without destroying the scene.
			disposeTrackedMeshes();

			// 3. Parse raw files and prepare the dataset.
			// TODO: replace with raw-file loader once extracted from loadAppDataset.
			// For now we delegate to the existing path with a synthetic key; the
			// public contract remains `loadData(csvFiles, geojson, onProgress)`.
			const prepared = await loadAppDataset(
				'__raw__',
				(event) => {
					progressEmitter.emit(event as LoadDataProgressEvent);
					onProgress?.(event as LoadDataProgressEvent);
				},
			);

			dataset = prepared;

			// 4. Launch background cache preparation in the next microtask so
			//    the initial replay can start immediately without waiting.
			Promise.resolve()
				.then(() => {
					// Background caches: alpha atlas, curve invariants, fused-cone
					// precompute, etc. These run after the first render so the UI
					// stays responsive.
					// TODO: wire to actual cache builders once extracted.
				})
				.catch(() => {
					// Swallow background cache errors; they are non-blocking.
				});

			// 5. Trigger the initial replay to render the first year.
			replayCoordinator.request({ datasetChanged: true });
		},

		dispose(): void {
			if (disposed) return;
			disposed = true;
			replayCoordinator.dispose();
			computeSession.dispose();
			engine.stopRenderLoop();
			scene.dispose();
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
			currentProfile = profile;
			// TODO: switch GPU engine, rebuild all layers
			replayCoordinator.request({ profileChanged: true });
		},

		get coneAngularPrecision(): 1 | 5 | 15 | 30 {
			return 15; // TODO: wire to actual coneSettings store
		},
		setConeAngularPrecision(_value: 1 | 5 | 15 | 30): void {
			// TODO: update coneSettings and invalidate staticTowns
		},

		get coneSectorCount(): number {
			return 36; // TODO: wire to actual coneSettings store
		},
		setConeSectorCount(_value: number): void {
			// TODO: update coneSettings and invalidate staticTowns
		},

		get coneNeighborLimit(): number {
			return 100; // TODO: wire to actual coneSettings store
		},
		setConeNeighborLimit(_value: number): void {
			// TODO: update coneSettings and invalidate staticTowns
		},

		get coneRestrictionMode(): 'raw' | 'cones-only' | 'country-only' | 'country-and-cones' {
			return 'country-and-cones'; // TODO: wire to actual coneSettings store
		},
		setConeRestrictionMode(_value: 'raw' | 'cones-only' | 'country-only' | 'country-and-cones'): void {
			// TODO: update coneSettings and trigger cone rebuild
		},

		get coneLengthKm(): number {
			return 2090.855; // TODO: derived from prepareDatasetContext output
		},

		get coneVisible(): boolean {
			return true; // TODO: wire to mesh visibility
		},
		setConeVisible(_value: boolean): void {
			// TODO: update Babylon.js mesh visibility (no rebuild)
		},

		get curvePointsPerCurve(): number {
			return 50; // TODO: wire to curveSettings store
		},
		setCurvePointsPerCurve(_value: number): void {
			// TODO: update curveSettings and rebuild curve layer
		},

		get curveTubeRadius(): number {
			return 0.008; // TODO: wire to curveSettings store
		},
		setCurveTubeRadius(_value: number): void {
			// TODO: update curveSettings and rebuild curve layer
		},

		get curveVisible(): boolean {
			return true; // TODO: wire to mesh visibility
		},
		setCurveVisible(_value: boolean): void {
			// TODO: update Babylon.js mesh visibility (no rebuild)
		},

		get curveOpacity(): number {
			return 0.3; // TODO: wire to mesh material
		},
		setCurveOpacity(_value: number): void {
			// TODO: update Babylon.js mesh material opacity (no rebuild)
		},

		get curveColor(): readonly [number, number, number] {
			return [0.063, 0, 1]; // TODO: wire to mesh material
		},
		setCurveColor(_value: readonly [number, number, number]): void {
			// TODO: update Babylon.js mesh material color (no rebuild)
		},

		get countryInteriorPointSpacingDegrees(): number {
			return 3; // TODO: wire to countrySettings store
		},
		setCountryInteriorPointSpacingDegrees(_value: number): void {
			// TODO: update countrySettings and rebuild country topology
		},

		get countryExtrusionPercent(): number {
			return 5; // TODO: wire to country extrusion
		},
		setCountryExtrusionPercent(_value: number): void {
			// TODO: update country extrusion and rebuild country layer
		},

		get countryMaterialOpacity(): number {
			return 100; // TODO: wire to material uniform
		},
		setCountryMaterialOpacity(_value: number): void {
			// TODO: update Babylon.js material opacity (no rebuild)
		},

		get projectionStart(): string {
			return 'none'; // TODO: wire to projection state
		},
		setProjectionStart(_value: string): void {
			// TODO: update projection start and trigger rebuild
		},

		get projectionEnd(): string {
			return 'none'; // TODO: wire to projection state
		},
		setProjectionEnd(_value: string): void {
			// TODO: update projection end and trigger rebuild
		},

		get projectionPercent(): number {
			return 100; // TODO: wire to projection state
		},
		setProjectionPercent(_value: number): void {
			// TODO: update projection percent and trigger rebuild
		},

		setYear(_year: number): void {
			// TODO: update active year and request replay { yearChanged: true }
		},

		queryCities(_expression: QueryExpression): QueryResult {
			// TODO: implement city query against loaded dataset
			return { matchedCityIndexes: [], diagnostics: [] };
		},

		onPointerMove: (callback: (event: PointerEventPayload) => void) => {
			return pointerMoveEmitter.on((payload) => {
				const pickInfo = scene.pick(payload.x, payload.y);
				const meshType = pickInfo?.hit && pickInfo.pickedMesh ? meshTypeFromName(pickInfo.pickedMesh.name) : MeshType.Country;
				if (shouldEmitPointer(meshType)) {
					callback({ ...payload, meshType });
				}
			});
		},

		onPointerDown: (callback: (event: PointerEventPayload) => void) => {
			return pointerDownEmitter.on((payload) => {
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
			return replayBoundaryEmitter.on(callback);
		},

		onPipelineEvent: (callback: (event: { readonly type: string; readonly pending: boolean }) => void) => {
			return pipelineEventEmitter.on(callback);
		},

		onProgress: (callback: (event: LoadDataProgressEvent) => void) => {
			return progressEmitter.on(callback);
		},
	};
}
