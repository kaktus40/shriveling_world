#version 300 es
precision highp float;

// country-projection WebGL2 RGBA32F fragment shader (REQ-GEN-022, stage 2)
// Covers all 7 PROJECTION_IDS: 0=globe, 1=equirectangular, 2=mercator, 3=winkel,
// 4=eckert, 5=vanDerGrinten, 6=conicEquidistant.

uniform sampler2D u_countryExtrudedLonLat;
uniform int u_startMode;
uniform int u_endMode;
uniform float u_blendT;
uniform float u_earthRadius;

out vec4 outVertex;

const float PI = 3.141592653589793;
const float HALF_PI = 1.5707963267948966;
const float ECKERT_CONST = 2.267508027238226;
const float ECKERT_DELTA_CONST = 2.5707963267948966;

vec3 projectPoint(float lon, float lat, float h, int mode, float R) {
  if (mode == 1) {
    return vec3(R * lon, R * lat, h);
  }
  if (mode == 2) {
    float clampedLat = clamp(lat, -1.4835, 1.4835);
    return vec3(R * lon, R * log(tan(0.7853981633974483 + clampedLat * 0.5)), h);
  }
  if (mode == 3) {
    float cosPhi = cos(lat);
    float sinPhi = sin(lat);
    float alpha = acos(clamp(cosPhi * cos(lon * 0.5), -1.0, 1.0));
    float sincAlpha = abs(alpha) < 1e-7 ? 1.0 : sin(alpha) / alpha;
    float x = (lon + (2.0 * cosPhi * sin(lon * 0.5)) / sincAlpha) * R * 0.5;
    float y = (lat + sinPhi / sincAlpha) * R * 0.5;
    return vec3(x, y, h);
  }
  if (mode == 4) {
    float theta = lat;
    for (int i = 0; i < 20; i += 1) {
      float denom = 1.0 + cos(theta);
      if (abs(denom) < 1e-7) {
        break;
      }
      theta -= (theta + sin(theta) - ECKERT_DELTA_CONST * sin(lat)) / denom;
    }
    return vec3(
      (lon * (1.0 + cos(theta)) * R) / ECKERT_CONST,
      (2.0 * theta * R) / ECKERT_CONST,
      h
    );
  }
  if (mode == 5) {
    float absLat = abs(lat);
    float theta = asin(min(1.0, (2.0 * absLat) / PI));
    if (abs(lon) < 1e-6 || abs(theta - HALF_PI) < 1e-6) {
      return vec3(0.0, sign(lat) * PI * R * tan(theta * 0.5), h);
    }
    if (absLat < 1e-6) {
      return vec3(lon * R, 0.0, h);
    }
    float A = 0.5 * abs(PI / lon - lon / PI);
    float sinT = sin(theta);
    float cosT = cos(theta);
    float G = cosT / (sinT + cosT - 1.0);
    float P = G * (2.0 / sinT - 1.0);
    float AA = A * A;
    float PP = P * P;
    float Q = AA + G;
    float denom = PP + AA;
    float b = A * (G - PP);
    float xTerm = max(0.0, b * b - denom * (G * G - PP));
    float yTerm = max(0.0, (AA + 1.0) * denom - Q * Q);
    float x = (sign(lon) * PI * R * (b + sqrt(xTerm))) / denom;
    float y = (sign(lat) * PI * R * abs(P * Q - A * sqrt(yTerm))) / denom;
    return vec3(x, y, h);
  }
  if (mode == 6) {
    float p1 = PI / 6.0;
    float p2 = PI / 3.0;
    float n = (cos(p1) - cos(p2)) / (p2 - p1);
    float G = cos(p1) / n + p1;
    float rho0 = G;
    float theta = n * lon;
    float rho = G - lat;
    return vec3(rho * sin(theta) * R, (rho0 - rho * cos(theta)) * R, h);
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
