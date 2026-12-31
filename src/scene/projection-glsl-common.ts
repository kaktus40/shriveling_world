/**
 * @module src/scene/projection-glsl-common
 * Shared GLSL fragment shader body for Three.js and Babylon.js projection
 * adapters (`L20-SCENE-ADAPTERS`), supporting textured/vertex-colored shading,
 * screen-space flat/smooth lighting, opacity, and saddle occlusion discard.
 */

/** Shared GLSL fragment shader body (compatible with Three.js and Babylon.js). */
export const PROJECTION_FRAGMENT_GLSL = /* glsl */ `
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

void main(void) {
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
