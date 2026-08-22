/**
 * Public API surface for the Babylon pipeline host.
 *
 * This module is the stable contract between the Svelte shell (or any other UI)
 * and the rendering/compute library. It must remain independent of Svelte.
 */

import type { ComputeReplayBoundary } from '$lib/compute/core';
import type { PreparedAppDataset } from '$lib/application/app/dataset-loader';

export type { ComputeReplayBoundary } from '$lib/compute/core';

// ---------------------------------------------------------------------------
// Progress / diagnostics emitted while loading raw CSV + GeoJSON files.
// ---------------------------------------------------------------------------

/** Loader phase emitted step-by-step during `loadData`. */
export interface LoadDataPhase {
	readonly kind: 'phase';
	readonly phaseIndex: number;
	readonly phaseCount: number;
	readonly label: string;
}

/** Diagnostic emitted while parsing or preparing the raw files. */
export interface LoadDataIssue {
	readonly kind: 'issue';
	readonly level: 'warning' | 'error';
	readonly message: string;
	readonly source?: string;
}

/** Timing diagnostic for a sub-step of the loader. */
export interface LoadDataTiming {
	readonly kind: 'timing';
	readonly stage: string;
	readonly durationMs: number;
}

/** Union type for loader progress events. */
export type LoadDataProgressEvent = LoadDataPhase | LoadDataIssue | LoadDataTiming;

/** Callback invoked by the loader as work progresses. */
export type LoadDataProgressCallback = (event: LoadDataProgressEvent) => void | Promise<void>;

// ---------------------------------------------------------------------------
// Input accepted by the loader.
// ---------------------------------------------------------------------------

/**
 * Raw files accepted by the pipeline host.
 *
 * There is no dataset cache and no dataset key: the caller supplies the
 * source files directly.
 */
export interface LoadDataInput {
	/** Ordered list of CSV files (cities, transport network, scientific…). */
	readonly csvFiles: ArrayBuffer[];
	/** GeoJSON FeatureCollection file describing country boundaries. */
	readonly geojson: ArrayBuffer;
	/** Optional progress callback, forwarded to the internal loader. */
	readonly onProgress?: LoadDataProgressCallback;
}

// ---------------------------------------------------------------------------
// Initialization parameters for the host.
// ---------------------------------------------------------------------------

/**
 * Parameters required to bootstrap the Babylon pipeline host.
 *
 * The caller provides an already-created Babylon.js engine and scene, plus
 * the host element used for resize observation.
 */
export interface PipelineHostInit {
	readonly engine: import('@babylonjs/core/Engines/abstractEngine').AbstractEngine;
	readonly scene: import('@babylonjs/core/scene').Scene;
	readonly host: HTMLElement;
	readonly profile?: 'webgl2' | 'webgpu';
}

// ---------------------------------------------------------------------------
// Read-only dataset descriptors exposed by the host.
// ---------------------------------------------------------------------------

/** Lightweight description of the loaded dataset. */
export interface DatasetDescriptor {
	readonly cityCount: number;
	readonly edgeCount: number;
	readonly yearSpan: readonly number[];
	readonly firstYear: number;
	readonly lastYear: number;
	readonly countryCount: number;
}

/** Runtime settings for the cone layer (mutable via setters). */
export interface ConeRuntimeSettings {
	readonly angularPrecision: 1 | 5 | 15 | 30;
	readonly sectorCount: number;
	readonly neighborLimit: number;
	readonly restrictionMode: 'raw' | 'cones-only' | 'country-only' | 'country-and-cones';
	readonly coneLengthKm: number;
	readonly visible: boolean;
}

/** Runtime settings for the curve layer (mutable via setters). */
export interface CurveRuntimeSettings {
	readonly pointsPerCurve: number;
	readonly tubeRadius: number;
	readonly visible: boolean;
	readonly opacity: number;
	readonly color: readonly [number, number, number];
}

/** Runtime settings for the country layer. */
export interface CountryRuntimeSettings {
	readonly interiorPointSpacingDegrees: number;
	readonly contourMaxSegmentDegrees: number;
	readonly extrusionPercent: number;
	readonly materialOpacity: number;
}

/** Runtime projection state. */
export interface ProjectionRuntimeState {
	readonly start: string;
	readonly end: string;
	readonly percent: number;
}

// ---------------------------------------------------------------------------
// Pipeline host interface (getters / setters).
// ---------------------------------------------------------------------------

/**
 * Main pipeline host interface returned by the loader.
 *
 * Read-only properties expose dataset/runtime state.
 * Setters trigger the minimal necessary rebuild.
 * Mesh-only setters update the Babylon.js material/mesh without recomputing.
 */
export interface PipelineHost {
	// ---- lifecycle -------------------------------------------------------

	/** Loads raw CSV + GeoJSON files and prepares the dataset. */
	loadData(input: LoadDataInput): Promise<void>;

	/** Releases all GPU resources, stops the render loop, destroys the scene. */
	dispose(): void;

	// ---- read-only dataset state -----------------------------------------

	/** Returns a descriptor of the loaded dataset, or `null` if none loaded. */
	readonly dataset: DatasetDescriptor | null;

	/** Returns the active runtime profile ('webgl2' | 'webgpu'). */
	readonly profile: 'webgl2' | 'webgpu';

	// ---- cone settings (getters + setters) -------------------------------

	/** Cone angular precision in degrees. Rebuilds cones from static towns when changed. */
	readonly coneAngularPrecision: 1 | 5 | 15 | 30;
	setConeAngularPrecision(value: 1 | 5 | 15 | 30): void;

	/** Number of azimuth sectors for static-town precompute. Rebuilds cones when changed. */
	readonly coneSectorCount: number;
	setConeSectorCount(value: number): void;

	/** Maximum number of neighbor candidates per city. Rebuilds cones when changed. */
	readonly coneNeighborLimit: number;
	setConeNeighborLimit(value: number): void;

	/** Restriction mode applied during cone finalization. Rebuilds cones when changed. */
	readonly coneRestrictionMode: 'raw' | 'cones-only' | 'country-only' | 'country-and-cones';
	setConeRestrictionMode(value: 'raw' | 'cones-only' | 'country-only' | 'country-and-cones'): void;

	/** Fixed cone length in kilometers, derived from dataset distances at load time. Read-only. */
	readonly coneLengthKm: number;

	/** Cone layer visibility. Babylon.js mesh property, no rebuild. */
	readonly coneVisible: boolean;
	setConeVisible(value: boolean): void;

	// ---- curve settings (getters + setters) ------------------------------

	readonly curvePointsPerCurve: number;
	setCurvePointsPerCurve(value: number): void;

	readonly curveTubeRadius: number;
	setCurveTubeRadius(value: number): void;

	/** Curve layer visibility. Babylon.js mesh property, no rebuild. */
	readonly curveVisible: boolean;
	setCurveVisible(value: boolean): void;

	/** Curve opacity. Babylon.js mesh property, no rebuild. */
	readonly curveOpacity: number;
	setCurveOpacity(value: number): void;

	/** Curve RGB color. Babylon.js mesh property, no rebuild. */
	readonly curveColor: readonly [number, number, number];
	setCurveColor(value: readonly [number, number, number]): void;

	// ---- country settings (getters + setters) -----------------------------

	readonly countryInteriorPointSpacingDegrees: number;
	setCountryInteriorPointSpacingDegrees(value: number): void;

	/** Country extrusion percentage. Rebuilds country layer when changed. */
	readonly countryExtrusionPercent: number;
	setCountryExtrusionPercent(value: number): void;

	/** Country material opacity. Babylon.js material property, no rebuild. */
	readonly countryMaterialOpacity: number;
	setCountryMaterialOpacity(value: number): void;

	// ---- projection (getters + setters) -----------------------------------

	readonly projectionStart: string;
	setProjectionStart(value: string): void;

	readonly projectionEnd: string;
	setProjectionEnd(value: string): void;

	readonly projectionPercent: number;
	setProjectionPercent(value: number): void;

	// ---- year (setter only, no getter needed here) ------------------------

	/** Active year. Rebuilds cones + curves when changed. */
	setYear(year: number): void;

	// ---- runtime profile --------------------------------------------------

	/** Switches the active GPU profile. Full rebuild. */
	selectProfile(profile: 'webgl2' | 'webgpu'): Promise<void>;

	// ---- events ----------------------------------------------------------

	/** Fired when the Babylon runtime is ready. */
	readonly onRuntimeReady: (callback: () => void) => () => void;

	/** Fired when a replay boundary is emitted by the internal coordinator. */
	readonly onReplayBoundary: (callback: (boundary: ComputeReplayBoundary) => void) => () => void;

	/** Fired for raw pipeline events (e.g. raw-cones pending). */
	readonly onPipelineEvent: (callback: (event: { readonly type: string; readonly pending: boolean }) => void) => () => void;
}
