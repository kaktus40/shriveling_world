#version 300 es
precision highp float;
precision highp isampler2D;

// Piste B WebGL2 fragment kernel for cone-flat-junction-dual-ring (REQ-GEN-031).
uniform sampler2D u_cityMatrices;
uniform sampler2D u_rawConeRimEcef; // .xyz = rim, .w = coneAlpha
uniform isampler2D u_knnSelectedBySector;
uniform int u_cityCount;
uniform int u_azimuthCount;
uniform int u_neighborLimit;

layout(location = 0) out vec4 outMidRing;
layout(location = 1) out vec4 outOuterRing;

const float TWO_PI = 6.28318530717958647692;
const float HALF_PI = 1.57079632679489661923;
const float EARTH_R = 6371000.0;
const float FLAT_EPS = 1e-4;

void main() {
  int r = int(gl_FragCoord.x);
  int c = int(gl_FragCoord.y);
  vec4 rimSample = texelFetch(u_rawConeRimEcef, ivec2(r, c), 0);
  vec3 rim = rimSample.xyz;
  float alpha = rimSample.w;
  vec3 cPos = texelFetch(u_cityMatrices, ivec2(3, c), 0).xyz;
  float selfAlpha = texelFetch(u_rawConeRimEcef, ivec2(0, c), 0).w;

  if (selfAlpha <= FLAT_EPS) {
    outMidRing = vec4(0.5 * (cPos + rim), 1.0);
    outOuterRing = vec4(rim, 1.0);
    return;
  }

  vec3 u = normalize(cPos);
  vec3 cN = texelFetch(u_cityMatrices, ivec2(0, c), 0).xyz;
  vec3 cE = texelFetch(u_cityMatrices, ivec2(1, c), 0).xyz;
  vec3 d = rim - cPos;
  float rayLen = max(1.0, length(d));
  float theta = (float(r) * TWO_PI) / float(u_azimuthCount);
  float cosA = max(1e-3, cos(alpha));

  float bestWeight = 0.0;
  float bestValleyFrac = 1.0;
  float bestMidDist = rayLen;

  for (int k = 0; k < u_neighborLimit; k += 1) {
    int nb = texelFetch(u_knnSelectedBySector, ivec2(k, c), 0).r;
    if (nb < 0 || nb >= u_cityCount || nb == c) continue;
    if (texelFetch(u_rawConeRimEcef, ivec2(0, nb), 0).w > FLAT_EPS) continue;
    vec3 v = normalize(texelFetch(u_cityMatrices, ivec2(3, nb), 0).xyz);
    float dt = clamp(dot(u, v), -1.0, 1.0);
    float psi = acos(dt);
    if (psi <= 1e-6) continue;
    vec3 tVec = v - dt * u;
    float phi = atan(dot(tVec, cE), dot(tVec, cN));
    float dPhi = atan(sin(theta - phi), cos(theta - phi));
    if (abs(dPhi) >= HALF_PI) continue;
    float w = cos(dPhi) * cos(dPhi);
    float distM = EARTH_R * psi;
    float valleyLen = (distM * 0.25) / cosA;
    if (valleyLen < rayLen && w > bestWeight) {
      bestWeight = w;
      bestValleyFrac = 1.0 - w * (1.0 - valleyLen / rayLen);
      bestMidDist = distM * 0.5;
    }
  }

  if (bestWeight > FLAT_EPS) {
    vec3 valley = cPos + d * bestValleyFrac;
    vec3 dirH = cN * cos(theta) + cE * sin(theta);
    float psiMid = bestMidDist / EARTH_R;
    vec3 ridge = (u * cos(psiMid) + dirH * sin(psiMid)) * EARTH_R;
    outMidRing = vec4(valley, 1.0);
    outOuterRing = vec4(mix(valley, ridge, bestWeight), 1.0);
  } else {
    outMidRing = vec4(0.5 * (cPos + rim), 1.0);
    outOuterRing = vec4(rim, 1.0);
  }
}
