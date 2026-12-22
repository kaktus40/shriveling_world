/**
 * @module src/scene/babylon/index
 * Babylon.js scene adapter (`L20-SCENE-ADAPTERS`, `REQ-SYS-003`, `REQ-CORE-001`):
 * consumes published `countries`, `cones`, and `curves` outputs only, converts
 * ECEF `(x, y, z)` to Y-up `(x, z, -y)` at the boundary, and attaches picking metadata.
 * Accepts either a real `@babylonjs/core` `Scene` or a lightweight mock target.
 */

import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
import type { Scene } from "@babylonjs/core/scene.js";
import type { SceneTexturesConfig } from "../../contracts/index.js";
import {
  ecefToSceneCoords,
  type PickingMetadata,
  type PublishedMeshPayload,
  type PublishedScenePayload,
  type SceneAdapter,
  type SceneApplySummary,
} from "../adapter.js";

/** Lightweight mockable Babylon target for unit tests without a GL/WebGPU engine. */
export interface MockBabylonSceneTarget {
  addLightName(name: string): void;
  upsertMesh(
    name: string,
    data: {
      positions: Float32Array;
      indices: Uint32Array;
      uvs?: Float32Array;
      metadata: PickingMetadata;
    },
  ): void;
  removeMesh(name: string): void;
}

const MESH_NAMES = {
  countries: "sw-countries",
  cones: "sw-cones",
  curves: "sw-curves",
} as const;

function isMockTarget(
  target: Scene | MockBabylonSceneTarget,
): target is MockBabylonSceneTarget {
  return typeof (target as MockBabylonSceneTarget).upsertMesh === "function";
}

/**
 * Creates a Babylon.js `SceneAdapter` bound to a Babylon `Scene` (or test target).
 */
export function createBabylonSceneAdapter(
  target: Scene | MockBabylonSceneTarget,
): SceneAdapter {
  const pickingMap = new Map<string, PickingMetadata>();
  const managedMeshes = new Map<string, Mesh>();
  let light: HemisphericLight | null = null;
  let lightsPrepared = false;
  let _sharedTextures: SceneTexturesConfig = {};

  function removeGroup(name: string): void {
    if (isMockTarget(target)) {
      target.removeMesh(name);
    } else {
      const existing = managedMeshes.get(name);
      if (existing) {
        existing.dispose();
        managedMeshes.delete(name);
      }
    }
    pickingMap.delete(name);
  }

  function clearPrimitives(): void {
    for (const name of Array.from(pickingMap.keys())) {
      removeGroup(name);
    }
  }

  function upsertGroup(
    group: "countries" | "cones" | "curves",
    payload: PublishedMeshPayload,
  ): void {
    const name = MESH_NAMES[group];
    removeGroup(name);

    const positions = ecefToSceneCoords(payload.vertices);
    const kind: PickingMetadata["kind"] =
      group === "countries" ? "country" : group === "cones" ? "cone" : "curve";
    const metadata: PickingMetadata = {
      kind,
      resourceGroup: name,
      entityCount: payload.entityCount,
    };

    if (isMockTarget(target)) {
      target.upsertMesh(name, {
        positions,
        indices: payload.indices,
        uvs: payload.uvs,
        metadata,
      });
    } else {
      const mesh = new Mesh(name, target);
      const vertexData = new VertexData();
      vertexData.positions = positions;
      vertexData.indices = payload.indices;
      if (payload.uvs && payload.uvs.length > 0) {
        vertexData.uvs = payload.uvs;
      }
      vertexData.applyToMesh(mesh, true);
      mesh.metadata = metadata;
      managedMeshes.set(name, mesh);
    }

    pickingMap.set(name, metadata);
  }

  return {
    renderer: "babylon",

    resetScene(textures?: SceneTexturesConfig): void {
      clearPrimitives();
      _sharedTextures = textures ?? {};
      if (!lightsPrepared) {
        if (isMockTarget(target)) {
          target.addLightName("sw-hemispheric-light");
        } else {
          light = new HemisphericLight(
            "sw-hemispheric-light",
            new Vector3(0, 1, 0),
            target,
          );
        }
        lightsPrepared = true;
      }
    },

    applyPublishedOutputs(payload: PublishedScenePayload): SceneApplySummary {
      const appliedGroups: ("countries" | "cones" | "curves")[] = [];
      if (payload.countries) {
        upsertGroup("countries", payload.countries);
        appliedGroups.push("countries");
      }
      if (payload.cones) {
        upsertGroup("cones", payload.cones);
        appliedGroups.push("cones");
      }
      if (payload.curves) {
        upsertGroup("curves", payload.curves);
        appliedGroups.push("curves");
      }
      return { renderer: "babylon", appliedGroups };
    },

    getPickingMetadata(meshName: string): PickingMetadata | undefined {
      return pickingMap.get(meshName);
    },

    clearPrimitives,

    dispose(): void {
      clearPrimitives();
      if (light) {
        light.dispose();
        light = null;
      }
      lightsPrepared = false;
    },
  };
}
