#version 300 es
precision highp float;
uniform sampler2D u_cityMatrices;
out vec4 outColor;
void main() {
  outColor = texelFetch(u_cityMatrices, ivec2(0, 0), 0);
}
