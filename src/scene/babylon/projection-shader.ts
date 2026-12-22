/**
 * @module src/scene/babylon/projection-shader
 * GPU vertex shader for Babylon.js (`ShaderMaterial`) implementing all 7 historical
 * projections (`globe`, `equirectangular`, `mercator`, `winkel`, `eckert`,
 * `vanDerGrinten`, `conicEquidistant`) + `mix(start, end, u_blendT)` on GPU.
 * Changing projection or blend updates scalar uniforms only (0 CPU loops).
 */

import { Effect } from "@babylonjs/core/Materials/effect.js";
import { Material } from "@babylonjs/core/Materials/material.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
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

function ensureShadersRegistered(): void {
  if (shadersRegistered) return;
  Effect.ShadersStore[`${SHADER_NAME}VertexShader`] = /* glsl */ `
precision highp float;
attribute vec3 position;
uniform mat4 worldViewProjection;
uniform int u_startMode;
uniform int u_endMode;
uniform float u_blendT;
uniform float u_earthRadius;
uniform int u_isLonLat;

${PROJECTION_GLSL_FUNCTIONS}

void main(void) {
  vec3 scenePos = computeProjectedScenePos(
    position,
    u_startMode,
    u_endMode,
    u_blendT,
    u_earthRadius,
    u_isLonLat
  );
  gl_Position = worldViewProjection * vec4(scenePos, 1.0);
}
`;

  Effect.ShadersStore[`${SHADER_NAME}FragmentShader`] = /* glsl */ `
precision highp float;
uniform vec3 u_color;
void main(void) {
  gl_FragColor = vec4(u_color, 1.0);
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
  },
): ShaderMaterial {
  ensureShadersRegistered();
  const mat = new ShaderMaterial(name, scene, SHADER_NAME, {
    attributes: ["position"],
    uniforms: [
      "worldViewProjection",
      "u_startMode",
      "u_endMode",
      "u_blendT",
      "u_earthRadius",
      "u_isLonLat",
      "u_color",
    ],
  });
  mat.backFaceCulling = !options.doubleSide;
  if (options.lineList) {
    mat.fillMode = Material.LineListDrawMode;
  }
  mat.setInt("u_startMode", 0);
  mat.setInt("u_endMode", 0);
  mat.setFloat("u_blendT", 0);
  mat.setFloat("u_earthRadius", EARTH_RADIUS_METERS);
  mat.setInt("u_isLonLat", options.isLonLat ? 1 : 0);
  mat.setColor3("u_color", Color3.FromHexString(options.colorHex));
  return mat;
}

/**
 * Updates Babylon.js projection uniforms in O(1) without touching vertex buffers.
 */
export function updateBabylonProjectionShaderUniforms(
  material: ShaderMaterial,
  projection: ProjectionConfig,
): void {
  material.setInt("u_startMode", PROJECTION_MODE_INDEX[projection.start] ?? 0);
  material.setInt("u_endMode", PROJECTION_MODE_INDEX[projection.end] ?? 0);
  material.setFloat(
    "u_blendT",
    Math.max(0, Math.min(1, projection.percent / 100)),
  );
}
