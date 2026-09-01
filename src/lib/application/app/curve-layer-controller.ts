import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { PreparedDatasetWithTimeline } from '$lib/domain/dataset';
import { buildAnnualCurveEntryForPreparedDataset, type AnnualCurveCacheEntry, type StaticTownPrecompute } from '$lib/domain/topology';
import type { AppProjectionMode, ProjectionSettings } from './projection';
import type { CurveSettings } from './curve-settings';
import type { CurveMeshDescriptor } from './curve-finalization';
import type { CurveComputeKernel, CurveComputeContext } from '$lib/compute/backends/curve-compute-backend';
import { createAnnualCache, type AnnualCache } from './annual-cache';
import { createUpdatableTube, type PersistentLayerController, type RebuildTier } from './persistent-layers';

export interface CurveLayerBuildDescriptor {
	readonly preparedDataset: PreparedDatasetWithTimeline;
	readonly year: number | null;
	readonly roadAlpha: number;
	readonly projectionStart: AppProjectionMode;
	readonly projectionEnd: AppProjectionMode;
	readonly projectionPercent: number;
	readonly projectionStartSettings: ProjectionSettings;
	readonly projectionEndSettings: ProjectionSettings;
	readonly curveSettings: CurveSettings;
	readonly kernel: CurveComputeKernel | null;
	readonly staticTown?: StaticTownPrecompute;
}

export interface CurveLayerController extends PersistentLayerController<CurveLayerBuildDescriptor, CurveLayerBuildDescriptor> {
	readonly curveCount: number;
}

interface CurveMeshState {
	readonly tube: ReturnType<typeof createUpdatableTube>;
	readonly descriptor: CurveMeshDescriptor;
}

interface CurveLayerRuntime {
	readonly scene: Scene;
	readonly kernel: CurveComputeKernel;
	readonly datasetKey: string;
	readonly year: number | null;
	context: CurveComputeContext | null;
	annualCurveCache: AnnualCache<AnnualCurveCacheEntry> | null;
	meshes: CurveMeshState[];
	material: StandardMaterial;
	ready: boolean;
	curveCount: number;
	lastReplaySignature: string | null;
	lastTopologySignature: string | null;
}

function buildMaterial(scene: Scene, curveSettings: CurveSettings): StandardMaterial {
	const material = new StandardMaterial('curve-material', scene);
	material.disableLighting = true;
	material.backFaceCulling = false;
	material.emissiveColor = new Color3(...curveSettings.color);
	material.diffuseColor = new Color3(...curveSettings.color);
	material.alpha = Math.max(0, Math.min(1, curveSettings.opacity));
	return material;
}

function replaySignature(descriptor: CurveLayerBuildDescriptor): string {
	return [
		descriptor.preparedDataset.datasetKey,
		descriptor.year ?? 'none',
		descriptor.roadAlpha,
		descriptor.projectionStart,
		descriptor.projectionEnd,
		descriptor.projectionPercent,
		descriptor.projectionStartSettings.referenceLongitudeRadians,
		descriptor.projectionEndSettings.referenceLongitudeRadians,
		descriptor.curveSettings.pointsPerCurve,
	].join('|');
}

function topologySignature(descriptor: CurveLayerBuildDescriptor): string {
	return [
		descriptor.preparedDataset.datasetKey,
		descriptor.year ?? 'none',
		descriptor.preparedDataset.edges.length,
		descriptor.curveSettings.pointsPerCurve,
		descriptor.curveSettings.tubeRadius,
	].join('|');
}

function updateMaterial(material: StandardMaterial, curveSettings: CurveSettings): void {
	material.alpha = Math.max(0, Math.min(1, curveSettings.opacity));
	material.diffuseColor = new Color3(...curveSettings.color);
	material.emissiveColor = new Color3(...curveSettings.color);
}

function buildDispatchInput(descriptor: CurveLayerBuildDescriptor): Parameters<CurveComputeKernel['dispatch']>[1] {
	return {
		year: descriptor.year,
		roadAlpha: descriptor.roadAlpha,
		projectionStart: descriptor.projectionStart,
		projectionEnd: descriptor.projectionEnd,
		projectionPercent: descriptor.projectionPercent,
		projectionStartSettings: descriptor.projectionStartSettings,
		projectionEndSettings: descriptor.projectionEndSettings,
		pointsPerCurve: descriptor.curveSettings.pointsPerCurve,
		curveSettings: descriptor.curveSettings,
	};
}

function buildPathsFromOutput(output: Float32Array, edgeCount: number, pointsPerCurve: number): Vector3[][] {
	const paths: Vector3[][] = [];
	for (let edgeIndex = 0; edgeIndex < edgeCount; edgeIndex += 1) {
		const path: Vector3[] = [];
		for (let sampleIndex = 0; sampleIndex < pointsPerCurve; sampleIndex += 1) {
			const base = (edgeIndex * pointsPerCurve + sampleIndex) * 4;
			path.push(new Vector3(
				output[base + 0] ?? 0,
				output[base + 1] ?? 0,
				output[base + 2] ?? 0,
			));
		}
		paths.push(path);
	}
	return paths;
}

function createCurveMeshStates(
	scene: Scene,
	descriptor: CurveLayerBuildDescriptor,
	paths: readonly Vector3[][],
	material: StandardMaterial,
): CurveMeshState[] {
	const meshes: CurveMeshState[] = [];
	for (let edgeIndex = 0; edgeIndex < paths.length; edgeIndex += 1) {
		const path = paths[edgeIndex];
		const tube = createUpdatableTube(scene, `curve-${edgeIndex}`, path, {
			radius: descriptor.curveSettings.tubeRadius,
			tessellation: 6,
			cap: Mesh.CAP_ALL,
		});
		tube.mesh.material = material;
		tube.mesh.isVisible = descriptor.curveSettings.visible;
		meshes.push({
			tube,
			descriptor: {
				name: tube.mesh.name,
				path,
				edgeIndex,
				originCityIndex: descriptor.preparedDataset.edges[edgeIndex]?.originCityIndex ?? 0,
				destinationCityIndex: descriptor.preparedDataset.edges[edgeIndex]?.destinationCityIndex ?? 0,
				opacity: descriptor.curveSettings.opacity,
				color: descriptor.curveSettings.color,
			},
		});
	}
	return meshes;
}

function rebuildCurveMeshes(
	runtime: CurveLayerRuntime,
	descriptor: CurveLayerBuildDescriptor,
	paths: readonly Vector3[][],
): void {
	for (const meshState of runtime.meshes) {
		disposeMeshState(meshState);
	}
	runtime.meshes = [];
	updateMaterial(runtime.material, descriptor.curveSettings);
	runtime.meshes = createCurveMeshStates(runtime.scene, descriptor, paths, runtime.material);
	runtime.curveCount = runtime.meshes.length;
	runtime.ready = true;
	runtime.lastTopologySignature = topologySignature(descriptor);
	for (const meshState of runtime.meshes) {
		meshState.tube.mesh.isVisible = descriptor.curveSettings.visible;
	}
}

function disposeMeshState(state: CurveMeshState): void {
	state.tube.mesh.dispose(true, true);
}

function disposeRuntime(runtime: CurveLayerRuntime | null): void {
	if (!runtime) {
		return;
	}
	for (const meshState of runtime.meshes) {
		disposeMeshState(meshState);
	}
	runtime.meshes = [];
	runtime.material.dispose();
	runtime.annualCurveCache?.dispose();
	runtime.annualCurveCache = null;
	runtime.context = null;
	runtime.ready = false;
	runtime.curveCount = 0;
	runtime.lastReplaySignature = null;
	runtime.lastTopologySignature = null;
}

export function createCurveLayerController(): CurveLayerController {
	let runtime: CurveLayerRuntime | null = null;

	async function build(descriptor: CurveLayerBuildDescriptor, scene: Scene): Promise<void> {
		disposeRuntime(runtime);
		const kernel = descriptor.kernel;
		if (!kernel) {
			return;
		}
		const annualCurveCache = createAnnualCache<AnnualCurveCacheEntry>(async (year: number) =>
			buildAnnualCurveEntryForPreparedDataset(descriptor.preparedDataset, year, descriptor.staticTown),
		);
		annualCurveCache.schedule(descriptor.preparedDataset.yearValues, descriptor.year);
		const annualCurveCacheEntry = descriptor.year === null ? null : await annualCurveCache.get(descriptor.year);
		const context = kernel.prepare(descriptor.preparedDataset, descriptor.year, annualCurveCacheEntry, descriptor.staticTown?.cityNed2EcefMatrices);
		if (!context) {
			annualCurveCache.dispose();
			return;
		}
		const material = buildMaterial(scene, descriptor.curveSettings);
		const tempRuntime: CurveLayerRuntime = {
			scene,
			kernel,
			datasetKey: descriptor.preparedDataset.datasetKey,
			year: descriptor.year,
			context,
			annualCurveCache,
			meshes: [],
			material,
			ready: false,
			curveCount: context.curveCount,
			lastReplaySignature: null,
			lastTopologySignature: null,
		};
		const output = await kernel.dispatch(context, buildDispatchInput(descriptor));
		const pointsPerCurve = Math.max(5, Math.min(360, Math.round(descriptor.curveSettings.pointsPerCurve)));
		const paths = buildPathsFromOutput(output, context.curveCount, pointsPerCurve);
		const meshes = createCurveMeshStates(scene, descriptor, paths, material);
		tempRuntime.meshes = meshes;
		tempRuntime.ready = true;
		tempRuntime.curveCount = meshes.length;
		tempRuntime.lastReplaySignature = replaySignature(descriptor);
		tempRuntime.lastTopologySignature = topologySignature(descriptor);
		runtime = tempRuntime;
	}

	async function replay(descriptor: CurveLayerBuildDescriptor, tier: RebuildTier): Promise<void> {
		const currentRuntime = runtime;
		if (!currentRuntime) {
			return;
		}
		if (tier === 'reset') {
			await build(descriptor, currentRuntime.scene);
			return;
		}
		if (!currentRuntime.ready || !currentRuntime.kernel || !currentRuntime.context) {
			await build(descriptor, currentRuntime.scene);
			return;
		}
		if (currentRuntime.kernel !== descriptor.kernel || currentRuntime.datasetKey !== descriptor.preparedDataset.datasetKey || currentRuntime.year !== descriptor.year) {
			await build(descriptor, currentRuntime.scene);
			return;
		}
		if (runtime !== currentRuntime) {
			return;
		}
		if (currentRuntime.annualCurveCache) {
			currentRuntime.annualCurveCache.schedule(descriptor.preparedDataset.yearValues, descriptor.year);
		}

		const nextReplaySignature = replaySignature(descriptor);
		const nextTopologySignature = topologySignature(descriptor);
		const pointsPerCurve = Math.max(5, Math.min(360, Math.round(descriptor.curveSettings.pointsPerCurve)));
		const output = await currentRuntime.kernel.dispatch(currentRuntime.context, buildDispatchInput(descriptor));
		if (runtime !== currentRuntime) {
			return;
		}
		const paths = buildPathsFromOutput(output, currentRuntime.context.curveCount, pointsPerCurve);

		if (tier === 'topology' || nextTopologySignature !== runtime.lastTopologySignature) {
			rebuildCurveMeshes(runtime, descriptor, paths);
			runtime.lastReplaySignature = nextReplaySignature;
			return;
		}

		if (nextReplaySignature !== runtime.lastReplaySignature) {
			for (let edgeIndex = 0; edgeIndex < runtime.meshes.length; edgeIndex += 1) {
				const state = runtime.meshes[edgeIndex];
				const path = paths[edgeIndex];
				if (!state || !path) continue;
				state.tube.updatePath(path);
				state.tube.mesh.isVisible = descriptor.curveSettings.visible;
			}
		}

		updateMaterial(runtime.material, descriptor.curveSettings);
		for (const meshState of runtime.meshes) {
			meshState.tube.mesh.isVisible = descriptor.curveSettings.visible;
		}
		runtime.lastReplaySignature = nextReplaySignature;
		runtime.lastTopologySignature = nextTopologySignature;
	}

	function dispose(): void {
		disposeRuntime(runtime);
		runtime = null;
	}

	return {
		build,
		replay,
		dispose,
		get meshCount(): number {
			return runtime?.curveCount ?? 0;
		},
		get ready(): boolean {
			return runtime?.ready ?? false;
		},
		get curveCount(): number {
			return runtime?.curveCount ?? 0;
		},
	};
}
