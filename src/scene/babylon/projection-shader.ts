/**
 * @module src/scene/babylon/projection-shader
 * GPU vertex shader for Babylon.js (`ShaderMaterial`) implementing all 7 historical
 * projections (`globe`, `equirectangular`, `mercator`, `winkel`, `eckert`,
 * `vanDerGrinten`, `conicEquidistant`) + `mix(start, end, u_blendT)` on GPU.
 * Supports optional UV-mapped textures (`earthmap4k.jpg`, `coneTexture.png`).
 */

import { Effect } from "@babylonjs/core/Materials/effect.js";
import { Material } from "@babylonjs/core/Materials/material.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture.js";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture.js";
import { Color3 } from "@babylonjs/core/Maths/math.color.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import type { Scene } from "@babylonjs/core/scene.js";
import { EARTH_RADIUS_METERS } from "../../compute/generators/static-city-matrices/generator.js";
import type { ProjectionConfig } from "../../contracts/index.js";
import {
  PROJECTION_GLSL_FUNCTIONS,
  PROJECTION_MODE_INDEX,
} from "../projection-glsl.js";

const SHADER_NAME = "swProjection";
let shadersRegistered = false;
const fallbackTextures = new WeakMap<Scene, RawTexture>();

function getFallbackTexture(scene: Scene): RawTexture {
  let tex = fallbackTextures.get(scene);
  if (!tex) {
    tex = RawTexture.CreateRGBATexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      scene,
      false,
      false,
    );
    fallbackTextures.set(scene, tex);
  }
  return tex;
}

function ensureShadersRegistered(): void {
  if (shadersRegistered) return;
  Effect.ShadersStore[`${SHADER_NAME}VertexShader`] = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec3 a_color;
uniform mat4 worldViewProjection;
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

${PROJECTION_GLSL_FUNCTIONS}

void main(void) {
  vUv = uv;
  vColor = a_color;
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
  gl_Position = worldViewProjection * vec4(scenePos, 1.0);
  if (u_pointSize > 0.0) {
    gl_PointSize = u_pointSize;
  }
}
`;

  Effect.ShadersStore[`${SHADER_NAME}FragmentShader`] = /* glsl */ `
precision highp float;
uniform vec3 u_color;
uniform int u_useVertexColor;
uniform sampler2D u_map;
uniform int u_hasMap;
uniform int u_enableLighting;
uniform float u_ambientIntensity;
uniform float u_lightIntensity;
uniform vec3 u_lightDir;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vWorldPos;

void main(void) {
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
    gl_FragColor = vec4(baseColor * shade, 1.0);
  } else {
    gl_FragColor = vec4(baseColor, 1.0);
  }
}
`;
  shadersRegistered = true;
}

/**
 * Creates a GPU-projected Babylon.js `ShaderMaterial` for countries, cones, or curves.
 */
export function createBabylonProjectionShaderMaterial(
  name: string,
  scene: Scene,
  options: {
    readonly colorHex: string;
    readonly isLonLat: boolean;
    readonly doubleSide?: boolean;
    readonly enableLighting?: boolean;
    readonly useVertexColor?: boolean;
    readonly lineList?: boolean;
    readonly pointSize?: number;
    readonly texture?: Texture | null;
  },
): ShaderMaterial {
  ensureShadersRegistered();
  const mat = new ShaderMaterial(name, scene, SHADER_NAME, {
    attributes: ["position", "uv", "a_color"],
    uniforms: [
      "worldViewProjection",
      "u_startMode",
      "u_endMode",
      "u_blendT",
      "u_earthRadius",
      "u_isLonLat",
      "u_pointSize",
      "u_zCoeff",
      "u_color",
      "u_useVertexColor",
      "u_hasMap",
      "u_enableLighting",
      "u_ambientIntensity",
      "u_lightIntensity",
      "u_lightDir",
    ],
    samplers: ["u_map"],
  });
  mat.backFaceCulling = !options.doubleSide;
  if (options.lineList) {
    mat.fillMode = Material.LineListDrawMode;
  }
  if (options.pointSize && options.pointSize > 0) {
    mat.pointsCloud = true;
    mat.pointSize = options.pointSize;
  }
  mat.setInt("u_startMode", 0);
  mat.setInt("u_endMode", 0);
  mat.setFloat("u_blendT", 0);
  mat.setFloat("u_earthRadius", EARTH_RADIUS_METERS);
  mat.setInt("u_isLonLat", options.isLonLat ? 1 : 0);
  mat.setFloat("u_pointSize", options.pointSize ?? 0);
  mat.setFloat("u_zCoeff", 1);
  mat.setColor3("u_color", Color3.FromHexString(options.colorHex));
  mat.setInt("u_useVertexColor", options.useVertexColor ? 1 : 0);
  mat.setInt("u_enableLighting", options.enableLighting ? 1 : 0);
  mat.setFloat("u_ambientIntensity", 0.45);
  mat.setFloat("u_lightIntensity", 0.75);
  mat.setVector3("u_lightDir", new Vector3(0.55, 0.7, 0.45).normalize());
  if (options.texture) {
    mat.setTexture("u_map", options.texture);
    mat.setInt("u_hasMap", 1);
  } else {
    mat.setTexture("u_map", getFallbackTexture(scene));
    mat.setInt("u_hasMap", 0);
  }
  return mat;
}

/** Updates lighting uniforms on a Babylon.js projection `ShaderMaterial`. */
export function setBabylonProjectionShaderLighting(
  material: ShaderMaterial,
  ambient: number,
  intensity: number,
  azimuthDeg: number,
): void {
  material.setFloat("u_ambientIntensity", ambient);
  material.setFloat("u_lightIntensity", intensity);
  const rad = (azimuthDeg * Math.PI) / 180;
  material.setVector3(
    "u_lightDir",
    new Vector3(Math.cos(rad) * 0.7, 0.7, Math.sin(rad) * 0.7).normalize(),
  );
}

/** Attaches or clears a texture on a Babylon.js projection `ShaderMaterial`. */
export function setBabylonProjectionShaderTexture(
  material: ShaderMaterial,
  texture: Texture | null,
): void {
  if (texture) {
    material.setTexture("u_map", texture);
    material.setInt("u_hasMap", 1);
  } else {
    material.setTexture("u_map", getFallbackTexture(material.getScene()));
    material.setInt("u_hasMap", 0);
  }
}

/**
 * Updates Babylon.js projection uniforms in O(1) without touching vertex buffers.
 */
export function updateBabylonProjectionShaderUniforms(
  material: ShaderMaterial,
  projection: ProjectionConfig,
  zCoeff = 1,
): void {
  material.setInt("u_startMode", PROJECTION_MODE_INDEX[projection.start] ?? 0);
  material.setInt("u_endMode", PROJECTION_MODE_INDEX[projection.end] ?? 0);
  material.setFloat(
    "u_blendT",
    Math.max(0, Math.min(1, projection.percent / 100)),
  );
  material.setFloat("u_zCoeff", zCoeff);
}
