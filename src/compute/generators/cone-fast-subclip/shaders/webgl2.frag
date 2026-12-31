#version 300 es
precision highp float;
precision highp isampler2D;

uniform sampler2D u_cityMatrices;
uniform sampler2D u_coneFinalEcef;
uniform isampler2D u_knnSelectedBySector;
uniform int u_cityCount;
uniform int u_azimuthCount;
uniform int u_neighborLimit;

out vec4 outColor;

const float INF_F32 = 1.0e+38;
const float TWO_PI = 6.28318530717958647692;
const float EPS = 1e-6;
const float BARY_EPS = 1e-5;

float normalizeAz2Pi(float az) {
  float m = mod(az, TWO_PI);
  if (m < 0.0) m += TWO_PI;
  if (m >= TWO_PI) m = 0.0;
  return m;
}

float mollerTrumbore(vec3 o, vec3 d, vec3 v0, vec3 v1, vec3 v2) {
  vec3 e1 = v1 - v0;
  vec3 e2 = v2 - v0;
  vec3 p = cross(d, e2);
  float det = dot(e1, p);
  if (abs(det) <= EPS) return INF_F32;
  float invDet = 1.0 / det;
  vec3 tVec = o - v0;
  float u = dot(tVec, p) * invDet;
  if (u < -BARY_EPS || u > 1.0 + BARY_EPS) return INF_F32;
  vec3 q = cross(tVec, e1);
  float v = dot(d, q) * invDet;
  if (v < -BARY_EPS || u + v > 1.0 + BARY_EPS) return INF_F32;
  float t = dot(e2, q) * invDet;
  return t > 1e-3 ? t : INF_F32;
}

void main() {
  int r = int(gl_FragCoord.x);
  int c = int(gl_FragCoord.y);
  vec3 o = texelFetch(u_cityMatrices, ivec2(3, c), 0).xyz;
  vec4 rim = texelFetch(u_coneFinalEcef, ivec2(r, c), 0);
  float selfAlpha = rim.w;
  vec3 dRaw = rim.xyz - o;
  float tRim = length(dRaw);
  if (tRim <= 1e-3) {
    outColor = rim;
    return;
  }
  vec3 d = dRaw / tRim;
  float bestT = tRim;

  for (int k = 0; k < u_neighborLimit; k += 1) {
    int nb = texelFetch(u_knnSelectedBySector, ivec2(k, c), 0).r;
    if (nb < 0 || nb >= u_cityCount || nb == c) continue;
    float nbAlpha = texelFetch(u_coneFinalEcef, ivec2(0, nb), 0).w;
    if (nbAlpha <= selfAlpha + 1e-4) continue;

    vec3 nbN = texelFetch(u_cityMatrices, ivec2(0, nb), 0).xyz;
    vec3 nbE = texelFetch(u_cityMatrices, ivec2(1, nb), 0).xyz;
    vec3 nbD = texelFetch(u_cityMatrices, ivec2(2, nb), 0).xyz;
    vec3 v0 = texelFetch(u_cityMatrices, ivec2(3, nb), 0).xyz;

    vec3 w = rim.xyz - v0;
    float wN = dot(w, nbN);
    float wE = dot(w, nbE);
    float wD = dot(w, nbD);
    float horizDist = length(vec2(wN, wE));
    if (horizDist <= 1e-3) continue;

    float phi = normalizeAz2Pi(atan(wE, wN));
    float fFloat = (phi * float(u_azimuthCount)) / TWO_PI;
    int f0 = int(floor(fFloat)) % u_azimuthCount;
    int f1 = (f0 + 1) % u_azimuthCount;
    float frac = fFloat - floor(fFloat);

    vec3 r0 = texelFetch(u_coneFinalEcef, ivec2(f0, nb), 0).xyz - v0;
    vec3 r1 = texelFetch(u_coneFinalEcef, ivec2(f1, nb), 0).xyz - v0;
    float r0H = length(vec2(dot(r0, nbN), dot(r0, nbE)));
    float r1H = length(vec2(dot(r1, nbN), dot(r1, nbE)));
    float rimRadiusNb = mix(r0H, r1H, frac);
    if (horizDist > rimRadiusNb * 1.001) continue;

    float coneDepthNb = horizDist * tan(min(1.569, nbAlpha));
    if (wD <= coneDepthNb + 1.0) continue;

    vec3 oRel = o - v0;
    float oN = dot(oRel, nbN);
    float oE = dot(oRel, nbE);
    float dN = dot(d, nbN);
    float dE = dot(d, nbE);
    float lMax = rimRadiusNb * 1.05;
    float a2 = dN * dN + dE * dE;
    float b2 = 2.0 * (oN * dN + oE * dE);
    float c2 = oN * oN + oE * oE - lMax * lMax;
    float tEnter = 0.0;
    float tExit = tRim;
    if (a2 > 1e-12) {
      float disc = b2 * b2 - 4.0 * a2 * c2;
      if (disc < 0.0) continue;
      float sqrtD = sqrt(disc);
      tEnter = max(0.0, (-b2 - sqrtD) / (2.0 * a2));
      tExit = min(tRim, (-b2 + sqrtD) / (2.0 * a2));
      if (tExit < tEnter) continue;
    }
    float aN = oN + tEnter * dN;
    float aE = oE + tEnter * dE;
    float bN = oN + tExit * dN;
    float bE = oE + tExit * dE;
    int fA = int(floor((normalizeAz2Pi(atan(aE, aN)) * float(u_azimuthCount)) / TWO_PI)) % u_azimuthCount;
    int fB = int(floor((normalizeAz2Pi(atan(bE, bN)) * float(u_azimuthCount)) / TWO_PI)) % u_azimuthCount;
    float cross2d = aN * bE - aE * bN;
    int startF = 0;
    int span = 0;
    if (cross2d >= 0.0) {
      startF = (fA - 1 + u_azimuthCount) % u_azimuthCount;
      span = min(u_azimuthCount, ((fB - fA + u_azimuthCount) % u_azimuthCount) + 3);
    } else {
      startF = (fB - 1 + u_azimuthCount) % u_azimuthCount;
      span = min(u_azimuthCount, ((fA - fB + u_azimuthCount) % u_azimuthCount) + 3);
    }

    for (int step = 0; step < span; step += 1) {
      int f = (startF + step) % u_azimuthCount;
      vec3 v1 = texelFetch(u_coneFinalEcef, ivec2(f, nb), 0).xyz;
      vec3 v2 = texelFetch(u_coneFinalEcef, ivec2((f + 1) % u_azimuthCount, nb), 0).xyz;
      float t = mollerTrumbore(o, d, v0, v1, v2);
      if (t < bestT) bestT = t;
    }
  }

  outColor = vec4(o + bestT * d, selfAlpha);
}
