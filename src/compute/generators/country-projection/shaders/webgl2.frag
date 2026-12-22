#version 300 es
precision highp float;

// country-projection WebGL2 RGBA32F fragment shader (REQ-GEN-022, stage 2)

uniform sampler2D u_countryExtrudedLonLat;
uniform int u_startMode;
uniform int u_endMode;
uniform float u_blendT;
uniform float u_earthRadius;

out vec4 outVertex;

vec3 projectPoint(float lon, float lat, float h, int mode, float R) {
  if (mode == 1) {
    return vec3(R * lon, R * lat, h);
  }
  float r = R + h;
  float cosLat = cos(lat);
  return vec3(r * cosLat * cos(lon), r * cosLat * sin(lon), r * sin(lat));
}

void main() {
  ivec2 coord = ivec2(gl_FragCoord.xy);
  vec4 v = texelFetch(u_countryExtrudedLonLat, coord, 0);
  vec3 s = projectPoint(v.x, v.y, v.z, u_startMode, u_earthRadius);
  vec3 p = s;
  if (u_blendT > 0.0 && u_startMode != u_endMode) {
    vec3 e = projectPoint(v.x, v.y, v.z, u_endMode, u_earthRadius);
    p = mix(s, e, u_blendT);
  }
  outVertex = vec4(p, 1.0);
}
