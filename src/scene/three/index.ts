/**
 * @module src/scene/three/index
 * Three.js scene adapter (`L20-SCENE-ADAPTERS`, `REQ-SYS-003`, `REQ-CORE-001`):
 * consumes published `countries`, `cones`, and `curves` outputs only, converts
 * ECEF `(x, y, z)` to Y-up `(x, z, -y)` at the boundary, and attaches picking metadata.
 */

import * as THREE from "three";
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
  createProjectionShaderMaterial,
  setProjectionShaderLighting,
  setProjectionShaderTexture,
  updateProjectionShaderUniforms,
} from "./projection-shader.js";

const MESH_NAMES = {
  countries: "sw-countries",
  cones: "sw-cones",
  corridors: "sw-corridors",
  curves: "sw-curves",
  cities: "sw-cities",
} as const;

/**
 * Creates a Three.js `SceneAdapter` bound to a `THREE.Scene`.
 */
export function createThreeSceneAdapter(scene: THREE.Scene): SceneAdapter {
  const pickingMap = new Map<string, PickingMetadata>();
  const managedObjects = new Map<string, THREE.Object3D>();
  let lightsPrepared = false;
  let sharedTextures: SceneTexturesConfig = {};
  let earthTexture: THREE.Texture | null = null;
  let coneTexture: THREE.Texture | null = null;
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

  function getGroupTexture(
    group: "countries" | "cones" | "corridors" | "curves" | "cities",
  ): THREE.Texture | null {
    if (group === "countries") return earthTexture;
    if (group === "cones") return useConeTexture ? coneTexture : null;
    if (group === "corridors") return useSaddleTexture ? coneTexture : null;
    return null;
  }

  function loadSceneTextures(textures: SceneTexturesConfig): void {
    if (typeof document === "undefined") return;
    const loader = new THREE.TextureLoader();
    if (textures.worldMapUrl) {
      loader.load(
        textures.worldMapUrl,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          earthTexture?.dispose();
          earthTexture = tex;
          const obj = managedObjects.get(MESH_NAMES.countries);
          if (
            obj instanceof THREE.Mesh &&
            obj.material instanceof THREE.ShaderMaterial
          ) {
            setProjectionShaderTexture(obj.material, tex);
          }
        },
        undefined,
        () => {},
      );
    }
    if (textures.coneTextureUrl) {
      loader.load(
        textures.coneTextureUrl,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          coneTexture?.dispose();
          coneTexture = tex;
          const obj = managedObjects.get(MESH_NAMES.cones);
          if (
            obj instanceof THREE.Mesh &&
            obj.material instanceof THREE.ShaderMaterial
          ) {
            setProjectionShaderTexture(
              obj.material,
              useConeTexture ? tex : null,
            );
          }
        },
        undefined,
        () => {},
      );
    }
  }

  function removeManagedObject(name: string): void {
    const obj = managedObjects.get(name);
    if (!obj) return;
    scene.remove(obj);
    if (
      obj instanceof THREE.Mesh ||
      obj instanceof THREE.LineSegments ||
      obj instanceof THREE.Points
    ) {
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
    group: "countries" | "cones" | "corridors" | "curves" | "cities",
    payload: PublishedMeshPayload,
  ): void {
    const name = MESH_NAMES[group];
    const isLine = group === "curves" && (payload.isLineList ?? !payload.uvs);
    const isPoints = group === "cities";
    const existing = managedObjects.get(name);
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

    if (
      existing &&
      ((isPoints && existing instanceof THREE.Points) ||
        (isLine && existing instanceof THREE.LineSegments) ||
        (!isLine && !isPoints && existing instanceof THREE.Mesh))
    ) {
      const posAttr = existing.geometry.getAttribute("position");
      const idxAttr = existing.geometry.getIndex();
      if (
        posAttr instanceof THREE.BufferAttribute &&
        posAttr.array.length === payload.vertices.length &&
        (isPoints ||
          (idxAttr && idxAttr.array.length === payload.indices.length))
      ) {
        if (payload.gpuProjected) {
          (posAttr.array as Float32Array).set(payload.vertices);
        } else {
          ecefToSceneCoords(payload.vertices, posAttr.array as Float32Array);
        }
        posAttr.needsUpdate = true;
        if (payload.colors && payload.colors.length > 0) {
          const colAttr = existing.geometry.getAttribute("a_color");
          if (
            colAttr instanceof THREE.BufferAttribute &&
            colAttr.array.length === payload.colors.length
          ) {
            (colAttr.array as Float32Array).set(payload.colors);
            colAttr.needsUpdate = true;
          } else {
            existing.geometry.setAttribute(
              "a_color",
              new THREE.BufferAttribute(new Float32Array(payload.colors), 3),
            );
          }
          if (existing.material instanceof THREE.ShaderMaterial) {
            existing.material.uniforms.u_useVertexColor.value = 1;
          }
        }
        if (payload.saddleMask && payload.saddleMask.length > 0) {
          const maskAttr = existing.geometry.getAttribute("a_saddleMask");
          if (
            maskAttr instanceof THREE.BufferAttribute &&
            maskAttr.array.length === payload.saddleMask.length
          ) {
            (maskAttr.array as Float32Array).set(payload.saddleMask);
            maskAttr.needsUpdate = true;
          } else {
            existing.geometry.setAttribute(
              "a_saddleMask",
              new THREE.BufferAttribute(
                new Float32Array(payload.saddleMask),
                1,
              ),
            );
          }
        }
        if (!isPoints) {
          existing.geometry.setDrawRange(
            0,
            payload.drawIndexCount ?? payload.indices.length,
          );
        }
        existing.visible = true;
        existing.userData = { ...metadata, textures: sharedTextures };
        pickingMap.set(name, metadata);
        return;
      }
    }

    removeManagedObject(name);

    const geometry = new THREE.BufferGeometry();
    const positions = payload.gpuProjected
      ? new Float32Array(payload.vertices)
      : ecefToSceneCoords(payload.vertices);
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    if (payload.uvs && payload.uvs.length > 0) {
      geometry.setAttribute("uv", new THREE.BufferAttribute(payload.uvs, 2));
    }
    if (payload.colors && payload.colors.length > 0) {
      geometry.setAttribute(
        "a_color",
        new THREE.BufferAttribute(new Float32Array(payload.colors), 3),
      );
    }
    if (payload.saddleMask && payload.saddleMask.length > 0) {
      geometry.setAttribute(
        "a_saddleMask",
        new THREE.BufferAttribute(new Float32Array(payload.saddleMask), 1),
      );
    }
    geometry.setIndex(new THREE.BufferAttribute(payload.indices, 1));
    geometry.setDrawRange(0, payload.drawIndexCount ?? payload.indices.length);

    let obj: THREE.Object3D;
    const color =
      group === "countries"
        ? 0xebdede
        : group === "cones"
          ? new THREE.Color(coneColorHex).getHex()
          : group === "cities"
            ? 0xef4444
            : new THREE.Color(curveColorHex).getHex();
    if (isPoints) {
      const mat = payload.gpuProjected
        ? createProjectionShaderMaterial({
            color,
            isLonLat: Boolean(payload.isLonLat),
            pointSize: 7,
          })
        : new THREE.PointsMaterial({ color, size: 7, sizeAttenuation: false });
      if (mat instanceof THREE.ShaderMaterial) {
        updateProjectionShaderUniforms(mat, currentProjection, currentZCoeff);
      }
      obj = new THREE.Points(geometry, mat);
    } else if (isLine) {
      const mat = payload.gpuProjected
        ? createProjectionShaderMaterial({
            color,
            isLonLat: Boolean(payload.isLonLat),
            useVertexColor: Boolean(
              payload.colors && payload.colors.length > 0,
            ),
            texture: getGroupTexture(group),
          })
        : new THREE.LineBasicMaterial({ color });
      if (mat instanceof THREE.ShaderMaterial) {
        updateProjectionShaderUniforms(mat, currentProjection, currentZCoeff);
        setProjectionShaderLighting(
          mat,
          lightAmbient,
          lightIntensity,
          lightAzimuthDeg,
        );
      }
      obj = new THREE.LineSegments(geometry, mat);
    } else {
      if (!payload.gpuProjected) {
        geometry.computeVertexNormals();
      }
      const mat = payload.gpuProjected
        ? createProjectionShaderMaterial({
            color,
            isLonLat: Boolean(payload.isLonLat),
            doubleSide: true,
            enableLighting: true,
            useVertexColor: Boolean(
              payload.colors && payload.colors.length > 0,
            ),
            texture: getGroupTexture(group),
          })
        : new THREE.MeshStandardMaterial({
            color,
            side: THREE.DoubleSide,
          });
      if (mat instanceof THREE.ShaderMaterial) {
        updateProjectionShaderUniforms(mat, currentProjection, currentZCoeff);
        setProjectionShaderLighting(
          mat,
          lightAmbient,
          lightIntensity,
          lightAzimuthDeg,
        );
      }
      obj = new THREE.Mesh(geometry, mat);
      if (group === "corridors") {
        obj.renderOrder = 1;
        mat.stencilWrite = true;
        mat.stencilRef = 1;
        mat.stencilFunc = THREE.AlwaysStencilFunc;
        mat.stencilFail = THREE.KeepStencilOp;
        mat.stencilZFail = THREE.KeepStencilOp;
        mat.stencilZPass = THREE.ReplaceStencilOp;
      } else if (group === "cones") {
        obj.renderOrder = 2;
        mat.stencilWrite = false;
        mat.stencilRef = 1;
        mat.stencilFunc = THREE.NotEqualStencilFunc;
      }
    }

    obj.name = name;
    obj.frustumCulled = !payload.gpuProjected;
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
      loadSceneTextures(sharedTextures);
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
          upsertMeshGroup(group, item);
          appliedGroups.push(group);
        } else {
          const existing = managedObjects.get(MESH_NAMES[group]);
          if (existing) existing.visible = false;
        }
      }
      return { renderer: "three", appliedGroups };
    },

    setProjection(projection: ProjectionConfig, zCoeff = currentZCoeff): void {
      currentProjection = projection;
      currentZCoeff = zCoeff;
      for (const obj of managedObjects.values()) {
        if (
          (obj instanceof THREE.Mesh ||
            obj instanceof THREE.LineSegments ||
            obj instanceof THREE.Points) &&
          obj.material instanceof THREE.ShaderMaterial
        ) {
          updateProjectionShaderUniforms(obj.material, projection, zCoeff);
        }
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
      const obj = managedObjects.get(MESH_NAMES.cones);
      if (
        obj instanceof THREE.Mesh &&
        obj.material instanceof THREE.ShaderMaterial
      ) {
        setProjectionShaderTexture(
          obj.material,
          useConeTexture ? coneTexture : null,
        );
        const c = new THREE.Color(coneColorHex);
        if (obj.material.uniforms.u_color) {
          (obj.material.uniforms.u_color.value as THREE.Vector3).set(
            c.r,
            c.g,
            c.b,
          );
        }
        if (obj.material.uniforms.u_opacity) {
          obj.material.uniforms.u_opacity.value = opacity;
        }
        if (obj.material.uniforms.u_maskUnderSaddle) {
          obj.material.uniforms.u_maskUnderSaddle.value = maskUnderSaddle;
        }
        const isTransparent = opacity < 0.999;
        obj.material.transparent = isTransparent;
        obj.material.depthWrite = !isTransparent;
        obj.renderOrder = isTransparent ? 2 : 0;
        obj.material.needsUpdate = true;
      }
    },

    setSaddleAppearance(options: {
      useTexture: boolean;
      colorHex: string;
    }): void {
      useSaddleTexture = options.useTexture;
      saddleColorHex = options.colorHex;
      const obj = managedObjects.get(MESH_NAMES.corridors);
      if (
        obj instanceof THREE.Mesh &&
        obj.material instanceof THREE.ShaderMaterial
      ) {
        setProjectionShaderTexture(
          obj.material,
          useSaddleTexture ? coneTexture : null,
        );
        const c = new THREE.Color(saddleColorHex);
        if (obj.material.uniforms.u_color) {
          (obj.material.uniforms.u_color.value as THREE.Vector3).set(
            c.r,
            c.g,
            c.b,
          );
        }
      }
    },

    setCurveAppearance(options: { colorHex: string }): void {
      curveColorHex = options.colorHex;
      const obj = managedObjects.get(MESH_NAMES.curves);
      if (
        obj instanceof THREE.LineSegments &&
        obj.material instanceof THREE.ShaderMaterial
      ) {
        const c = new THREE.Color(curveColorHex);
        if (obj.material.uniforms.u_color) {
          (obj.material.uniforms.u_color.value as THREE.Vector3).set(
            c.r,
            c.g,
            c.b,
          );
        }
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
      for (const obj of managedObjects.values()) {
        if (
          (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) &&
          obj.material instanceof THREE.ShaderMaterial
        ) {
          setProjectionShaderLighting(
            obj.material,
            lightAmbient,
            lightIntensity,
            lightAzimuthDeg,
          );
        }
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
      const ambient = scene.getObjectByName("sw-ambient-light");
      if (ambient) scene.remove(ambient);
      const dir = scene.getObjectByName("sw-directional-light");
      if (dir) scene.remove(dir);
      lightsPrepared = false;
    },
  };
}
