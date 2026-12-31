/**
 * @module src/ui/viewport-backend-host
 * Renderer host managing Three.js and Babylon.js WebGL2/WebGPU canvas setup,
 * camera projection/framing, PNG capture, and camera snapshots, extracted from
 * `viewport-runtime.ts` to keep modules focused and below 600 lines.
 */

import type { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import type { Camera } from "@babylonjs/core/Cameras/camera.js";
import type { Engine as BabylonEngine } from "@babylonjs/core/Engines/engine.js";
import type { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { Scene as BabylonScene } from "@babylonjs/core/scene.js";
import type * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  EARTH_RADIUS_METERS,
  type SceneRendererKind,
  type SceneTexturesConfig,
} from "../contracts/index.js";
import { blendEcefPoint } from "../core/orchestrator/viewport-facade.js";
import type { SceneAdapter } from "../scene/adapter.js";
import type { CameraSnapshot } from "./article-preset.js";
import type {
  CameraMode,
  ProjectionKind,
  UiControlsState,
} from "./shell-state.js";
import {
  frameCameraOnDatasetCentroid,
  frameCameraOnPoint,
} from "./viewport-camera-framing.js";

/** Renderer host interface consumed by `viewport-runtime.ts`. */
export interface ViewportBackendHost {
  getKind(): SceneRendererKind;
  getAdapter(): SceneAdapter | null;
  syncCanvasSize(): { width: number; height: number };
  ensureBackend(kind: SceneRendererKind): Promise<void>;
  disposeBackend(): void;
  syncCameraMode(mode: CameraMode): void;
  projectCityToScreen(
    cityNedToEcef: Float64Array,
    cityIndex: number,
    width: number,
    height: number,
    projection: {
      start: ProjectionKind;
      end: ProjectionKind;
      percent: number;
    },
  ): { x: number; y: number } | null;
  framePoint(
    x: number,
    y: number,
    z: number,
    distance: number,
    controls: UiControlsState | null,
  ): void;
  frameDatasetCentroid(
    cityCount: number,
    cityNedToEcef: Float64Array,
    coneLengthMeters: number,
    controls: UiControlsState | null,
    fitDistance?: boolean,
    preserveOrientation?: boolean,
  ): void;
  getMetersPerPixel(): number;
  captureCanvasPng(
    scaleFactor: 1 | 2 | 4,
  ): { dataUrl: string; width: number; height: number } | null;
  getCameraSnapshot(): CameraSnapshot | null;
  applyCameraSnapshot(snap: CameraSnapshot): void;
}

/** Creates a renderer host bound to `canvas` and an overlay draw callback. */
export function createViewportBackendHost(
  canvas: HTMLCanvasElement,
  initialRenderer: SceneRendererKind,
  onAfterRender: () => void,
): ViewportBackendHost {
  let activeKind: SceneRendererKind = initialRenderer;
  let activeCameraMode: CameraMode = "orthographic";
  let threeRenderer: THREE.WebGLRenderer | null = null;
  let threeScene: THREE.Scene | null = null;
  let threePerspectiveCamera: THREE.PerspectiveCamera | null = null;
  let threeOrthoCamera: THREE.OrthographicCamera | null = null;
  let threeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera | null =
    null;
  let threeControls: OrbitControls | null = null;
  let threeNs: typeof THREE | null = null;
  let tmpThreeVec: THREE.Vector3 | null = null;

  let babylonEngine: BabylonEngine | null = null;
  let babylonScene: BabylonScene | null = null;
  let babylonCamera: ArcRotateCamera | null = null;
  let babylonCameraConst: typeof Camera | null = null;
  let babylonVector3: typeof Vector3 | null = null;
  let babylonMatrix: typeof Matrix | null = null;

  let adapter: SceneAdapter | null = null;
  let rafId = 0;

  function syncCanvasSize(): { width: number; height: number } {
    const rect = canvas.getBoundingClientRect();
    return {
      width: Math.max(1, Math.floor(rect.width || canvas.clientWidth || 800)),
      height: Math.max(
        1,
        Math.floor(rect.height || canvas.clientHeight || 600),
      ),
    };
  }

  function disposeBackend(): void {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    adapter?.dispose();
    adapter = null;
    threeControls?.dispose();
    threeControls = null;
    threeRenderer?.dispose();
    threeRenderer = null;
    threeScene = null;
    threeCamera = null;
    threePerspectiveCamera = null;
    threeOrthoCamera = null;
    babylonScene?.dispose();
    babylonScene = null;
    babylonEngine?.dispose();
    babylonEngine = null;
    babylonCamera = null;
  }

  function syncCameraMode(mode: CameraMode): void {
    activeCameraMode = mode;
    if (threePerspectiveCamera && threeOrthoCamera && threeControls) {
      const targetCam =
        mode === "orthographic" ? threeOrthoCamera : threePerspectiveCamera;
      if (threeCamera !== targetCam) {
        if (threeCamera) {
          targetCam.position.copy(threeCamera.position);
          targetCam.up.copy(threeCamera.up);
        }
        const { width, height } = syncCanvasSize();
        const aspect = width / Math.max(1, height);
        if (threeNs && targetCam instanceof threeNs.OrthographicCamera) {
          const dist = Math.max(
            1_000,
            targetCam.position.distanceTo(threeControls.target),
          );
          const halfH = dist * Math.tan((45 * Math.PI) / 360);
          const halfW = halfH * aspect;
          targetCam.left = -halfW;
          targetCam.right = halfW;
          targetCam.top = halfH;
          targetCam.bottom = -halfH;
          targetCam.zoom = 1;
          targetCam.updateProjectionMatrix();
        } else {
          threePerspectiveCamera.aspect = aspect;
          threePerspectiveCamera.updateProjectionMatrix();
        }
        threeCamera = targetCam;
        threeControls.object = targetCam;
        threeControls.update();
      }
    }
    if (babylonCamera && babylonCameraConst) {
      babylonCamera.mode =
        mode === "orthographic"
          ? babylonCameraConst.ORTHOGRAPHIC_CAMERA
          : babylonCameraConst.PERSPECTIVE_CAMERA;
    }
  }

  return {
    getKind: () => activeKind,
    getAdapter: () => adapter,
    syncCanvasSize,
    disposeBackend,
    syncCameraMode,
    async ensureBackend(kind: SceneRendererKind): Promise<void> {
      if (adapter && activeKind === kind) return;
      disposeBackend();
      activeKind = kind;
      const { width, height } = syncCanvasSize();
      const base = import.meta.env.BASE_URL ?? "/";
      const sceneTextures: SceneTexturesConfig = {
        worldMapUrl: `${base}assets/earthmap4k.jpg`,
        coneTextureUrl: `${base}assets/coneTexture.png`,
      };

      if (kind === "three") {
        const [THREEMod, { OrbitControls }, { createThreeSceneAdapter }] =
          await Promise.all([
            import("three"),
            import("three/examples/jsm/controls/OrbitControls.js"),
            import("../scene/three/index.js"),
          ]);
        if (activeKind !== "three") return;
        threeNs = THREEMod;
        threeRenderer = new THREEMod.WebGLRenderer({
          canvas,
          antialias: true,
          preserveDrawingBuffer: true,
          stencil: true,
        });
        threeRenderer.setSize(width, height, false);
        threeScene = new THREEMod.Scene();
        threeScene.background = new THREEMod.Color(0xffffff);
        const aspect = width / Math.max(1, height);
        threePerspectiveCamera = new THREEMod.PerspectiveCamera(
          45,
          aspect,
          100,
          1e8,
        );
        threePerspectiveCamera.position.set(0, 0, EARTH_RADIUS_METERS * 2.5);
        const initHalfH =
          EARTH_RADIUS_METERS * 2.5 * Math.tan((45 * Math.PI) / 360);
        threeOrthoCamera = new THREEMod.OrthographicCamera(
          -initHalfH * aspect,
          initHalfH * aspect,
          initHalfH,
          -initHalfH,
          -1e8,
          1e8,
        );
        threeOrthoCamera.position.set(0, 0, EARTH_RADIUS_METERS * 2.5);
        threeCamera =
          activeCameraMode === "orthographic"
            ? threeOrthoCamera
            : threePerspectiveCamera;
        threeControls = new OrbitControls(threeCamera, canvas);
        threeControls.enableDamping = true;
        adapter = createThreeSceneAdapter(threeScene);
        adapter.resetScene(sceneTextures);

        const tick = () => {
          if (!threeRenderer || !threeScene || !threeCamera || !threeControls) {
            return;
          }
          const sz = syncCanvasSize();
          if (
            threeRenderer.domElement.width !== sz.width ||
            threeRenderer.domElement.height !== sz.height
          ) {
            threeRenderer.setSize(sz.width, sz.height, false);
            const nextAspect = sz.width / Math.max(1, sz.height);
            if (threeNs && threeCamera instanceof threeNs.PerspectiveCamera) {
              threeCamera.aspect = nextAspect;
            } else if (threeOrthoCamera) {
              const halfH =
                Math.abs(threeOrthoCamera.top) || EARTH_RADIUS_METERS;
              threeOrthoCamera.left = -halfH * nextAspect;
              threeOrthoCamera.right = halfH * nextAspect;
            }
            threeCamera.updateProjectionMatrix();
          }
          threeControls.update();
          threeRenderer.render(threeScene, threeCamera);
          onAfterRender();
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return;
      }

      const [
        { ArcRotateCamera },
        { Camera },
        { Engine: BabylonEngine },
        { Color4 },
        { Matrix, Vector3 },
        { Scene: BabylonScene },
        { createBabylonSceneAdapter },
      ] = await Promise.all([
        import("@babylonjs/core/Cameras/arcRotateCamera.js"),
        import("@babylonjs/core/Cameras/camera.js"),
        import("@babylonjs/core/Engines/engine.js"),
        import("@babylonjs/core/Maths/math.color.js"),
        import("@babylonjs/core/Maths/math.vector.js"),
        import("@babylonjs/core/scene.js"),
        import("../scene/babylon/index.js"),
      ]);
      if (activeKind !== "babylon") return;
      babylonCameraConst = Camera;
      babylonVector3 = Vector3;
      babylonMatrix = Matrix;
      babylonEngine = new BabylonEngine(canvas, true, {
        preserveDrawingBuffer: true,
        stencil: true,
      });
      babylonScene = new BabylonScene(babylonEngine);
      babylonScene.useRightHandedSystem = true;
      babylonScene.clearColor = new Color4(1, 1, 1, 1);
      babylonCamera = new ArcRotateCamera(
        "sw-camera",
        -Math.PI / 2,
        Math.PI / 3,
        EARTH_RADIUS_METERS * 2.5,
        Vector3.Zero(),
        babylonScene,
      );
      babylonCamera.mode =
        activeCameraMode === "orthographic"
          ? Camera.ORTHOGRAPHIC_CAMERA
          : Camera.PERSPECTIVE_CAMERA;
      babylonCamera.minZ = 100;
      babylonCamera.maxZ = 1e8;
      babylonCamera.lowerRadiusLimit = 1_000;
      babylonCamera.upperRadiusLimit = 5e7;
      babylonCamera.wheelDeltaPercentage = 0.05;
      babylonCamera.pinchDeltaPercentage = 0.05;
      babylonCamera.attachControl(canvas, true);
      adapter = createBabylonSceneAdapter(babylonScene);
      adapter.resetScene(sceneTextures);

      babylonEngine.runRenderLoop(() => {
        if (
          babylonCamera &&
          babylonCameraConst &&
          babylonCamera.mode === babylonCameraConst.ORTHOGRAPHIC_CAMERA
        ) {
          const sz = syncCanvasSize();
          const aspect = sz.width / Math.max(1, sz.height);
          const halfH =
            babylonCamera.radius * Math.tan((babylonCamera.fov || 0.8) * 0.5);
          const halfW = halfH * aspect;
          babylonCamera.orthoLeft = -halfW;
          babylonCamera.orthoRight = halfW;
          babylonCamera.orthoTop = halfH;
          babylonCamera.orthoBottom = -halfH;
        }
        babylonScene?.render();
        onAfterRender();
      });
    },
    projectCityToScreen(cityNedToEcef, c, width, height, projection) {
      const ex = cityNedToEcef[c * 16 + 12];
      const ey = cityNedToEcef[c * 16 + 13];
      const ez = cityNedToEcef[c * 16 + 14];
      const [px, py, pz] = blendEcefPoint(
        ex,
        ey,
        ez,
        projection,
        EARTH_RADIUS_METERS,
      );
      const sx = px;
      const sy = pz;
      const sz = -py;

      if (activeKind === "three" && threeCamera && threeNs) {
        if (!tmpThreeVec) tmpThreeVec = new threeNs.Vector3();
        tmpThreeVec.set(sx, sy, sz).project(threeCamera);
        if (tmpThreeVec.z < -1 || tmpThreeVec.z > 1) return null;
        return {
          x: (tmpThreeVec.x * 0.5 + 0.5) * width,
          y: (-tmpThreeVec.y * 0.5 + 0.5) * height,
        };
      }
      if (
        activeKind === "babylon" &&
        babylonScene &&
        babylonCamera &&
        babylonVector3 &&
        babylonMatrix
      ) {
        const proj = babylonVector3.Project(
          new babylonVector3(sx, sy, sz),
          babylonMatrix.Identity(),
          babylonScene.getTransformMatrix(),
          babylonCamera.viewport.toGlobal(width, height),
        );
        if (proj.z < 0 || proj.z > 1) return null;
        return { x: proj.x, y: proj.y };
      }
      return null;
    },
    framePoint(x, y, z, distance, controls) {
      frameCameraOnPoint({
        x,
        y,
        z,
        distance,
        controls,
        threeCamera,
        threeControls,
        babylonCamera,
        babylonVector3,
      });
    },
    frameDatasetCentroid(
      cityCount,
      cityNedToEcef,
      coneLengthMeters,
      controls,
      fitDistance = true,
      preserveOrientation = false,
    ) {
      frameCameraOnDatasetCentroid({
        cityCount,
        cityNedToEcef,
        coneLengthMeters,
        controls,
        fitDistance,
        preserveOrientation,
        syncCanvasSize,
        threeNs,
        threeCamera,
        threeControls,
        babylonCamera,
        babylonVector3,
      });
    },
    getMetersPerPixel() {
      const { height } = syncCanvasSize();
      const h = Math.max(1, height);
      if (activeKind === "three" && threeCamera && threeControls) {
        if (threeNs && threeCamera instanceof threeNs.OrthographicCamera) {
          return (
            Math.abs(threeCamera.top - threeCamera.bottom) /
            (Math.max(1e-3, threeCamera.zoom) * h)
          );
        }
        const dist = threeCamera.position.distanceTo(threeControls.target);
        return (2 * dist * Math.tan((45 * Math.PI) / 360)) / h;
      }
      if (activeKind === "babylon" && babylonCamera) {
        if (
          babylonCameraConst &&
          babylonCamera.mode === babylonCameraConst.ORTHOGRAPHIC_CAMERA &&
          babylonCamera.orthoTop !== null &&
          babylonCamera.orthoBottom !== null
        ) {
          return (
            Math.abs(babylonCamera.orthoTop - babylonCamera.orthoBottom) / h
          );
        }
        return (
          (2 *
            babylonCamera.radius *
            Math.tan((babylonCamera.fov || 0.8) * 0.5)) /
          h
        );
      }
      return 10_000;
    },
    captureCanvasPng(scaleFactor) {
      const sz = syncCanvasSize();
      if (
        activeKind === "three" &&
        threeRenderer &&
        threeScene &&
        threeCamera
      ) {
        const prevRatio = threeRenderer.getPixelRatio();
        threeRenderer.setPixelRatio(scaleFactor);
        threeRenderer.setSize(sz.width, sz.height, false);
        threeRenderer.render(threeScene, threeCamera);
        const dataUrl = canvas.toDataURL("image/png");
        const outW = canvas.width;
        const outH = canvas.height;
        threeRenderer.setPixelRatio(prevRatio);
        threeRenderer.setSize(sz.width, sz.height, false);
        threeRenderer.render(threeScene, threeCamera);
        return { dataUrl, width: outW, height: outH };
      }
      if (activeKind === "babylon" && babylonEngine && babylonScene) {
        const prevScale = babylonEngine.getHardwareScalingLevel();
        babylonEngine.setHardwareScalingLevel(1 / scaleFactor);
        babylonEngine.resize();
        babylonScene.render();
        const dataUrl = canvas.toDataURL("image/png");
        const outW = canvas.width;
        const outH = canvas.height;
        babylonEngine.setHardwareScalingLevel(prevScale);
        babylonEngine.resize();
        babylonScene.render();
        return { dataUrl, width: outW, height: outH };
      }
      return null;
    },
    getCameraSnapshot() {
      if (activeKind === "three" && threeCamera && threeControls) {
        const pos = threeCamera.position;
        const tgt = threeControls.target;
        return {
          mode: activeCameraMode,
          position: [pos.x, pos.y, pos.z],
          target: [tgt.x, tgt.y, tgt.z],
          orthoHalfHeight: threeOrthoCamera
            ? Math.abs(threeOrthoCamera.top)
            : undefined,
        };
      }
      if (activeKind === "babylon" && babylonCamera) {
        const pos = babylonCamera.position;
        const tgt = babylonCamera.target;
        return {
          mode: activeCameraMode,
          position: [pos.x, pos.y, pos.z],
          target: [tgt.x, tgt.y, tgt.z],
          alpha: babylonCamera.alpha,
          beta: babylonCamera.beta,
          radius: babylonCamera.radius,
        };
      }
      return null;
    },
    applyCameraSnapshot(snap) {
      syncCameraMode(snap.mode);
      if (activeKind === "three" && threeCamera && threeControls) {
        threeCamera.position.set(
          snap.position[0],
          snap.position[1],
          snap.position[2],
        );
        threeControls.target.set(
          snap.target[0],
          snap.target[1],
          snap.target[2],
        );
        if (
          threeOrthoCamera &&
          snap.orthoHalfHeight !== undefined &&
          snap.orthoHalfHeight > 0
        ) {
          const sz = syncCanvasSize();
          const aspect = sz.width / Math.max(1, sz.height);
          threeOrthoCamera.top = snap.orthoHalfHeight;
          threeOrthoCamera.bottom = -snap.orthoHalfHeight;
          threeOrthoCamera.left = -snap.orthoHalfHeight * aspect;
          threeOrthoCamera.right = snap.orthoHalfHeight * aspect;
          threeOrthoCamera.updateProjectionMatrix();
        }
        threeControls.update();
      } else if (activeKind === "babylon" && babylonCamera) {
        babylonCamera.target.x = snap.target[0];
        babylonCamera.target.y = snap.target[1];
        babylonCamera.target.z = snap.target[2];
        if (
          snap.alpha !== undefined &&
          snap.beta !== undefined &&
          snap.radius !== undefined
        ) {
          babylonCamera.alpha = snap.alpha;
          babylonCamera.beta = snap.beta;
          babylonCamera.radius = snap.radius;
        }
      }
    },
  };
}
