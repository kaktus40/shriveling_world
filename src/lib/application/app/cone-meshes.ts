import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Color3 } from '@babylonjs/core/Maths/math.color';

/** One cone ready to be turned into a Babylon mesh. */
export interface ConeMeshDescriptor {
	readonly name: string;
	readonly cityIndex: number;
	readonly azimuthSampleCount: number;
	readonly apex: readonly [number, number, number];
	readonly rimPoints: readonly (readonly [number, number, number])[];
	readonly uvs: Float32Array;
	readonly color: readonly [number, number, number];
	readonly opacity: number;
}

/** Controller that reconciles cone meshes against a list of descriptors. */
export interface ConeMeshController {
	update(cones: readonly ConeMeshDescriptor[]): void;
	dispose(): void;
}

function createConeIndices(azimuthSampleCount: number): Uint32Array {
	const indices = new Uint32Array(azimuthSampleCount * 3);
	for (let i = 0; i < azimuthSampleCount; i++) {
		const offset = i * 3;
		indices[offset] = 0;
		indices[offset + 1] = i + 1;
		indices[offset + 2] = ((i + 1) % azimuthSampleCount) + 1;
	}
	return indices;
}

function applyConeMaterial(material: StandardMaterial, color: readonly [number, number, number], opacity: number): void {
	material.diffuseColor = new Color3(color[0], color[1], color[2]);
	material.alpha = opacity;
}

function buildConePositions(
	azimuthSampleCount: number,
	apex: readonly [number, number, number],
	rimPoints: readonly (readonly [number, number, number])[],
): Float32Array {
	const positions = new Float32Array((azimuthSampleCount + 1) * 3);
	positions[0] = apex[0];
	positions[1] = apex[1];
	positions[2] = apex[2];
	for (let i = 0; i < azimuthSampleCount; i++) {
		const offset = (i + 1) * 3;
		positions[offset] = rimPoints[i][0];
		positions[offset + 1] = rimPoints[i][1];
		positions[offset + 2] = rimPoints[i][2];
	}
	return positions;
}

interface ConeMeshState {
	readonly mesh: Mesh;
	readonly material: StandardMaterial;
	azimuthSampleCount: number;
}

/** Creates and refreshes the Babylon cone meshes from final cone geometry. */
export function createConeMeshController(scene: Scene): ConeMeshController {
	const meshes = new Map<string, ConeMeshState>();

	function disposeAll(): void {
		for (const state of meshes.values()) {
			state.mesh.dispose();
			state.material.dispose();
		}
		meshes.clear();
	}

	function createOrUpdate(descriptor: ConeMeshDescriptor): void {
		const { name, azimuthSampleCount, apex, rimPoints, uvs, color, opacity } = descriptor;
		if (azimuthSampleCount < 3 || rimPoints.length < 3 || uvs.length !== (azimuthSampleCount + 1) * 2) return;

		const existing = meshes.get(name);
		const indices = createConeIndices(azimuthSampleCount);

		if (existing && existing.azimuthSampleCount === azimuthSampleCount) {
			applyConeMaterial(existing.material, color, opacity);
			const vertexData = new VertexData();
			vertexData.positions = Array.from(buildConePositions(azimuthSampleCount, apex, rimPoints));
			vertexData.indices = Array.from(indices);
			vertexData.uvs = Array.from(uvs);
			vertexData.applyToMesh(existing.mesh, true);
			existing.mesh.visibility = opacity;
			existing.mesh.refreshBoundingInfo();
			return;
		}

		if (existing) {
			existing.mesh.dispose();
			existing.material.dispose();
			meshes.delete(name);
		}

		const mesh = new Mesh(name, scene);
		mesh.isPickable = true;
		mesh.metadata = { coneCityIndex: descriptor.cityIndex };
		mesh.setIndices(indices);

		const positions = buildConePositions(azimuthSampleCount, apex, rimPoints);

		const vertexData = new VertexData();
		vertexData.positions = Array.from(positions);
		vertexData.indices = Array.from(indices);
		vertexData.uvs = Array.from(uvs);
		vertexData.applyToMesh(mesh, false);

		const material = new StandardMaterial(`ConeMaterial-${name}`, scene);
		applyConeMaterial(material, color, opacity);
		mesh.material = material;
		mesh.visibility = opacity;

		meshes.set(name, { mesh, material, azimuthSampleCount });
	}

	return {
		update(cones: readonly ConeMeshDescriptor[]): void {
			const nextNames = new Set(cones.map((c) => c.name));
			for (const [name, state] of meshes.entries()) {
				if (!nextNames.has(name)) {
					state.mesh.dispose();
					state.material.dispose();
					meshes.delete(name);
				}
			}
			for (const cone of cones) {
				createOrUpdate(cone);
			}
		},
		dispose(): void {
			disposeAll();
		},
	};
}
