import {
	ArcRotateCamera,
	Color4,
	Engine,
	HemisphericLight,
	KeyboardEventTypes,
	PointerEventTypes,
	Scene,
	Vector3,
} from '@babylonjs/core';
import type { WorkspaceComputeResult } from '$lib/application/workspace';
import { createAppCountryMeshController } from './country-meshes';
import { createAppConeMeshController } from './cone-meshes';
import { createAppBusinessLayerController } from './business-layers';
import { createAppCityMarkerController } from './city-markers';
import { buildAppBusinessLayers, buildAppCountryMeshDescriptors, buildAppConeMeshDescriptors } from './render';
import { projectAppGeographicPoint } from './projection';
import type { AppMeasurementSelection } from './measurement';
import type { AppCameraMode, AppPageState, AppProjectionMode } from './page';
import type { ProjectionSettings } from '$lib/shared/math';

export interface AppSceneState {
	readonly appState: AppPageState | null;
	readonly workspaceCompute: WorkspaceComputeResult | null;
	readonly selectedYear: number;
	readonly selectedCityIndex: number;
	readonly queryMatchedCityIndexes: readonly number[];
	readonly cameraMode: AppCameraMode;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly showCityLabels: boolean;
	readonly measurementSelection: AppMeasurementSelection;
}

export interface AppSceneHooks {
	readonly onCityPick?: (cityIndex: number) => void;
	readonly onYearStep?: (step: -1 | 1) => void;
	readonly onCameraModeChange?: (cameraMode: AppCameraMode) => void;
}

export interface AppSceneController {
	update(state: AppSceneState): void;
	getStats(): AppSceneStats;
	dispose(): void;
}

export interface AppSceneStats {
	readonly cityMarkerCount: number;
	readonly countryMeshCount: number;
	readonly coneMeshCount: number;
	readonly businessLayerMeshCount: number;
	readonly hasRenderableDataset: boolean;
}

const orbitRadius = 28;
const inspectRadius = 16;
const freeRadius = 36;

/** Builds the Babylon scene used by the operational application surface. */
export function createAppScene(
	canvas: HTMLCanvasElement,
	initialState: AppSceneState,
	hooks: AppSceneHooks = {},
): AppSceneController {
	const engine = new Engine(canvas, true, {
		stencil: true,
		preserveDrawingBuffer: true,
	});
	const scene = new Scene(engine);
	scene.clearColor = new Color4(0.035, 0.05, 0.07, 1);

	const camera = new ArcRotateCamera(
		'AppCamera',
		-Math.PI / 2,
		Math.PI / 2.35,
		orbitRadius,
		Vector3.Zero(),
		scene,
	);
	camera.attachControl(canvas, true);
	camera.zoomToMouseLocation = true;
	camera.lowerRadiusLimit = 10;
	camera.upperRadiusLimit = 80;
	camera.wheelPrecision = 50;

	new HemisphericLight('AppLight', new Vector3(0.3, 1, 0.2), scene).intensity = 1.2;

	const cityMarkers = createAppCityMarkerController(scene);
	const countryMeshes = createAppCountryMeshController(scene);
	const coneMeshes = createAppConeMeshController(scene);
	const businessLayers = createAppBusinessLayerController(scene);
	let hoveredCityIndex: number | null = null;
	let currentState: AppSceneState = initialState;
	let activeCityIndex = initialState.selectedCityIndex;
	let sceneStats: AppSceneStats = {
		cityMarkerCount: 0,
		countryMeshCount: 0,
		coneMeshCount: 0,
		businessLayerMeshCount: 0,
		hasRenderableDataset: false,
	};

	scene.onPointerObservable.add((pointerInfo) => {
		const pickedMesh = pointerInfo.pickInfo?.pickedMesh ?? null;
		const cityIndex = cityMarkers.resolveCityIndex(pickedMesh);
		if (pointerInfo.type === PointerEventTypes.POINTERMOVE) {
			setHoveredCityIndex(cityIndex);
		}
		if (pointerInfo.type === PointerEventTypes.POINTERDOWN && cityIndex !== null) {
			activeCityIndex = cityIndex;
			cityMarkers.updateSelection(activeCityIndex, hoveredCityIndex, currentState.queryMatchedCityIndexes);
			cityMarkers.setLabelVisibility(currentState.showCityLabels);
			hooks.onCityPick?.(cityIndex);
			hooks.onCameraModeChange?.('inspect');
			focusSelectedCity();
		}
	});

	scene.onKeyboardObservable.add((keyboardInfo) => {
		if (keyboardInfo.type !== KeyboardEventTypes.KEYDOWN) {
			return;
		}

		const key = keyboardInfo.event.key;
		if (key === '+' || key === '=') {
			camera.radius = Math.max(camera.lowerRadiusLimit ?? 10, camera.radius - 1.5);
		}
		if (key === '-' || key === '_') {
			camera.radius = Math.min(camera.upperRadiusLimit ?? 80, camera.radius + 1.5);
		}
		if (key === 'ArrowLeft') {
			shiftSelection(-1);
		}
		if (key === 'ArrowRight') {
			shiftSelection(1);
		}
		if (key === '[') {
			hooks.onYearStep?.(-1);
		}
		if (key === ']') {
			hooks.onYearStep?.(1);
		}
		if (key === '1') {
			hooks.onCameraModeChange?.('orbit');
		}
		if (key === '2') {
			hooks.onCameraModeChange?.('inspect');
		}
		if (key === '3') {
			hooks.onCameraModeChange?.('free');
		}
	});

	function shiftSelection(step: -1 | 1): void {
		const cities = currentState.appState?.cities ?? [];
		if (cities.length === 0) {
			return;
		}
		const currentIndex = cities.findIndex((city) => city.cityIndex === activeCityIndex);
		const nextIndex = currentIndex < 0 ? 0 : (currentIndex + step + cities.length) % cities.length;
		const nextCity = cities[nextIndex];
		activeCityIndex = nextCity.cityIndex;
		cityMarkers.updateSelection(activeCityIndex, hoveredCityIndex, currentState.queryMatchedCityIndexes);
		hooks.onCityPick?.(nextCity.cityIndex);
		hooks.onCameraModeChange?.('inspect');
		focusSelectedCity();
	}

	function setHoveredCityIndex(cityIndex: number | null): void {
		if (hoveredCityIndex === cityIndex) {
			return;
		}
		hoveredCityIndex = cityIndex;
		cityMarkers.updateSelection(activeCityIndex, hoveredCityIndex, currentState.queryMatchedCityIndexes);
	}

	function applyCameraMode(state: AppSceneState): void {
		const selectedCityIndex =
			state.measurementSelection.focusCityIndex ?? state.selectedCityIndex;
		const selectedCity = state.appState?.cities.find((city) => city.cityIndex === selectedCityIndex);
		switch (state.cameraMode) {
			case 'inspect':
				camera.radius = inspectRadius;
				camera.upperRadiusLimit = 40;
				camera.lowerRadiusLimit = 8;
				if (selectedCity) {
				camera.setTarget(
					new Vector3(
						...projectAppGeographicPoint(
							selectedCity.longitudeRadians,
							selectedCity.latitudeRadians,
							0,
							state.projectionStart,
							state.projectionEnd,
							state.projectionPercent,
							state.projectionStartSettings,
							state.projectionEndSettings,
						),
					),
				);
				camera.alpha = (state.measurementSelection.localRotationDegrees * Math.PI) / 180;
			}
			break;
			case 'free':
				camera.radius = freeRadius;
				camera.upperRadiusLimit = 120;
				camera.lowerRadiusLimit = 8;
				camera.setTarget(Vector3.Zero());
				break;
			case 'orbit':
			default:
				camera.radius = orbitRadius;
				camera.upperRadiusLimit = 80;
				camera.lowerRadiusLimit = 10;
				camera.setTarget(Vector3.Zero());
				break;
		}
	}

	function focusSelectedCity(): void {
		const focusCityIndex = currentState.measurementSelection.focusCityIndex ?? activeCityIndex;
		const selectedCity = currentState.appState?.cities.find((city) => city.cityIndex === focusCityIndex);
		if (!selectedCity) {
			return;
		}
		camera.setTarget(
			new Vector3(
				...projectAppGeographicPoint(
					selectedCity.longitudeRadians,
					selectedCity.latitudeRadians,
					0,
					currentState.projectionStart,
					currentState.projectionEnd,
					currentState.projectionPercent,
					currentState.projectionStartSettings,
					currentState.projectionEndSettings,
				),
			),
		);
	}

	function syncState(nextState: AppSceneState): void {
		const previousDatasetName = currentState.appState?.workspace.datasetName;
		const previousCityCount = currentState.appState?.cities.length ?? 0;
		currentState = nextState;
		if (
			nextState.appState?.workspace.datasetName !== previousDatasetName ||
			(nextState.appState?.cities.length ?? 0) !== previousCityCount
		) {
			cityMarkers.setCities(nextState.appState?.cities ?? []);
		}
		activeCityIndex = nextState.selectedCityIndex;
		applyCameraMode(nextState);
		cityMarkers.updateProjection(
			nextState.projectionStart,
			nextState.projectionEnd,
			nextState.projectionPercent,
			nextState.projectionStartSettings,
			nextState.projectionEndSettings,
		);
		cityMarkers.updateSelection(activeCityIndex, hoveredCityIndex, nextState.queryMatchedCityIndexes);
		cityMarkers.setLabelVisibility(nextState.showCityLabels);
		const businessLayerDescriptors = buildAppBusinessLayers(
			nextState.workspaceCompute?.result ?? null,
			nextState.projectionStart,
			nextState.projectionEnd,
			nextState.projectionPercent,
			nextState.projectionStartSettings,
			nextState.projectionEndSettings,
			nextState.selectedCityIndex,
		);
		const countryDescriptors = buildAppCountryMeshDescriptors(
			nextState.workspaceCompute?.result ?? null,
			nextState.projectionStart,
			nextState.projectionEnd,
			nextState.projectionPercent,
			nextState.projectionStartSettings,
			nextState.projectionEndSettings,
		);
		const coneDescriptors = buildAppConeMeshDescriptors(
			nextState.workspaceCompute?.result ?? null,
			nextState.appState?.cities ?? [],
			nextState.projectionStart,
			nextState.projectionEnd,
			nextState.projectionPercent,
			nextState.projectionStartSettings,
			nextState.projectionEndSettings,
			nextState.selectedCityIndex,
			nextState.queryMatchedCityIndexes,
		);
		if (coneDescriptors.length === 0) {
			// Detect potential missing-final-cones case and provide a helpful runtime log.
			const anyFinal = (nextState.workspaceCompute?.result?.geojsonRuns ?? []).some((r) => !!r.finalCones);
			if (anyFinal) {
				console.warn(
					'createAppScene: geojsonRuns contain finalCones but no cone descriptors were produced. This may indicate final geometry is not a Float32Array (double-buffer front/back not read back).',
				);
			}
		}
		businessLayers.update(businessLayerDescriptors);
		countryMeshes.update(countryDescriptors);
		coneMeshes.update(coneDescriptors);
		sceneStats = {
			cityMarkerCount: nextState.appState?.cities.length ?? 0,
			countryMeshCount: countryDescriptors.length,
			coneMeshCount: coneDescriptors.length,
			businessLayerMeshCount: businessLayerDescriptors.length,
			hasRenderableDataset: Boolean(nextState.workspaceCompute?.result),
		};
	}

	cityMarkers.setCities(initialState.appState?.cities ?? []);
	cityMarkers.updateProjection(
		initialState.projectionStart,
		initialState.projectionEnd,
		initialState.projectionPercent,
		initialState.projectionStartSettings,
		initialState.projectionEndSettings,
	);
	cityMarkers.updateSelection(activeCityIndex, hoveredCityIndex, initialState.queryMatchedCityIndexes);
	cityMarkers.setLabelVisibility(initialState.showCityLabels);
	businessLayers.update(
		buildAppBusinessLayers(
			initialState.workspaceCompute?.result ?? null,
			initialState.projectionStart,
			initialState.projectionEnd,
			initialState.projectionPercent,
			initialState.projectionStartSettings,
			initialState.projectionEndSettings,
			initialState.selectedCityIndex,
		),
	);
	countryMeshes.update(
		buildAppCountryMeshDescriptors(
			initialState.workspaceCompute?.result ?? null,
			initialState.projectionStart,
			initialState.projectionEnd,
			initialState.projectionPercent,
			initialState.projectionStartSettings,
			initialState.projectionEndSettings,
		),
	);
	coneMeshes.update(
		buildAppConeMeshDescriptors(
			initialState.workspaceCompute?.result ?? null,
			initialState.appState?.cities ?? [],
			initialState.projectionStart,
			initialState.projectionEnd,
			initialState.projectionPercent,
			initialState.projectionStartSettings,
			initialState.projectionEndSettings,
			initialState.selectedCityIndex,
			initialState.queryMatchedCityIndexes,
		),
	);
	applyCameraMode(initialState);
	hooks.onCityPick?.(activeCityIndex);
	hooks.onCameraModeChange?.(initialState.cameraMode);
	engine.runRenderLoop(() => {
		scene.render();
	});

	const resizeObserver = new ResizeObserver(() => engine.resize());
	resizeObserver.observe(canvas);

	return {
		update(state: AppSceneState) {
			syncState(state);
		},
		getStats(): AppSceneStats {
			return sceneStats;
		},
		dispose() {
			resizeObserver.disconnect();
			cityMarkers.dispose();
			countryMeshes.dispose();
			coneMeshes.dispose();
			businessLayers.dispose();
			scene.dispose();
			engine.dispose();
	},
};
}
