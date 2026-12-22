#version 300 es
precision highp float;

// Tiled render-to-texture pass for cone-length-knn-base (REQ-GEN-008):
// `u_cityMatrices` stores 4 RGBA32F texels per city (columns 0..3 of NED->ECEF).
// Pixel (dest, localOrigin) outputs vec4(theta, float(sector), validFlag, azNorm01).
uniform sampler2D u_cityMatrices;
uniform int u_cityCount;
uniform int u_tileStart;
uniform int u_maxSectors;

out vec4 outColor;

const float TWO_PI = 6.28318530717958647692;

float normalizeAz2Pi(float az) {
  float m = mod(az, TWO_PI);
  if (m < 0.0) {
    m += TWO_PI;
  }
  if (m >= TWO_PI) {
    m = 0.0;
  }
  return m;
}

void main() {
  int dest = int(gl_FragCoord.x);
  int localOrigin = int(gl_FragCoord.y);
  int origin = u_tileStart + localOrigin;

  if (origin >= u_cityCount || dest >= u_cityCount || dest == origin) {
    outColor = vec4(0.0, 0.0, 0.0, 0.0);
    return;
  }

  vec3 north = texelFetch(u_cityMatrices, ivec2(0, origin), 0).xyz;
  vec3 east = texelFetch(u_cityMatrices, ivec2(1, origin), 0).xyz;
  vec3 uO = normalize(texelFetch(u_cityMatrices, ivec2(3, origin), 0).xyz);
  vec3 uD = normalize(texelFetch(u_cityMatrices, ivec2(3, dest), 0).xyz);

  float d = clamp(dot(uO, uD), -1.0, 1.0);
  float theta = atan(length(cross(uO, uD)), d);

  vec3 t = uD - d * uO;
  float az = normalizeAz2Pi(atan(dot(east, t), dot(north, t)));
  float sector = min(float(u_maxSectors - 1), floor((az * float(u_maxSectors)) / TWO_PI));
  float azNorm01 = az / TWO_PI;

  outColor = vec4(theta, sector, 1.0, azNorm01);
}
