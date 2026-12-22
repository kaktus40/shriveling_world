#version 300 es
precision highp float;
// Tiled texture pass placeholder for cone-length-knn-base (L18-WEBGL2).
uniform sampler2D u_cityMatrices;
out vec4 outColor;
void main() {
  outColor = texelFetch(u_cityMatrices, ivec2(0, 0), 0);
}
