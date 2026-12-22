/**
 * @module src/scene/babylon/index
 * Babylon.js scene adapter (`L20-SCENE-ADAPTERS`, `REQ-SYS-003`, `REQ-CORE-001`):
 * consumes published `countries`, `cones`, and `curves` outputs only, converts
 * ECEF `(x, y, z)` to Y-up `(x, z, -y)` at the boundary, and attaches picking metadata.
 * Accepts either a real `@babylonjs/core` `Scene` or a lightweight mock target.
 */

import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight.js";
import type { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { VertexBuffer } from "@babylonjs/core/Meshes/buffer.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";
import type { Scene } from "@babylonjs/core/scene.js";
import type {
  ProjectionConfig,
  SceneTexturesConfig,
} from "../../contracts/index.js";
import {
  ecefToSceneCoords,
  type PickingMetadata,
  type PublishedMeshPayload,
  type PublishedScenePayload,
  type SceneAdapter,
  type SceneApplySummary,
} from "../adapter.js";
import {
  createBabylonProjectionShaderMaterial,
  updateBabylonProjectionShaderUniforms,
} from "./projection-shader.js";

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

const GROUP_COLORS: Record<"countries" | "cones" | "curves", string> = {
  countries: "#3b82f6",
  cones: "#f59e0b",
  curves: "#22d3ee",
};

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
  const managedMaterials = new Map<string, ShaderMaterial>();
  let light: HemisphericLight | null = null;
  let lightsPrepared = false;
  let currentProjection: ProjectionConfig = {
    start: "globe",
    end: "globe",
    percent: 0,
  };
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
      const existingMat = managedMaterials.get(name);
      if (existingMat) {
        existingMat.dispose();
        managedMaterials.delete(name);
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
    const kind: PickingMetadata["kind"] =
      group === "countries" ? "country" : group === "cones" ? "cone" : "curve";
    const metadata: PickingMetadata = {
      kind,
      resourceGroup: name,
      entityCount: payload.entityCount,
    };

    if (isMockTarget(target)) {
      removeGroup(name);
      const positions = payload.gpuProjected
        ? payload.vertices
        : ecefToSceneCoords(payload.vertices);
      target.upsertMesh(name, {
        positions,
        indices: payload.indices,
        uvs: payload.uvs,
        metadata,
      });
    } else {
      const positions = payload.gpuProjected
        ? payload.vertices
        : ecefToSceneCoords(payload.vertices);
      const drawCount = payload.drawIndexCount ?? payload.indices.length;
      const existing = managedMeshes.get(name);
      const existingMat = managedMaterials.get(name);
      const isLineList = Boolean(payload.isLineList);

      if (
        existing &&
        existing.getTotalVertices() === positions.length / 3 &&
        existing.getTotalIndices() === payload.indices.length &&
        Boolean(existingMat) === Boolean(payload.gpuProjected) &&
        (!existingMat || (existingMat.fillMode === 5) === isLineList)
      ) {
        existing.updateVerticesData(
          VertexBuffer.PositionKind,
          positions,
          false,
        );
        if (existing.subMeshes.length > 0) {
          existing.subMeshes[0].indexCount = drawCount;
        }
        existing.metadata = metadata;
      } else {
        removeGroup(name);
        const mesh = new Mesh(name, target);
        const vertexData = new VertexData();
        vertexData.positions = positions;
        vertexData.indices = payload.indices;
        if (payload.uvs && payload.uvs.length > 0) {
          vertexData.uvs = payload.uvs;
        }
        vertexData.applyToMesh(mesh, true);
        if (mesh.subMeshes.length > 0) {
          mesh.subMeshes[0].indexCount = drawCount;
        }
        if (payload.gpuProjected) {
          const mat = createBabylonProjectionShaderMaterial(
            `${name}-shader`,
            target,
            {
              colorHex: GROUP_COLORS[group],
              isLonLat: Boolean(payload.isLonLat),
              doubleSide: group === "countries" || group === "cones",
              lineList: isLineList,
            },
          );
          updateBabylonProjectionShaderUniforms(mat, currentProjection);
          mesh.material = mat;
          managedMaterials.set(name, mat);
        }
        mesh.metadata = metadata;
        managedMeshes.set(name, mesh);
      }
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

    setProjection(projection: ProjectionConfig): void {
      currentProjection = projection;
      for (const mat of managedMaterials.values()) {
        updateBabylonProjectionShaderUniforms(mat, projection);
      }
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
