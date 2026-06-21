import { Color3, Mesh, Scene, StandardMaterial } from '@babylonjs/core';
import type { AppBusinessLayerDescriptor } from './render';

/** Babylon adapter responsible for rendering the operational business layers (Curves and Country borders). */
export interface AppBusinessLayerController {
        update(layers: readonly AppBusinessLayerDescriptor[], globalBuffer?: GPUBuffer | WebGLBuffer): void;
        dispose(): void;
}

interface LayerMeshGroup {
        readonly meshes: Mesh[];
}

/**
 * Creates and refreshes the meshes used to display computed business layers directly from GPU buffers.
 */
export function createAppBusinessLayerController(scene: Scene): AppBusinessLayerController {
        const engine = scene.getEngine();
        let groups: LayerMeshGroup[] = [];

        function disposeGroups(): void {
                for (const group of groups) {
                        for (const mesh of group.meshes) {
                                mesh.dispose();
                        }
                }
                groups = [];
        }

        function applyMaterial(mesh: Mesh, color: readonly [number, number, number], opacity: number): void {
                const material = new StandardMaterial(`${mesh.name}-material`, scene);
                material.diffuseColor.copyFromFloats(color[0], color[1], color[2]);
                material.emissiveColor.copyFromFloats(color[0] * 0.35, color[1] * 0.35, color[2] * 0.35);
                material.specularColor = Color3.Black();
                material.alpha = opacity;
                material.disableLighting = true;
                mesh.material = material;
        }

        return {
                update(layers: readonly AppBusinessLayerDescriptor[], globalBuffer?: GPUBuffer | WebGLBuffer): void {
                        disposeGroups();
                        if (!globalBuffer) {
                                return;
                        }
                        groups = layers
                                .map((layer) => ({
                                        meshes: layer.polylines
                                                .filter((polyline) => polyline.pointCount > 1)
                                                .map((polyline, polylineIndex) => {
                                                        const mesh = new Mesh(`${layer.name}-${polylineIndex}`, scene);
                                                        applyMaterial(mesh, layer.color, layer.opacity ?? 1);
                                                        mesh.visibility = layer.opacity ?? 1;
                                                        mesh.isPickable = false;
                                                        mesh.metadata = { layerName: layer.name, polylineIndex };
                                                        return mesh;
                                                }),
                                }))
                                .filter((group) => group.meshes.length > 0);
                },
                dispose(): void {
                        disposeGroups();
                },
        };
}
