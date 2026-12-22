#version 300 es
precision highp float;
uniform sampler2D u_rawConeRimEcef;
out vec4 outColor;
void main() {
  outColor = texelFetch(u_rawConeRimEcef, ivec2(gl_FragCoord.xy), 0);
}
