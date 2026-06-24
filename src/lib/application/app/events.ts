import type { AppDatasetKey } from './load-reduced-dataset';
import type { AppReplayCoordinator } from './replay';
import type { AppRuntimeProfile } from '../runtime';
import type { AppProjectionMode, ProjectionSettings } from './projection';

/** Mutable app shell state updated by the event controller. */
export interface AppEventControllerState {
	readonly setSelectedDatasetKey: (datasetKey: AppDatasetKey) => void;
	readonly setSelectedProfile: (profile: AppRuntimeProfile) => void;
	readonly setSelectedYear: (year: number | null) => void;
	readonly setProjectionStart: (projection: AppProjectionMode) => void;
	readonly setProjectionEnd: (projection: AppProjectionMode) => void;
	readonly setProjectionPercent: (percent: number) => void;
	readonly setProjectionStartSettings: (settings: ProjectionSettings) => void;
	readonly setProjectionEndSettings: (settings: ProjectionSettings) => void;
	readonly setCountryMaterialOpacityPercent: (percent: number) => void;
	readonly setCountryExtrusionPercent: (percent: number) => void;
	readonly requestReplay: (input: Parameters<AppReplayCoordinator['request']>[0]) => void;
}

/** Centralized event handlers for the application shell. */
export interface AppEventController {
	readonly selectDataset: (datasetKey: AppDatasetKey) => void;
	readonly selectProfile: (profile: AppRuntimeProfile) => void;
	readonly setYear: (year: number | null) => void;
	readonly setProjectionStart: (projection: AppProjectionMode) => void;
	readonly setProjectionEnd: (projection: AppProjectionMode) => void;
	readonly setProjectionPercent: (percent: number) => void;
	readonly setProjectionStartSettings: (settings: ProjectionSettings) => void;
	readonly setProjectionEndSettings: (settings: ProjectionSettings) => void;
	readonly setCountryMaterialOpacityPercent: (percent: number) => void;
	readonly setCountryExtrusionPercent: (percent: number) => void;
	readonly requestDatasetReplay: () => void;
}

/**
 * Creates a single event surface for the app shell.
 *
 * The controller keeps all user-driven mutations in one place and forwards the
 * relevant changes to the replay coordinator.
 */
export function createAppEventController(state: AppEventControllerState): AppEventController {
	return {
		selectDataset(datasetKey: AppDatasetKey): void {
			state.setSelectedDatasetKey(datasetKey);
		},
		selectProfile(profile: AppRuntimeProfile): void {
			state.setSelectedProfile(profile);
			state.requestReplay({ profileChanged: true });
		},
		setYear(year: number | null): void {
			state.setSelectedYear(year);
			state.requestReplay({ yearChanged: true });
		},
		setProjectionStart(projection: AppProjectionMode): void {
			state.setProjectionStart(projection);
			state.requestReplay({ projectionChanged: true });
		},
		setProjectionEnd(projection: AppProjectionMode): void {
			state.setProjectionEnd(projection);
			state.requestReplay({ projectionChanged: true });
		},
		setProjectionPercent(percent: number): void {
			state.setProjectionPercent(percent);
			state.requestReplay({ projectionChanged: true });
		},
		setProjectionStartSettings(settings: ProjectionSettings): void {
			state.setProjectionStartSettings(settings);
			state.requestReplay({ projectionChanged: true });
		},
		setProjectionEndSettings(settings: ProjectionSettings): void {
			state.setProjectionEndSettings(settings);
			state.requestReplay({ projectionChanged: true });
		},
		setCountryMaterialOpacityPercent(percent: number): void {
			state.setCountryMaterialOpacityPercent(percent);
		},
		setCountryExtrusionPercent(percent: number): void {
			state.setCountryExtrusionPercent(percent);
			state.requestReplay({ countryExtrusionChanged: true });
		},
		requestDatasetReplay(): void {
			state.requestReplay({ datasetChanged: true });
		},
	};
}
