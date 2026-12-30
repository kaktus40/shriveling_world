/**
 * @module src/scene/three/projection-shader
 * GPU vertex shader for Three.js (`ShaderMaterial`) implementing all 7 historical
 * projections (`globe`, `equirectangular`, `mercator`, `winkel`, `eckert`,
 * `vanDerGrinten`, `conicEquidistant`) + `mix(start, end, u_blendT)` on GPU.
 * Supports optional UV-mapped textures (`earthmap4k.jpg`, `coneTexture.png`).
 */

import * as THREE from "three";
import { EARTH_RADIUS_METERS } from "../../compute/generators/static-city-matrices/generator.js";
import type { ProjectionConfig } from "../../contracts/index.js";
import {
  PROJECTION_GLSL_FUNCTIONS,
  PROJECTION_MODE_INDEX,
} from "../projection-glsl.js";

const VERTEX_SHADER = /* glsl */ `
attribute vec3 a_color;
attribute float a_saddleMask;
uniform int u_startMode;
uniform int u_endMode;
uniform float u_blendT;
uniform float u_earthRadius;
uniform int u_isLonLat;
uniform float u_pointSize;
uniform float u_zCoeff;

varying vec2 vUv;
varying vec3 vColor;
varying vec3 vWorldPos;
varying float vSaddleMask;

${PROJECTION_GLSL_FUNCTIONS}

void main() {
  vUv = uv;
  vColor = a_color;
  vSaddleMask = a_saddleMask;
  vec3 scenePos = computeProjectedScenePos(
    position,
    u_startMode,
    u_endMode,
    u_blendT,
    u_earthRadius,
    u_isLonLat,
    u_zCoeff
  );
  vWorldPos = scenePos;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(scenePos, 1.0);
  if (u_pointSize > 0.0) {
    gl_PointSize = u_pointSize;
  }
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform vec3 u_color;
uniform int u_useVertexColor;
uniform sampler2D u_map;
uniform int u_hasMap;
uniform int u_enableLighting;
uniform float u_ambientIntensity;
uniform float u_lightIntensity;
uniform vec3 u_lightDir;
uniform float u_opacity;
uniform int u_maskUnderSaddle;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vWorldPos;
varying float vSaddleMask;

void main() {
  if (u_maskUnderSaddle == 1 && vSaddleMask > 0.5) {
    discard;
  }
  vec3 baseColor = u_hasMap == 1
    ? texture2D(u_map, vUv).rgb
    : (u_useVertexColor == 1 ? vColor : u_color);
  if (u_enableLighting == 1) {
    vec3 dx = dFdx(vWorldPos);
    vec3 dy = dFdy(vWorldPos);
    vec3 n = cross(dx, dy);
    float nLen = length(n);
    float diff = nLen > 1e-4 ? abs(dot(n / nLen, normalize(u_lightDir))) : 1.0;
    float shade = clamp(u_ambientIntensity + u_lightIntensity * diff, 0.0, 1.6);
    gl_FragColor = vec4(baseColor * shade, u_opacity);
  } else {
    gl_FragColor = vec4(baseColor, u_opacity);
  }
}
`;

/**
 * Creates a GPU-projected `THREE.ShaderMaterial` for countries, cones, or curves.
 */
export function createProjectionShaderMaterial(options: {
  readonly color: number;
  readonly isLonLat: boolean;
  readonly doubleSide?: boolean;
  readonly enableLighting?: boolean;
  readonly useVertexColor?: boolean;
  readonly pointSize?: number;
  readonly texture?: THREE.Texture | null;
}): THREE.ShaderMaterial {
  const c = new THREE.Color(options.color);
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: options.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: {
      u_startMode: { value: 0 },
      u_endMode: { value: 0 },
      u_blendT: { value: 0 },
      u_earthRadius: { value: EARTH_RADIUS_METERS },
      u_isLonLat: { value: options.isLonLat ? 1 : 0 },
      u_pointSize: { value: options.pointSize ?? 0 },
      u_zCoeff: { value: 1 },
      u_color: { value: new THREE.Vector3(c.r, c.g, c.b) },
      u_useVertexColor: { value: options.useVertexColor ? 1 : 0 },
      u_map: { value: options.texture ?? null },
      u_hasMap: { value: options.texture ? 1 : 0 },
      u_enableLighting: { value: options.enableLighting ? 1 : 0 },
      u_ambientIntensity: { value: 0.45 },
      u_lightIntensity: { value: 0.75 },
      u_lightDir: { value: new THREE.Vector3(0.55, 0.7, 0.45).normalize() },
      u_opacity: { value: 1.0 },
      u_maskUnderSaddle: { value: 0 },
    },
  });
}

/** Updates lighting uniforms on a Three.js projection `ShaderMaterial`. */
export function setProjectionShaderLighting(
  material: THREE.ShaderMaterial,
  ambient: number,
  intensity: number,
  azimuthDeg: number,
): void {
  material.uniforms.u_ambientIntensity.value = ambient;
  material.uniforms.u_lightIntensity.value = intensity;
  const rad = (azimuthDeg * Math.PI) / 180;
  (material.uniforms.u_lightDir.value as THREE.Vector3)
    .set(Math.cos(rad) * 0.7, 0.7, Math.sin(rad) * 0.7)
    .normalize();
}

/** Attaches or clears a texture on a Three.js projection `ShaderMaterial`. */
export function setProjectionShaderTexture(
  material: THREE.ShaderMaterial,
  texture: THREE.Texture | null,
): void {
  material.uniforms.u_map.value = texture;
  material.uniforms.u_hasMap.value = texture ? 1 : 0;
}

/**
 * Updates projection uniforms in O(1) without touching vertex buffers.
 */
export function updateProjectionShaderUniforms(
  material: THREE.ShaderMaterial,
  projection: ProjectionConfig,
  zCoeff = 1,
): void {
  material.uniforms.u_startMode.value =
    PROJECTION_MODE_INDEX[projection.start] ?? 0;
  material.uniforms.u_endMode.value =
    PROJECTION_MODE_INDEX[projection.end] ?? 0;
  material.uniforms.u_blendT.value = Math.max(
    0,
    Math.min(1, projection.percent / 100),
  );
  material.uniforms.u_zCoeff.value = zCoeff;
}
