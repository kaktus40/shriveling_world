/**
 * @module src/scene/three/index
 * Three.js scene adapter (`L20-SCENE-ADAPTERS`, `REQ-SYS-003`, `REQ-CORE-001`):
 * consumes published `countries`, `cones`, and `curves` outputs only, converts
 * ECEF `(x, y, z)` to Y-up `(x, z, -y)` at the boundary, and attaches picking metadata.
 */

import * as THREE from "three";
import type { SceneTexturesConfig } from "../../contracts/index.js";
import {
  ecefToSceneCoords,
  type PickingMetadata,
  type PublishedMeshPayload,
  type PublishedScenePayload,
  type SceneAdapter,
  type SceneApplySummary,
} from "../adapter.js";

const MESH_NAMES = {
  countries: "sw-countries",
  cones: "sw-cones",
  curves: "sw-curves",
} as const;

/**
 * Creates a Three.js `SceneAdapter` bound to a `THREE.Scene`.
 */
export function createThreeSceneAdapter(scene: THREE.Scene): SceneAdapter {
  const pickingMap = new Map<string, PickingMetadata>();
  const managedObjects = new Map<string, THREE.Object3D>();
  let lightsPrepared = false;
  let sharedTextures: SceneTexturesConfig = {};

  function removeManagedObject(name: string): void {
    const obj = managedObjects.get(name);
    if (!obj) return;
    scene.remove(obj);
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose();
      const mat = obj.material;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else {
        mat.dispose();
      }
    }
    managedObjects.delete(name);
    pickingMap.delete(name);
  }

  function clearPrimitives(): void {
    for (const name of Array.from(managedObjects.keys())) {
      removeManagedObject(name);
    }
  }

  function upsertMeshGroup(
    group: "countries" | "cones" | "curves",
    payload: PublishedMeshPayload,
  ): void {
    const name = MESH_NAMES[group];
    removeManagedObject(name);

    const geometry = new THREE.BufferGeometry();
    const positions = ecefToSceneCoords(payload.vertices);
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    if (payload.uvs && payload.uvs.length > 0) {
      geometry.setAttribute("uv", new THREE.BufferAttribute(payload.uvs, 2));
    }
    geometry.setIndex(new THREE.BufferAttribute(payload.indices, 1));

    const kind: PickingMetadata["kind"] =
      group === "countries" ? "country" : group === "cones" ? "cone" : "curve";
    const metadata: PickingMetadata = {
      kind,
      resourceGroup: name,
      entityCount: payload.entityCount,
    };

    let obj: THREE.Object3D;
    if (group === "curves" && !payload.uvs) {
      const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
      obj = new THREE.LineSegments(geometry, mat);
    } else {
      geometry.computeVertexNormals();
      const color = group === "countries" ? 0x64748b : 0xf59e0b;
      const mat = new THREE.MeshStandardMaterial({
        color,
        side: THREE.DoubleSide,
      });
      obj = new THREE.Mesh(geometry, mat);
    }

    obj.name = name;
    obj.userData = { ...metadata, textures: sharedTextures };
    scene.add(obj);
    managedObjects.set(name, obj);
    pickingMap.set(name, metadata);
  }

  return {
    renderer: "three",

    resetScene(textures?: SceneTexturesConfig): void {
      clearPrimitives();
      sharedTextures = textures ?? {};
      if (!lightsPrepared) {
        const ambient = new THREE.AmbientLight(0xffffff, 0.65);
        ambient.name = "sw-ambient-light";
        const dir = new THREE.DirectionalLight(0xffffff, 0.85);
        dir.name = "sw-directional-light";
        dir.position.set(1, 2, 1);
        scene.add(ambient);
        scene.add(dir);
        lightsPrepared = true;
      }
    },

    applyPublishedOutputs(payload: PublishedScenePayload): SceneApplySummary {
      const appliedGroups: ("countries" | "cones" | "curves")[] = [];
      if (payload.countries) {
        upsertMeshGroup("countries", payload.countries);
        appliedGroups.push("countries");
      }
      if (payload.cones) {
        upsertMeshGroup("cones", payload.cones);
        appliedGroups.push("cones");
      }
      if (payload.curves) {
        upsertMeshGroup("curves", payload.curves);
        appliedGroups.push("curves");
      }
      return { renderer: "three", appliedGroups };
    },

    getPickingMetadata(meshName: string): PickingMetadata | undefined {
      return pickingMap.get(meshName);
    },

    clearPrimitives,

    dispose(): void {
      clearPrimitives();
      const ambient = scene.getObjectByName("sw-ambient-light");
      if (ambient) scene.remove(ambient);
      const dir = scene.getObjectByName("sw-directional-light");
      if (dir) scene.remove(dir);
      lightsPrepared = false;
    },
  };
}
