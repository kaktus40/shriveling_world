/**
 * debug/pipeline-entry.ts
 *
 * Instrumented pipeline wrapper for the debug harness.
 * Imports production functions and wraps them with timing/sniffers.
 * Built as a standalone IIFE bundle by Vite (see vite.debug.config.js).
 *
 * NOTE: static imports only. The IIFE build inlines dynamic imports, but the
 * Babylon engine factory uses `await import(...)` which produces separate
 * chunks that a single-file bundle cannot serve — so we construct the Engine
 * directly here instead of going through engine-factory.ts.
 */
import { loadAppDataset } from '$lib/application/app/dataset-loader';
import { prepareDatasetContext } from '$lib/domain/cones/dataset-context';
import { computeCones, disposeConeFinalizationRuntime } from '$lib/application/app/cone-finalization';
import { APP_DEFAULT_PROJECTION_SETTINGS, type ProjectionSettings } from '$lib/application/app/projection';
import type { FinalConeRestrictionMode } from '$lib/domain/topology/types';
import { createRawWebGpuConeEngine } from '$lib/compute/backends/raw-cone-runtime';
import { WebGl2ConeGpuEngine } from '$lib/compute/backends/webgl2-cone-runtime';
import { WebGpuConeGpuEngine } from '$lib/compute/backends/webgpu-cone-runtime';
import { createGpuContext, destroyGpuContext, type GpuContext } from '$lib/compute/backends/gpu-context';
import { createBabylonEngineOnContext, type BabylonEngineHandle } from '$lib/compute/backends/engine-factory';
import { Engine, WebGPUEngine } from '@babylonjs/core/Engines';
import type { ConeGpuEngine } from '$lib/compute/backends/cone-compute-backend';
import type { DatasetComputeContext } from '$lib/domain/cones/types';
import type { ConeFinalizationInput } from '$lib/application/app/cone-finalization';
import type { PreparedAppDataset } from '$lib/application/app/dataset-loader';
import type { AppProjectionMode } from '$lib/application/app/projection';

// ── State ────────────────────────────────────────────────────────────────
let gpuContext: GpuContext | null = null;
let babylonHandle: BabylonEngineHandle | null = null;
let gpuEngine: ConeGpuEngine | null = null;
let canvas: HTMLCanvasElement | null = null;
let preparedDataset: PreparedAppDataset | null = null;
let datasetCtx: DatasetComputeContext | null = null;
let currentYear: number | null = null;

// ── Logging / timing ─────────────────────────────────────────────────────
function log(stage: string, data?: Record<string, unknown>) {
	const entry = { ts: Date.now(), stage, ...data };
	console.log(JSON.stringify(entry));
}

function timer(): { stop: () => number } {
	const t = performance.now();
	return {
		stop: () => Math.round(performance.now() - t),
	};
}

// ── Engine creation ──────────────────────────────────────────────────────
export async function initEngine(profile: 'webgl2' | 'webgpu' = 'webgl2') {
	const tm = timer();
	log('initEngine:START', { profile });

	if (gpuEngine) {
		try { (gpuEngine as { disposeResources?: () => void }).disposeResources?.(); } catch { /* ignore */ }
		gpuEngine = null;
	}
	if (babylonHandle) {
		try { babylonHandle.dispose(); } catch { /* ignore */ }
		babylonHandle = null;
	}
	if (gpuContext) {
		await destroyGpuContext(gpuContext);
		gpuContext = null;
	}
	if (canvas) {
		canvas.remove();
		canvas = null;
	}

	canvas = document.createElement('canvas');
	canvas.width = 64;
	canvas.height = 64;
	canvas.style.position = 'fixed';
	canvas.style.top = '0';
	canvas.style.left = '0';
	canvas.style.width = '64px';
	canvas.style.height = '64px';
	canvas.style.zIndex = '99999';
	canvas.style.opacity = '0.5';
	canvas.style.pointerEvents = 'none';
	document.body.appendChild(canvas);

	gpuContext = await createGpuContext(profile, canvas, { requiredFeatures: ['timestamp-query'] });
	babylonHandle = await createBabylonEngineOnContext(profile, gpuContext);

	if (profile === 'webgpu') {
		gpuEngine = new WebGpuConeGpuEngine(gpuContext.device!);
	} else {
		gpuEngine = new WebGl2ConeGpuEngine(babylonHandle.engine as Engine, gpuContext.gl!);
	}

	log('initEngine:DONE', { profile, ms: tm.stop() });
	return { profile };
}

// ── Dataset loading ──────────────────────────────────────────────────────
export async function loadDataset(key: string, opts?: { baseUrl?: string }) {
	if (!preparedDatasetAllowed()) throw new Error('Engine disposed.');
	const tm = timer();
	log('loadDataset:START', { key });

	const timingLog: Array<{ stage: string; ms: number }> = [];
	const baseUrl = opts?.baseUrl ?? `${location.origin}`;
	const sameOriginFetch: typeof fetch = (input, init) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : String(input);
		const fullUrl = url.startsWith('/') ? `${baseUrl}${url}` : url;
		return fetch(fullUrl, init);
	};

	preparedDataset = await loadAppDataset(
		key,
		(evt) => {
			if (typeof evt === 'number') {
				log('loadDataset:PROGRESS', { phase: evt });
			} else if (evt && typeof evt === 'object' && 'kind' in evt) {
				log('loadDataset:ISSUE', { issue: evt });
			}
		},
		sameOriginFetch,
		(timing) => {
			timingLog.push({ stage: timing.stage, ms: Math.round(timing.durationMs) });
		},
	);
	datasetCtx = null;

	const ms = tm.stop();
	log('loadDataset:DONE', {
		key,
		ms,
		cityCount: preparedDataset.cities.length,
		edgeCount: preparedDataset.edges.length,
		yearCount: preparedDataset.yearValues.length,
		timings: timingLog,
	});

	return {
		cityCount: preparedDataset.cities.length,
		edgeCount: preparedDataset.edges.length,
		yearCount: preparedDataset.yearValues.length,
		yearValues: preparedDataset.yearValues,
		ms,
	};
}

function preparedDatasetAllowed(): boolean {
	return !!engineHandle || preparedDataset !== null || datasetCtx !== null;
}

// ── Context preparation ──────────────────────────────────────────────────
export async function prepareContext(opts?: { sectorCount?: number; neighborLimit?: number; azimuthSampleCount?: number }) {
	if (!preparedDataset) throw new Error('No dataset loaded. Call loadDataset first.');
	if (!gpuEngine) throw new Error('No engine. Call initEngine first.');

	const sectorCount = opts?.sectorCount ?? 20;
	const neighborLimit = opts?.neighborLimit ?? 5;
	const azimuthSampleCount = opts?.azimuthSampleCount ?? 72;

	const tm = timer();
	log('prepareContext:START', { sectorCount, neighborLimit, azimuthSampleCount });

	datasetCtx = await prepareDatasetContext(
		preparedDataset,
		sectorCount,
		neighborLimit,
		gpuEngine,
		azimuthSampleCount,
	);

	const ms = tm.stop();
	log('prepareContext:DONE', {
		ms,
		cityCount: datasetCtx.cityCount,
		hasStaticTown: !!datasetCtx.staticTown,
		hasEdgeAlphaAtlas: !!datasetCtx.edgeAlphaAtlas,
		hasGpuResidentAlphaChain: !!datasetCtx.gpuResidentAlphaChain,
		tPaysLength: datasetCtx.tPays.length,
	});

	return {
		cityCount: datasetCtx.cityCount,
		ms,
		hasEdgeAlphaAtlas: !!datasetCtx.edgeAlphaAtlas,
		hasGpuResidentAlphaChain: !!datasetCtx.gpuResidentAlphaChain,
	};
}

// ── Cone computation ─────────────────────────────────────────────────────
export async function runCones(
	year: number,
	opts?: {
		angularPrecisionDeg?: number;
		restrictionMode?: FinalConeRestrictionMode;
		coneLengthMeters?: number;
		projectionStart?: AppProjectionMode;
		projectionEnd?: AppProjectionMode;
		projectionPercent?: number;
	},
) {
	if (!preparedDataset) throw new Error('No dataset loaded. Call loadDataset first.');
	if (!gpuEngine) throw new Error('No engine. Call initEngine first.');
	if (!datasetCtx) throw new Error('No context. Call prepareContext first.');

	const angularPrecisionDeg = opts?.angularPrecisionDeg ?? 1;
	const restrictionMode: FinalConeRestrictionMode = opts?.restrictionMode ?? 'country-and-cones';
	const coneLengthMeters = opts?.coneLengthMeters ?? datasetCtx.staticTown.coneLengthMeters;
	const projectionStart = opts?.projectionStart ?? 'none';
	const projectionEnd = opts?.projectionEnd ?? 'none';
	const projectionPercent = opts?.projectionPercent ?? 100;

	const tm = timer();
	log('runCones:START', { year, angularPrecisionDeg, restrictionMode, coneLengthMeters });

	const projectionSettings: ProjectionSettings = APP_DEFAULT_PROJECTION_SETTINGS;
	const input: ConeFinalizationInput = {
		preparedDataset,
		year,
		angularPrecisionDeg,
		restrictionMode,
		coneLengthMeters,
		projectionStart,
		projectionEnd,
		projectionPercent,
		projectionStartSettings: projectionSettings,
		projectionEndSettings: projectionSettings,
	};

	const descriptors = await computeCones(input, gpuEngine, datasetCtx);
	currentYear = year;

	const ms = tm.stop();
	log('runCones:DONE', { year, ms, descriptorCount: descriptors.length });

	return { year, descriptorCount: descriptors.length, ms };
}

// ── State query ──────────────────────────────────────────────────────────
export function getState() {
	return {
		engineProfile: engineHandle?.profile ?? null,
		datasetKey: preparedDataset?.appDatasetKey ?? null,
		cityCount: preparedDataset?.cities.length ?? 0,
		edgeCount: preparedDataset?.edges.length ?? 0,
		yearValues: preparedDataset?.yearValues ?? [],
		hasContext: !!datasetCtx,
		currentYear,
		hasGpuResidentAlphaChain: !!datasetCtx?.gpuResidentAlphaChain,
	};
}

// ── Cleanup ──────────────────────────────────────────────────────────────
export function dispose() {
	log('dispose:START');
	disposeConeFinalizationRuntime();
	if (gpuEngine) {
		try { (gpuEngine as { disposeResources?: () => void }).disposeResources?.(); } catch { /* ignore */ }
		gpuEngine = null;
	}
	if (babylonHandle) {
		try { babylonHandle.dispose(); } catch { /* ignore */ }
		babylonHandle = null;
	}
	if (gpuContext) {
		destroyGpuContext(gpuContext);
		gpuContext = null;
	}
	if (canvas) {
		canvas.remove();
		canvas = null;
	}
	preparedDataset = null;
	datasetCtx = null;
	currentYear = null;
	log('dispose:DONE');
}

// ── Expose to window for the debug page ──────────────────────────────────
const API = {
	initEngine,
	loadDataset,
	prepareContext,
	runCones,
	getState,
	dispose,
} as const;

(window as unknown as Record<string, unknown>).__DEBUG_PIPELINE__ = API;

log('pipeline-entry:LOADED');
