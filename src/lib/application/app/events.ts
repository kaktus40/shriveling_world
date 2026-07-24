import type { AppDatasetKey } from './dataset-loader';
import type { AppReplayCoordinator } from './replay';
import type { AppRuntimeProfile } from '../runtime';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import type { FinalConeRestrictionMode } from '$lib/domain/precompute';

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
	readonly setCountryInteriorPointSpacingDegrees: (degrees: number) => void;
	readonly setConeAngularPrecision: (precision: number) => void;
	readonly setConeStabilityLimit: (limit: number) => void;
	readonly setConeNeighborLimit: (limit: number) => void;
	readonly setConeRestrictionMode: (mode: FinalConeRestrictionMode) => void;
	readonly setConeVisible: (visible: boolean) => void;
	readonly requestReplay: (input: Parameters<AppReplayCoordinator['request']>[0]) => void | Promise<void>;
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
	readonly setCountryInteriorPointSpacingDegrees: (degrees: number) => void;
	readonly setConeAngularPrecision: (precision: number) => void;
	readonly setConeStabilityLimit: (limit: number) => void;
	readonly setConeNeighborLimit: (limit: number) => void;
	readonly setConeRestrictionMode: (mode: FinalConeRestrictionMode) => void;
	readonly setConeVisible: (visible: boolean) => void;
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
		setCountryInteriorPointSpacingDegrees(degrees: number): void {
			state.setCountryInteriorPointSpacingDegrees(degrees);
			state.requestReplay({ countryDensityChanged: true });
		},
		setConeAngularPrecision(precision: number): void {
			state.setConeAngularPrecision(precision);
			state.requestReplay({ angularPrecisionChanged: true });
		},
		setConeStabilityLimit(limit: number): void {
			state.setConeStabilityLimit(limit);
			state.requestReplay({ stabilityLimitChanged: true });
		},
		setConeNeighborLimit(limit: number): void {
			state.setConeNeighborLimit(limit);
			state.requestReplay({ neighborLimitChanged: true });
		},
		setConeRestrictionMode(mode: FinalConeRestrictionMode): void {
			state.setConeRestrictionMode(mode);
			state.requestReplay({ restrictionModeChanged: true });
		},
		setConeVisible(visible: boolean): void {
			state.setConeVisible(visible);
			state.requestReplay({ coneVisibilityChanged: true });
		},
		requestDatasetReplay(): void {
			state.requestReplay({ datasetChanged: true });
		},
	};
}
