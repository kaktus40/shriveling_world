import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { createCountrySettingsStore, createUpdatableTube, normalizeCountrySettings, rebuildMeshTopology, createCitySettingsStore } from '$lib/application/app';
import { applyUpdatablePositionData } from '../../helpers/persistent-layers';
import { get } from 'svelte/store';

describe('persistent layer primitives', () => {
	it('normalizes country settings within bounded defaults', () => {
		expect(normalizeCountrySettings()).toEqual({
			interiorPointSpacingDegrees: 3,
			contourMaxSegmentDegrees: 5,
		});
		expect(normalizeCountrySettings({ interiorPointSpacingDegrees: 100, contourMaxSegmentDegrees: 0 })).toEqual({
			interiorPointSpacingDegrees: 10,
			contourMaxSegmentDegrees: 1,
		});
	});

	it('clamps updates through the country settings store', () => {
		const store = createCountrySettingsStore({ interiorPointSpacingDegrees: 1, contourMaxSegmentDegrees: 2 });
		store.set({ interiorPointSpacingDegrees: 0.1, contourMaxSegmentDegrees: 30 });
		expect(get(store)).toEqual({
			interiorPointSpacingDegrees: 0.5,
			contourMaxSegmentDegrees: 20,
		});
		store.update((current) => ({
			...current,
			interiorPointSpacingDegrees: 8,
		}));
		expect(get(store).interiorPointSpacingDegrees).toBe(8);
	});

	it('allows city visibility to be toggled in the ui store', () => {
		const store = createCitySettingsStore();
		expect(get(store).visible).toBe(true);
		store.update((current) => ({ ...current, visible: false }));
		expect(get(store).visible).toBe(false);
	});

	it('updates position data in place and refreshes bounds', () => {
		const mesh = {
			updateVerticesData: vi.fn(),
			refreshBoundingInfo: vi.fn(),
		} satisfies Parameters<typeof applyUpdatablePositionData>[0];

		applyUpdatablePositionData(mesh, new Float32Array([1, 2, 3]));

		expect(mesh.updateVerticesData).toHaveBeenCalledWith('position', expect.any(Float32Array), false);
		expect(mesh.refreshBoundingInfo).toHaveBeenCalledWith(true);
	});

	it('rebuilds topology without replacing the mesh object', () => {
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

	it('creates an updatable tube and updates the instance path', () => {
		const createdMeshes: Array<{ name: string; options: Record<string, unknown> }> = [];
		const tubeMesh = { refreshBoundingInfo: vi.fn() } as unknown as Mesh;
		const builder = {
			CreateTube(name: string, options: Record<string, unknown>): Mesh {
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
