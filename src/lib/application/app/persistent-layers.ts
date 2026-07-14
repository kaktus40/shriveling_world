import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';

export type RebuildTier = 'replay' | 'topology' | 'reset';

export interface PersistentLayerAttributeMask {
	readonly positions: boolean;
	readonly indices: boolean;
	readonly uvs: boolean;
}

export interface PersistentLayerController<Descriptor, ReplayInput> {
	build(descriptor: Descriptor, scene: Scene): Promise<void> | void;
	replay(input: ReplayInput, tier: RebuildTier): Promise<void> | void;
	dispose(): void;
	readonly meshCount: number;
	readonly ready: boolean;
}

export interface UpdatablePositionMesh {
	updateVerticesData(kind: string, data: Float32Array, updateExtends?: boolean): void;
	refreshBoundingInfo(force?: boolean): void;
}

export function applyUpdatablePositionData(mesh: UpdatablePositionMesh, positions: Float32Array): void {
	mesh.updateVerticesData(VertexBuffer.PositionKind, positions, false);
	mesh.refreshBoundingInfo(true);
}

export interface UpdatableVertexData {
	applyToMesh(mesh: Mesh, updatable: boolean): void;
}

export function rebuildMeshTopology(mesh: Mesh, vertexData: UpdatableVertexData): void {
	vertexData.applyToMesh(mesh, true);
	mesh.refreshBoundingInfo(true);
}

export interface UpdatableTubeOptions {
	readonly radius?: number;
	readonly tessellation?: number;
	readonly cap?: number;
	readonly updatable?: boolean;
	readonly [key: string]: unknown;
}

export interface TubeBuilderLike {
	CreateTube(name: string, options: UpdatableTubeOptions & { path: readonly Vector3[]; instance?: Mesh }, scene: Scene): Mesh;
}

export interface UpdatableTubeHandle {
	readonly mesh: Mesh;
	updatePath(path: readonly Vector3[]): void;
}

export function createUpdatableTube(
	scene: Scene,
	name: string,
	path: readonly Vector3[],
	options: UpdatableTubeOptions = {},
	meshBuilder: TubeBuilderLike = MeshBuilder,
): UpdatableTubeHandle {
	const mesh = meshBuilder.CreateTube(name, { ...options, path, updatable: true }, scene);

	return {
		mesh,
		updatePath(nextPath: readonly Vector3[]): void {
			meshBuilder.CreateTube(name, { ...options, path: nextPath, instance: mesh, updatable: true }, scene);
			mesh.refreshBoundingInfo(true);
		},
	};
}
