import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import {
	createUpdatableTube,
	rebuildMeshTopology,
} from '$lib/application/app/persistent-layers';
import { applyUpdatablePositionData } from '../../helpers/persistent-layers';

describe('layer runtime helpers', () => {
	it('updates positions without recreating the mesh', () => {
		const mesh = {
			updateVerticesData: vi.fn(),
			refreshBoundingInfo: vi.fn(),
		};

		applyUpdatablePositionData(mesh, new Float32Array([1, 2, 3]));

		expect(mesh.updateVerticesData).toHaveBeenCalledWith('position', expect.any(Float32Array), false);
		expect(mesh.refreshBoundingInfo).toHaveBeenCalledWith(true);
	});

	it('rebuilds topology in place', () => {
		const mesh = {
			refreshBoundingInfo: vi.fn(),
		} as unknown as Mesh;
		const vertexData = {
			applyToMesh: vi.fn(),
		};

		rebuildMeshTopology(mesh, vertexData);

		expect(vertexData.applyToMesh).toHaveBeenCalledWith(mesh, true);
		expect(mesh.refreshBoundingInfo).toHaveBeenCalledWith(true);
	});

	it('updates tubes in place', () => {
		const createdMeshes: Array<{ name: string; options: Record<string, unknown> }> = [];
		const tubeMesh = { refreshBoundingInfo: vi.fn() } as unknown as Mesh;
		const builder = {
			CreateTube(name: string, options: Record<string, unknown>) {
				createdMeshes.push({ name, options });
				return tubeMesh;
			},
		};

		const handle = createUpdatableTube(
			{} as never,
			'curve-a',
			[Vector3.Zero(), new Vector3(1, 0, 0)],
			{ radius: 0.1, tessellation: 8 },
			builder,
		);

		handle.updatePath([Vector3.Zero(), new Vector3(0, 1, 0)]);

		expect(createdMeshes).toHaveLength(2);
		expect(createdMeshes[0]?.options).toMatchObject({ updatable: true, radius: 0.1, tessellation: 8 });
		expect(createdMeshes[1]?.options).toMatchObject({ updatable: true, instance: tubeMesh });
		expect(tubeMesh.refreshBoundingInfo).toHaveBeenCalledWith(true);
	});
});
