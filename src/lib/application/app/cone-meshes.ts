import {
        Mesh,
        Scene,
        StandardMaterial,
        VertexData,
} from '@babylonjs/core';
import { applyAppStandardMaterial, getAppEarthTexture } from './materials';
import type { AppColor3, AppConeMeshDescriptor } from './render';

/** Babylon adapter responsible for the cone meshes used by the operational app. */
export interface AppConeMeshController {
        update(cones: readonly AppConeMeshDescriptor[], globalBuffer?: GPUBuffer | WebGLBuffer): void;
        dispose(): void;
}

interface ConeMeshState {
        readonly mesh: Mesh;
        readonly material: StandardMaterial;
        sampleCount: number;
}

const coneIndicesCache = new Map<number, Uint32Array>();

/** Creates and refreshes the Babylon cone meshes from final cone geometry. */
export function createAppConeMeshController(scene: Scene): AppConeMeshController {
        const meshes = new Map<string, ConeMeshState>();

        function disposeMeshes(): void {
                for (const state of meshes.values()) {
                        state.mesh.dispose();
                        state.material.dispose();
                }
                meshes.clear();
        }

        function createIndexBuffer(sampleCount: number): Uint32Array {
                const cached = coneIndicesCache.get(sampleCount);
                if (cached) {
                        return cached;
                }
                const indices = new Uint32Array(sampleCount * 3);
                for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
                        const offset = sampleIndex * 3;
                        indices[offset] = 0;
                        indices[offset + 1] = sampleIndex + 1;
                        indices[offset + 2] = ((sampleIndex + 1) % sampleCount) + 1;
                }
                coneIndicesCache.set(sampleCount, indices);
                return indices;
        }

        function createOrUpdateMesh(descriptor: AppConeMeshDescriptor, globalBuffer?: GPUBuffer | WebGLBuffer): void {
                const sampleCount = descriptor.sampleCount;
                if (sampleCount < 3 || descriptor.rimPoints.length < 3 || descriptor.uvs.length !== (sampleCount + 1) * 2) {
                        return;
                }
                if (typeof (scene as unknown as { getEngine?: () => unknown }).getEngine !== 'function') {
                        return;
                }

                const existing = meshes.get(descriptor.name);
                const indices = createIndexBuffer(sampleCount);

                if (existing && existing.sampleCount === sampleCount) {
                        applyMaterial(existing.material, descriptor.color, descriptor.opacity ?? 1);
                        existing.mesh.visibility = descriptor.opacity ?? 1;
                        existing.mesh.refreshBoundingInfo();
                        return;
                }

                if (existing) {
                        existing.mesh.dispose();
                        existing.material.dispose();
                        meshes.delete(descriptor.name);
                }

                const mesh = new Mesh(descriptor.name, scene);
                mesh.isPickable = false;
                mesh.setIndices(indices);

                const positions = new Float32Array((sampleCount + 1) * 3);
                positions[0] = descriptor.apex[0];
                positions[1] = descriptor.apex[1];
                positions[2] = descriptor.apex[2];
                for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
                        const rimPoint = descriptor.rimPoints[sampleIndex];
                        const vertexOffset = (sampleIndex + 1) * 3;
                        positions[vertexOffset] = rimPoint[0];
                        positions[vertexOffset + 1] = rimPoint[1];
                        positions[vertexOffset + 2] = rimPoint[2];
                }
                const vertexData = new VertexData();
                vertexData.positions = Array.from(positions);
                vertexData.indices = Array.from(indices);
                vertexData.uvs = Array.from(descriptor.uvs);
                vertexData.applyToMesh(mesh, false);

                const material = new StandardMaterial(`ConeMaterial-${descriptor.name}`, scene);
                applyMaterial(material, descriptor.color, descriptor.opacity ?? 1);
                mesh.material = material;

                mesh.visibility = descriptor.opacity ?? 1;
                meshes.set(descriptor.name, { mesh, material, sampleCount });
        }

        return {
                update(cones: readonly AppConeMeshDescriptor[], globalBuffer?: GPUBuffer | WebGLBuffer): void {
                        const nextNames = new Set(cones.map((cone) => cone.name));
                        for (const [name, state] of meshes.entries()) {
                                if (!nextNames.has(name)) {
                                        state.mesh.dispose();
                                        state.material.dispose();
                                        meshes.delete(name);
                                }
                        }
                        for (const cone of cones) {
                                createOrUpdateMesh(cone, globalBuffer);
                        }
                },
                dispose(): void {
                        disposeMeshes();
                },
        };
}

function applyMaterial(material: StandardMaterial, color: AppColor3, opacity: number): void {
        applyAppStandardMaterial(material, {
                diffuseColor: color,
                emissiveScale: 0.35,
                alpha: opacity,
                texture: getAppEarthTexture(material.getScene()),
        });
}
