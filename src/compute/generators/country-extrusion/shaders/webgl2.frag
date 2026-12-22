#version 300 es
precision highp float;

// country-extrusion WebGL2 RGBA32F fragment shader (REQ-GEN-022, stage 1)

uniform sampler2D u_countryInputVertices;
uniform float u_extrusion;

out vec4 outExtrudedLonLat;

void main() {
  ivec2 coord = ivec2(gl_FragCoord.xy);
  vec4 v = texelFetch(u_countryInputVertices, coord, 0);
  float h = v.z + (v.w > 0.5 ? u_extrusion : 0.0);
  outExtrudedLonLat = vec4(v.x, v.y, h, v.w);
}
