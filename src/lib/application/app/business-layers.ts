import { Mesh, Scene, StandardMaterial } from '@babylonjs/core';
import { applyAppStandardMaterial } from './materials';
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
                applyAppStandardMaterial(material, {
                        diffuseColor: color,
                        emissiveScale: 0.35,
                        alpha: opacity,
                });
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
