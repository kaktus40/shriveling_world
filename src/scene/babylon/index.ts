/**
 * @module src/scene/babylon/index
 * Babylon.js scene adapter (`L20-SCENE-ADAPTERS`, `REQ-SYS-003`, `REQ-CORE-001`):
 * consumes published `countries`, `cones`, and `curves` outputs only, converts
 * ECEF `(x, y, z)` to Y-up `(x, z, -y)` at the boundary, and attaches picking metadata.
 * Accepts either a real `@babylonjs/core` `Scene` or a lightweight mock target.
 */

import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight.js";
import type { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { Texture } from "@babylonjs/core/Materials/Textures/texture.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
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
  setBabylonProjectionShaderLighting,
  setBabylonProjectionShaderTexture,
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
  corridors: "sw-corridors",
  curves: "sw-curves",
  cities: "sw-cities",
} as const;

const GROUP_COLORS: Record<
  "countries" | "cones" | "corridors" | "curves" | "cities",
  string
> = {
  countries: "#ebdede",
  cones: "#ebdede",
  corridors: "#16a34a",
  curves: "#1000ff",
  cities: "#ef4444",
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
  let earthTexture: Texture | null = null;
  let coneTexture: Texture | null = null;
  let useConeTexture = true;
  let coneColorHex = "#ebdede";
  let useSaddleTexture = true;
  let saddleColorHex = "#16a34a";
  let curveColorHex = "#1000ff";
  let lightAmbient = 0.45;
  let lightIntensity = 0.75;
  let lightAzimuthDeg = 35;
  let currentProjection: ProjectionConfig = {
    start: "globe",
    end: "globe",
    percent: 0,
  };
  let currentZCoeff = 1;
  let _sharedTextures: SceneTexturesConfig = {};

  function getGroupTexture(
    group: "countries" | "cones" | "corridors" | "curves" | "cities",
  ): Texture | null {
    if (group === "countries") return earthTexture;
    if (group === "cones") return useConeTexture ? coneTexture : null;
    if (group === "corridors") return useSaddleTexture ? coneTexture : null;
    return null;
  }

  function loadSceneTextures(textures: SceneTexturesConfig): void {
    if (isMockTarget(target) || typeof document === "undefined") return;
    if (textures.worldMapUrl) {
      earthTexture?.dispose();
      earthTexture = new Texture(textures.worldMapUrl, target);
      const mat = managedMaterials.get(MESH_NAMES.countries);
      if (mat) setBabylonProjectionShaderTexture(mat, earthTexture);
    }
    if (textures.coneTextureUrl) {
      coneTexture?.dispose();
      coneTexture = new Texture(textures.coneTextureUrl, target);
      const mat = managedMaterials.get(MESH_NAMES.cones);
      if (mat) {
        setBabylonProjectionShaderTexture(
          mat,
          useConeTexture ? coneTexture : null,
        );
      }
    }
  }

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
    group: "countries" | "cones" | "corridors" | "curves" | "cities",
    payload: PublishedMeshPayload,
  ): void {
    const name = MESH_NAMES[group];
    const kind: PickingMetadata["kind"] =
      group === "countries"
        ? "country"
        : group === "cones"
          ? "cone"
          : group === "cities"
            ? "city"
            : "curve";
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
        if (payload.colors && payload.colors.length > 0) {
          if (existing.isVerticesDataPresent("a_color")) {
            existing.updateVerticesData("a_color", payload.colors, false);
          } else {
            existing.setVerticesData("a_color", payload.colors, false, 3);
          }
          existingMat?.setInt("u_useVertexColor", 1);
        }
        if (payload.saddleMask && payload.saddleMask.length > 0) {
          if (existing.isVerticesDataPresent("a_saddleMask")) {
            existing.updateVerticesData(
              "a_saddleMask",
              payload.saddleMask,
              false,
            );
          } else {
            existing.setVerticesData(
              "a_saddleMask",
              payload.saddleMask,
              false,
              1,
            );
          }
        }
        if (existing.subMeshes.length > 0) {
          existing.subMeshes[0].indexCount = drawCount;
        }
        existing.isVisible = true;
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
        if (payload.colors && payload.colors.length > 0) {
          mesh.setVerticesData("a_color", payload.colors, false, 3);
        }
        if (payload.saddleMask && payload.saddleMask.length > 0) {
          mesh.setVerticesData("a_saddleMask", payload.saddleMask, false, 1);
        }
        if (mesh.subMeshes.length > 0) {
          mesh.subMeshes[0].indexCount = drawCount;
        }
        if (payload.gpuProjected) {
          const mat = createBabylonProjectionShaderMaterial(
            `${name}-shader`,
            target,
            {
              colorHex:
                group === "cones"
                  ? coneColorHex
                  : group === "curves"
                    ? curveColorHex
                    : GROUP_COLORS[group],
              isLonLat: Boolean(payload.isLonLat),
              doubleSide: group === "countries" || group === "cones",
              enableLighting: group === "countries" || group === "cones",
              useVertexColor: Boolean(
                payload.colors && payload.colors.length > 0,
              ),
              lineList: isLineList,
              pointSize: group === "cities" ? 7 : 0,
              texture: getGroupTexture(group),
            },
          );
          updateBabylonProjectionShaderUniforms(
            mat,
            currentProjection,
            currentZCoeff,
          );
          setBabylonProjectionShaderLighting(
            mat,
            lightAmbient,
            lightIntensity,
            lightAzimuthDeg,
          );
          mesh.material = mat;
          mesh.alwaysSelectAsActiveMesh = true;
          managedMaterials.set(name, mat);
        }
        if (group === "corridors") {
          mesh.renderingGroupId = 1;
          const eng = target.getEngine?.();
          if (eng) {
            mesh.onBeforeRenderObservable.add(() => {
              eng.setStencilBuffer(true);
              eng.setStencilFunction(0x0207); // GL_ALWAYS
              eng.setStencilFunctionReference(1);
              eng.setStencilOperationPass(0x1e01); // GL_REPLACE
            });
          }
        } else if (group === "cones") {
          mesh.renderingGroupId = 2;
          const eng = target.getEngine?.();
          if (eng) {
            mesh.onBeforeRenderObservable.add(() => {
              eng.setStencilBuffer(true);
              eng.setStencilFunction(0x0205); // GL_NOTEQUAL
              eng.setStencilFunctionReference(1);
              eng.setStencilOperationPass(0x1e00); // GL_KEEP
            });
            mesh.onAfterRenderObservable.add(() => {
              eng.setStencilBuffer(false);
            });
          }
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
      loadSceneTextures(_sharedTextures);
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
      const appliedGroups: (
        | "countries"
        | "cones"
        | "corridors"
        | "curves"
        | "cities"
      )[] = [];
      for (const group of [
        "countries",
        "cones",
        "corridors",
        "curves",
        "cities",
      ] as const) {
        const item = payload[group];
        if (item) {
          upsertGroup(group, item);
          appliedGroups.push(group);
        } else if (!isMockTarget(target)) {
          const existing = managedMeshes.get(MESH_NAMES[group]);
          if (existing) existing.isVisible = false;
        }
      }
      return { renderer: "babylon", appliedGroups };
    },

    setProjection(projection: ProjectionConfig, zCoeff = currentZCoeff): void {
      currentProjection = projection;
      currentZCoeff = zCoeff;
      for (const mat of managedMaterials.values()) {
        updateBabylonProjectionShaderUniforms(mat, projection, zCoeff);
      }
    },

    setConeAppearance(options: {
      useTexture: boolean;
      colorHex: string;
      opacity?: number;
      maskUnderSaddle?: boolean;
    }): void {
      useConeTexture = options.useTexture;
      coneColorHex = options.colorHex;
      const opacity = options.opacity ?? 1;
      const maskUnderSaddle = options.maskUnderSaddle ? 1 : 0;
      const mat = managedMaterials.get(MESH_NAMES.cones);
      if (mat) {
        setBabylonProjectionShaderTexture(
          mat,
          useConeTexture ? coneTexture : null,
        );
        mat.setColor3("u_color", Color3.FromHexString(coneColorHex));
        mat.setFloat("u_opacity", opacity);
        mat.setInt("u_maskUnderSaddle", maskUnderSaddle);
        mat.alpha = opacity;
      }
      const mesh = managedMeshes.get(MESH_NAMES.cones);
      if (mesh) {
        mesh.renderingGroupId = opacity < 0.999 ? 1 : 0;
      }
    },

    setSaddleAppearance(options: {
      useTexture: boolean;
      colorHex: string;
    }): void {
      useSaddleTexture = options.useTexture;
      saddleColorHex = options.colorHex;
      const mat = managedMaterials.get(MESH_NAMES.corridors);
      if (mat) {
        setBabylonProjectionShaderTexture(
          mat,
          useSaddleTexture ? coneTexture : null,
        );
        mat.setColor3("u_color", Color3.FromHexString(saddleColorHex));
      }
    },

    setCurveAppearance(options: { colorHex: string }): void {
      curveColorHex = options.colorHex;
      const mat = managedMaterials.get(MESH_NAMES.curves);
      if (mat) {
        mat.setColor3("u_color", Color3.FromHexString(curveColorHex));
      }
    },

    setLighting(options: {
      ambient: number;
      intensity: number;
      azimuthDeg: number;
    }): void {
      lightAmbient = options.ambient;
      lightIntensity = options.intensity;
      lightAzimuthDeg = options.azimuthDeg;
      for (const mat of managedMaterials.values()) {
        setBabylonProjectionShaderLighting(
          mat,
          lightAmbient,
          lightIntensity,
          lightAzimuthDeg,
        );
      }
    },

    getPickingMetadata(meshName: string): PickingMetadata | undefined {
      return pickingMap.get(meshName);
    },

    clearPrimitives,

    dispose(): void {
      clearPrimitives();
      earthTexture?.dispose();
      earthTexture = null;
      coneTexture?.dispose();
      coneTexture = null;
      if (light) {
        light.dispose();
        light = null;
      }
      lightsPrepared = false;
    },
  };
}
