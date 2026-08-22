/**
 * Public API surface for the Babylon pipeline host.
 *
 * This module is the stable contract between the Svelte shell (or any other UI)
 * and the rendering/compute library. It must remain independent of Svelte.
 */

import type { ComputeReplayBoundary } from '$lib/compute/core';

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
 * source files directly. The shell Svelte keeps the original files.
 */
export interface LoadDataInput {
	/** CSV files: up to 5 specific kinds (cities, transportNetwork, transportModes, transportModeSpeeds, populations) plus any enrichment files. */
	readonly csvFiles: ArrayBuffer[];
	/** GeoJSON FeatureCollection file describing country boundaries. */
	readonly geojson: ArrayBuffer;
	/** Optional profile override for this load (defaults to the init profile). */
	readonly profile?: 'webgl2' | 'webgpu';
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

// ---------------------------------------------------------------------------
// City query types.
// ---------------------------------------------------------------------------

/** Comparator for city query filters. */
export type QueryComparator = '<' | '<=' | '>' | '>=' | '=' | '<>' | 'empty' | 'not empty' | 'in';

/** One atomic filter in a city query. */
export interface QueryFilter {
	readonly fieldKey: string;
	readonly comparator: QueryComparator;
	readonly value: string | number | boolean | null;
}

/** Logical operator for combining filters. */
export type QueryLogicalOperator = 'AND' | 'OR';

/** A city query expression. */
export interface QueryExpression {
	readonly filters: QueryFilter[];
	readonly logicalOperator: QueryLogicalOperator;
}

/** Result of a city query execution. */
export interface QueryResult {
	/** Indexes of matched cities in the prepared dataset. */
	readonly matchedCityIndexes: readonly number[];
	/** Diagnostics from the query execution (errors, warnings). */
	readonly diagnostics: readonly { readonly severity: 'error' | 'warning'; readonly code: string; [key: string]: unknown }[];
}

// ---------------------------------------------------------------------------
// Pointer / picking types.
// ---------------------------------------------------------------------------

/** Type of Babylon.js mesh that was picked. */
export type MeshType = 'city' | 'cone' | 'curve' | 'country' | null;

/** Coordinates of a pointer event in normalized device coordinates. */
export interface PointerCoordinates {
	readonly x: number;
	readonly y: number;
}

/** World-space position of the picked point. */
export interface WorldPosition {
	readonly x: number;
	readonly y: number;
	readonly z: number;
}

/** Payload for pointer move events. */
export interface PointerMoveEvent {
	readonly x: number;
	readonly y: number;
	readonly meshType: MeshType;
	readonly cityIndex: number | null;
	readonly worldPosition: WorldPosition | null;
}

/** Payload for pointer down events. */
export interface PointerDownEvent {
	readonly x: number;
	readonly y: number;
	readonly meshType: MeshType;
	readonly cityIndex: number | null;
	readonly worldPosition: WorldPosition | null;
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

	// ---- profile switching -----------------------------------------------

	/** Switches the active GPU profile at any time. Full rebuild, scene preserved. */
	selectProfile(profile: 'webgl2' | 'webgpu'): Promise<void>;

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

	// ---- city query ------------------------------------------------------

	/**
	 * Executes a query against the loaded city dataset.
	 * Returns the indexes of cities matching the expression.
	 */
	queryCities(expression: QueryExpression): QueryResult;

	// ---- pointer / picking -----------------------------------------------

	/** Fired when the pointer moves over a mesh. */
	readonly onPointerMove: (callback: (event: PointerMoveEvent) => void) => () => void;

	/** Fired when the pointer is pressed on a mesh. */
	readonly onPointerDown: (callback: (event: PointerDownEvent) => void) => () => void;

	// ---- events ----------------------------------------------------------

	/** Fired when the Babylon runtime is ready. */
	readonly onRuntimeReady: (callback: () => void) => () => void;

	/** Fired when a replay boundary is emitted by the internal coordinator. */
	readonly onReplayBoundary: (callback: (boundary: ComputeReplayBoundary) => void) => () => void;

	/** Fired for raw pipeline events (e.g. raw-cones pending). */
	readonly onPipelineEvent: (callback: (event: { readonly type: string; readonly pending: boolean }) => void) => () => void;

	/** Fired for loader progress events. */
	readonly onProgress: (callback: (event: LoadDataProgressEvent) => void) => () => void;
}
