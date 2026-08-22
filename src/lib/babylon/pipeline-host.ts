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
import { createAppReplayCoordinator } from '$lib/application/app/replay';
import { createComputeSession } from '$lib/compute/core/session';
import {
	identifyScientificDatasetFiles,
	mergeScientificDatasetFiles,
	computeScientificTimeline,
	ingestDataset,
	prepareDataset,
	type SourceFile,
	type SourceEdgeRecord,
	type MergedScientificDataset,
	type ScientificDatasetTimeline,
} from '$lib/domain/dataset';
import { prepareBoundaryPrecompute } from '$lib/domain/geography/precompute';
import type { BoundaryPrecompute } from '$lib/domain/geography/types';
import { pointInRing } from '$lib/domain/geography/geometry';
import type GeoJSON from 'geojson';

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

function buildCityContourIndexes(
	cities: ReadonlyArray<{ readonly longitudeRadians: number; readonly latitudeRadians: number }>,
	contours: ReadonlyArray<{ readonly ring: readonly (readonly [number, number])[] }>,
): Int32Array {
	const indexes = new Int32Array(cities.length);
	indexes.fill(-1);
	for (let cityIndex = 0; cityIndex < cities.length; cityIndex += 1) {
		const city = cities[cityIndex];
		if (!city) continue;
		for (let contourIndex = 0; contourIndex < contours.length; contourIndex += 1) {
			const contour = contours[contourIndex];
			if (contour && pointInRing([city.longitudeRadians, city.latitudeRadians], contour.ring)) {
				indexes[cityIndex] = contourIndex;
				break;
			}
		}
	}
	return indexes;
}

async function loadRawDataset(
	csvFiles: ArrayBuffer[],
	geojsonBuffer: ArrayBuffer,
	onProgress?: (event: LoadDataProgressEvent) => void,
): Promise<PreparedAppDataset> {
	const decoder = new TextDecoder('utf-8');
	const sourceFiles: SourceFile[] = csvFiles.map((buffer, index) => ({
		name: `csv-${index}.csv`,
		text: decoder.decode(buffer),
	}));
	if (geojsonBuffer.byteLength > 0) {
		sourceFiles.push({
			name: 'boundary.geojson',
			text: decoder.decode(geojsonBuffer),
		});
	}

	await onProgress?.({ kind: 'phase', phaseIndex: 0, phaseCount: 6, label: 'Identify dataset files' });
	const manifest = identifyScientificDatasetFiles(sourceFiles);
	for (const diagnostic of manifest.diagnostics) {
		onProgress?.({ kind: 'issue', level: diagnostic.level, message: diagnostic.message, source: diagnostic.source });
	}
	if (!manifest.valid) {
		throw new Error('Dataset files do not satisfy the scientific dataset file contract.');
	}

	const datasetKey = manifest.required.cities?.file.name ?? 'raw';
	await onProgress?.({ kind: 'phase', phaseIndex: 1, phaseCount: 6, label: 'Merge dataset files' });
	const merged = mergeScientificDatasetFiles(datasetKey, sourceFiles);
	const timeline = computeScientificTimeline(merged);

	await onProgress?.({ kind: 'phase', phaseIndex: 2, phaseCount: 6, label: 'Ingest dataset' });
	const cities: SourceFile[] = [];
	const edges: SourceEdgeRecord[] = [];
	// Build source dataset from merged scientific data
	const sourceDataset = {
		datasetKey,
		cities: merged.cities.map((city) => ({
			code: String(city.cityCode),
			name: city.cityName,
			latitudeDegrees: city.latitude,
			longitudeDegrees: city.longitude,
			yearlyRoadAlphaDegrees: Object.fromEntries(
				timeline.years.map((year) => [year, (timeline.yearlyData.get(year)?.roadAlpha ?? 0) * 180 / Math.PI]),
			) as Record<number, number>,
		})),
		edges: merged.transportNetwork.map((edge) => ({
			originCode: String(edge.cityCodeOri),
			destinationCode: String(edge.cityCodeDes),
		})),
	};

	await onProgress?.({ kind: 'phase', phaseIndex: 3, phaseCount: 6, label: 'Prepare dataset' });
	const ingested = ingestDataset(sourceDataset);
	const prepared = prepareDataset(ingested);

	await onProgress?.({ kind: 'phase', phaseIndex: 4, phaseCount: 6, label: 'Load boundaries' });
	const countryGeojson = JSON.parse(decoder.decode(geojsonBuffer)) as GeoJSON.FeatureCollection;
	const boundary = await prepareBoundaryPrecompute(countryGeojson, {
		countryExtrusionHeightMeters: 0.04,
	});
	const cityContourIndexes = buildCityContourIndexes(prepared.cities, boundary.contours);

	await onProgress?.({ kind: 'phase', phaseIndex: 5, phaseCount: 6, label: 'Finalize dataset' });

	return {
		...prepared,
		scientificTimeline: timeline,
		scientificDataset: merged,
		appDatasetKey: datasetKey,
		countryGeometries: boundary.countryGeometries,
		countryCount: boundary.countryGeometries.length,
		countryGeojson,
		countryContourBuffer: boundary.countryContourBuffer,
		countryContourNVectorBuffer: boundary.countryContourNVectorBuffer,
		countryContourOffsets: boundary.countryContourOffsets,
		countryContourSizes: boundary.countryContourSizes,
		cityContourIndexes,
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

			// 3. Parse raw files directly without a synthetic dataset key.
			dataset = await loadRawDataset(csvFiles, geojson, (event) => {
				progressEmitter.emit(event as LoadDataProgressEvent);
				onProgress?.(event as LoadDataProgressEvent);
			});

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
