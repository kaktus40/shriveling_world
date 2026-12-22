/**
 * @module src/scene/three/projection-shader
 * GPU vertex shader for Three.js (`ShaderMaterial`) implementing all 7 historical
 * projections (`globe`, `equirectangular`, `mercator`, `winkel`, `eckert`,
 * `vanDerGrinten`, `conicEquidistant`) + `mix(start, end, u_blendT)` on GPU.
 * Changing projection or blend updates scalar uniforms only (0 CPU loops).
 */

import * as THREE from "three";
import { EARTH_RADIUS_METERS } from "../../compute/generators/static-city-matrices/generator.js";
import type { ProjectionConfig } from "../../contracts/index.js";
import {
  PROJECTION_GLSL_FUNCTIONS,
  PROJECTION_MODE_INDEX,
} from "../projection-glsl.js";

const VERTEX_SHADER = /* glsl */ `
uniform int u_startMode;
uniform int u_endMode;
uniform float u_blendT;
uniform float u_earthRadius;
uniform int u_isLonLat;

${PROJECTION_GLSL_FUNCTIONS}

void main() {
  vec3 scenePos = computeProjectedScenePos(
    position,
    u_startMode,
    u_endMode,
    u_blendT,
    u_earthRadius,
    u_isLonLat
  );
  gl_Position = projectionMatrix * modelViewMatrix * vec4(scenePos, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform vec3 u_color;
void main() {
  gl_FragColor = vec4(u_color, 1.0);
}
`;

/**
 * Creates a GPU-projected `THREE.ShaderMaterial` for countries, cones, or curves.
 */
export function createProjectionShaderMaterial(options: {
  readonly color: number;
  readonly isLonLat: boolean;
  readonly doubleSide?: boolean;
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
      u_color: { value: new THREE.Vector3(c.r, c.g, c.b) },
    },
  });
}

/**
 * Updates projection uniforms in O(1) without touching vertex buffers.
 */
export function updateProjectionShaderUniforms(
  material: THREE.ShaderMaterial,
  projection: ProjectionConfig,
): void {
  material.uniforms.u_startMode.value =
    PROJECTION_MODE_INDEX[projection.start] ?? 0;
  material.uniforms.u_endMode.value =
    PROJECTION_MODE_INDEX[projection.end] ?? 0;
  material.uniforms.u_blendT.value = Math.max(
    0,
    Math.min(1, projection.percent / 100),
  );
}
