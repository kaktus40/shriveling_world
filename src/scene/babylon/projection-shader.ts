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
uniform mat4 worldViewProjection;
uniform int u_startMode;
uniform int u_endMode;
uniform float u_blendT;
uniform float u_earthRadius;
uniform int u_isLonLat;
uniform float u_pointSize;
uniform float u_zCoeff;

varying vec2 vUv;

${PROJECTION_GLSL_FUNCTIONS}

void main(void) {
  vUv = uv;
  vec3 scenePos = computeProjectedScenePos(
    position,
    u_startMode,
    u_endMode,
    u_blendT,
    u_earthRadius,
    u_isLonLat,
    u_zCoeff
  );
  gl_Position = worldViewProjection * vec4(scenePos, 1.0);
  if (u_pointSize > 0.0) {
    gl_PointSize = u_pointSize;
  }
}
`;

  Effect.ShadersStore[`${SHADER_NAME}FragmentShader`] = /* glsl */ `
precision highp float;
uniform vec3 u_color;
uniform sampler2D u_map;
uniform int u_hasMap;
varying vec2 vUv;

void main(void) {
  if (u_hasMap == 1) {
    gl_FragColor = texture2D(u_map, vUv);
  } else {
    gl_FragColor = vec4(u_color, 1.0);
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
    readonly lineList?: boolean;
    readonly pointSize?: number;
    readonly texture?: Texture | null;
  },
): ShaderMaterial {
  ensureShadersRegistered();
  const mat = new ShaderMaterial(name, scene, SHADER_NAME, {
    attributes: ["position", "uv"],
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
      "u_hasMap",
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
  if (options.texture) {
    mat.setTexture("u_map", options.texture);
    mat.setInt("u_hasMap", 1);
  } else {
    mat.setTexture("u_map", getFallbackTexture(scene));
    mat.setInt("u_hasMap", 0);
  }
  return mat;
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
