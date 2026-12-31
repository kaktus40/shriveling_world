/**
 * @module src/ui/viewport-camera-framing
 * Pure camera framing and ECEF-to-projection coordinate helpers extracted from
 * `viewport-backend-host.ts` to keep modules focused and below 600 lines.
 */

import type { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera.js";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EARTH_RADIUS_METERS } from "../contracts/index.js";
import { projectLonLatHeight } from "../core/orchestrator/viewport-facade.js";
import { ecefToSceneCoords } from "../scene/adapter.js";
import type { UiControlsState } from "./shell-state.js";

/** Converts an ECEF point into active Three/Babylon Y-up scene coordinates. */
export function projectEcefPointForCamera(
  x: number,
  y: number,
  z: number,
  controls: UiControlsState | null,
): { tx: number; ty: number; tz: number; isProjected: boolean } {
  const startMode = controls?.projectionStart ?? "globe";
  const endMode = controls?.projectionEnd ?? "globe";
  const percent = controls?.projectionPercent ?? 0;
  const zCoeff = controls?.zCoeff ?? 1;
  const isProjected =
    startMode !== "globe" || (percent > 0 && endMode !== "globe");

  if (!isProjected) {
    const sceneVec = ecefToSceneCoords(new Float32Array([x, y, z]));
    return {
      tx: sceneVec[0],
      ty: sceneVec[1],
      tz: sceneVec[2],
      isProjected: false,
    };
  }

  const r = Math.hypot(x, y, z) || EARTH_RADIUS_METERS;
  const lon = Math.atan2(y, x);
  const lat = Math.asin(Math.max(-1, Math.min(1, z / r)));
  const h = (r - EARTH_RADIUS_METERS) * zCoeff;
  const s =
    startMode === "globe"
      ? ([x, y, z] as [number, number, number])
      : projectLonLatHeight(lon, lat, h, startMode, EARTH_RADIUS_METERS);
  let px = s[0];
  let py = s[1];
  let pz = s[2];
  const t = Math.max(0, Math.min(1, percent / 100));
  if (t > 0 && startMode !== endMode) {
    const e =
      endMode === "globe"
        ? ([x, y, z] as [number, number, number])
        : projectLonLatHeight(lon, lat, h, endMode, EARTH_RADIUS_METERS);
    px = s[0] + (e[0] - s[0]) * t;
    py = s[1] + (e[1] - s[1]) * t;
    pz = s[2] + (e[2] - s[2]) * t;
  }
  return { tx: px, ty: pz, tz: -py, isProjected: true };
}

/** Frames the active Three.js or Babylon.js camera on a single ECEF point. */
export function frameCameraOnPoint(params: {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly distance: number;
  readonly controls: UiControlsState | null;
  readonly threeCamera:
    | THREE.PerspectiveCamera
    | THREE.OrthographicCamera
    | null;
  readonly threeControls: OrbitControls | null;
  readonly babylonCamera: ArcRotateCamera | null;
  readonly babylonVector3: typeof Vector3 | null;
}): void {
  const {
    x,
    y,
    z,
    distance,
    controls,
    threeCamera,
    threeControls,
    babylonCamera,
    babylonVector3,
  } = params;
  const { tx, ty, tz, isProjected } = projectEcefPointForCamera(
    x,
    y,
    z,
    controls,
  );
  if (threeCamera && threeControls) {
    threeControls.target.set(tx, ty, tz);
    if (isProjected) {
      threeCamera.position.set(tx, ty + distance, tz);
    } else {
      const len = Math.hypot(tx, ty, tz) || 1;
      threeCamera.position.set(
        tx + (tx / len) * distance,
        ty + (ty / len) * distance,
        tz + (tz / len) * distance,
      );
    }
    threeControls.update();
  } else if (babylonCamera && babylonVector3) {
    babylonCamera.setTarget(new babylonVector3(tx, ty, tz));
    if (isProjected) {
      babylonCamera.alpha = -Math.PI / 2;
      babylonCamera.beta = 0.05;
    }
    babylonCamera.radius = distance;
  }
}

/** Frames the active Three.js or Babylon.js camera on the dataset centroid. */
export function frameCameraOnDatasetCentroid(params: {
  readonly cityCount: number;
  readonly cityNedToEcef: Float64Array;
  readonly coneLengthMeters: number;
  readonly controls: UiControlsState | null;
  readonly fitDistance: boolean;
  readonly preserveOrientation: boolean;
  readonly syncCanvasSize: () => { width: number; height: number };
  readonly threeNs: typeof THREE | null;
  readonly threeCamera:
    | THREE.PerspectiveCamera
    | THREE.OrthographicCamera
    | null;
  readonly threeControls: OrbitControls | null;
  readonly babylonCamera: ArcRotateCamera | null;
  readonly babylonVector3: typeof Vector3 | null;
}): void {
  const {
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
  } = params;
  if (cityCount === 0) return;

  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  const pts = new Float32Array(cityCount * 3);
  let isProjected = false;
  for (let c = 0; c < cityCount; c += 1) {
    const p = projectEcefPointForCamera(
      cityNedToEcef[c * 16 + 12],
      cityNedToEcef[c * 16 + 13],
      cityNedToEcef[c * 16 + 14],
      controls,
    );
    isProjected = p.isProjected;
    pts[c * 3 + 0] = p.tx;
    pts[c * 3 + 1] = p.ty;
    pts[c * 3 + 2] = p.tz;
    sumX += p.tx;
    sumY += p.ty;
    sumZ += p.tz;
  }
  const cx = sumX / cityCount;
  const cy = sumY / cityCount;
  const cz = sumZ / cityCount;
  let maxR = 0;
  for (let c = 0; c < cityCount; c += 1) {
    const r = Math.hypot(
      pts[c * 3 + 0] - cx,
      pts[c * 3 + 1] - cy,
      pts[c * 3 + 2] - cz,
    );
    if (r > maxR) maxR = r;
  }
  const conePad = Math.min(EARTH_RADIUS_METERS * 0.35, coneLengthMeters * 0.5);
  const boundingRadius = Math.max(250_000, maxR + conePad);
  const halfFov = (45 * Math.PI) / 360;
  const dist = (boundingRadius / Math.sin(halfFov)) * 1.15;

  if (threeCamera && threeControls) {
    if (preserveOrientation) {
      const dx = cx - threeControls.target.x;
      const dy = cy - threeControls.target.y;
      const dz = cz - threeControls.target.z;
      threeControls.target.set(cx, cy, cz);
      threeCamera.position.set(
        threeCamera.position.x + dx,
        threeCamera.position.y + dy,
        threeCamera.position.z + dz,
      );
    } else {
      threeControls.target.set(cx, cy, cz);
      if (fitDistance) {
        if (isProjected) {
          threeCamera.position.set(cx, cy + dist, cz);
        } else {
          const len = Math.hypot(cx, cy, cz) || 1;
          threeCamera.position.set(
            cx + (cx / len) * dist,
            cy + (cy / len) * dist,
            cz + (cz / len) * dist,
          );
        }
        if (threeNs && threeCamera instanceof threeNs.OrthographicCamera) {
          const { width, height } = syncCanvasSize();
          const aspect = width / Math.max(1, height);
          const halfH = dist * Math.tan(halfFov);
          const halfW = halfH * aspect;
          threeCamera.left = -halfW;
          threeCamera.right = halfW;
          threeCamera.top = halfH;
          threeCamera.bottom = -halfH;
          threeCamera.zoom = 1;
          threeCamera.updateProjectionMatrix();
        }
      }
    }
    threeControls.update();
  } else if (babylonCamera && babylonVector3) {
    babylonCamera.setTarget(new babylonVector3(cx, cy, cz));
    if (fitDistance && !preserveOrientation) {
      if (isProjected) {
        babylonCamera.alpha = -Math.PI / 2;
        babylonCamera.beta = 0.05;
      }
      babylonCamera.radius = dist;
    }
  }
}
