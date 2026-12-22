#version 300 es
precision highp float;
uniform sampler2D u_coneFinalEcef;
out vec4 outColor;
void main() {
  outColor = texelFetch(u_coneFinalEcef, ivec2(gl_FragCoord.xy), 0);
}
