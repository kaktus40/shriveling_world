import { Color3, Mesh, Scene, StandardMaterial, VertexData } from '@babylonjs/core';
import type { AppColor3, AppCountryMeshDescriptor } from './render';

/** Babylon adapter responsible for the filled country meshes used by the operational app. */
export interface AppCountryMeshController {
	update(countries: readonly AppCountryMeshDescriptor[]): void;
	dispose(): void;
}

interface CountryMeshState {
	readonly mesh: Mesh;
	readonly material: StandardMaterial;
}

/** Creates and refreshes the Babylon country meshes from the final country geometry. */
export function createAppCountryMeshController(scene: Scene): AppCountryMeshController {
	const meshes = new Map<string, CountryMeshState>();

	function disposeMeshes(): void {
		for (const state of meshes.values()) {
			state.mesh.dispose();
			state.material.dispose();
		}
		meshes.clear();
	}

	function applyMaterial(material: StandardMaterial, color: AppColor3, opacity: number): void {
		material.diffuseColor.copyFromFloats(color[0], color[1], color[2]);
		material.emissiveColor.copyFromFloats(color[0] * 0.22, color[1] * 0.22, color[2] * 0.22);
		material.specularColor = Color3.Black();
		material.alpha = opacity;
		material.backFaceCulling = false;
		material.disableLighting = true;
	}

	function createOrUpdateMesh(descriptor: AppCountryMeshDescriptor): void {
		const existing = meshes.get(descriptor.name);
		if (existing) {
			existing.mesh.dispose();
			existing.material.dispose();
			meshes.delete(descriptor.name);
		}

		if (descriptor.positions.length < 9 || descriptor.indices.length < 3) {
			return;
		}

		const mesh = new Mesh(descriptor.name, scene);
		mesh.isPickable = false;
		mesh.renderingGroupId = 0;

		const vertexData = new VertexData();
		vertexData.positions = Array.from(descriptor.positions);
		vertexData.indices = Array.from(descriptor.indices);
		vertexData.uvs = Array.from(descriptor.uvs);
		vertexData.applyToMesh(mesh, false);

		const material = new StandardMaterial(`CountryMaterial-${descriptor.name}`, scene);
		applyMaterial(material, descriptor.color, descriptor.opacity ?? 0.22);
		mesh.material = material;

		meshes.set(descriptor.name, { mesh, material });
	}

	return {
		update(countries: readonly AppCountryMeshDescriptor[]): void {
			const nextNames = new Set(countries.map((country) => country.name));
			for (const [name, state] of meshes.entries()) {
				if (!nextNames.has(name)) {
					state.mesh.dispose();
					state.material.dispose();
					meshes.delete(name);
				}
			}
			for (const country of countries) {
				createOrUpdateMesh(country);
			}
		},
		dispose(): void {
			disposeMeshes();
		},
	};
}
