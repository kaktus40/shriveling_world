import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { UpdatablePositionMesh } from '$lib/application/app/persistent-layers';

export function applyUpdatablePositionData(mesh: UpdatablePositionMesh, positions: Float32Array): void {
	mesh.updateVerticesData(VertexBuffer.PositionKind, positions, false);
	mesh.refreshBoundingInfo(true);
}
