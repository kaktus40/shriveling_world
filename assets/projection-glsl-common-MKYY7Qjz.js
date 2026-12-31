var e={globe:0,equirectangular:1,mercator:2,winkel:3,eckert:4,vanDerGrinten:5,conicEquidistant:6},t=`
const float PI = 3.14159265358979323846;
const float ECKERT_CONST = 2.267508027238226;
const float ECKERT_DELTA_CONST = 2.5707963267948966;

vec2 dfTwoSum(float a, float b) {
  float s = a + b;
  float v = s - a;
  float e = (a - (s - v)) + (b - v);
  return vec2(s, e);
}

vec2 dfTwoProd(float a, float b) {
  float p = a * b;
  float ca = 4097.0 * a;
  float aHi = ca - (ca - a);
  float aLo = a - aHi;
  float cb = 4097.0 * b;
  float bHi = cb - (cb - b);
  float bLo = b - bHi;
  float e = ((aHi * bHi - p) + aHi * bLo + aLo * bHi) + aLo * bLo;
  return vec2(p, e);
}

vec2 dfSub(vec2 a, vec2 b) {
  vec2 s = dfTwoSum(a.x, -b.x);
  s.y += a.y - b.y;
  return dfTwoSum(s.x, s.y);
}

vec2 dfMul(vec2 a, vec2 b) {
  vec2 p = dfTwoProd(a.x, b.x);
  p.y += a.x * b.y + a.y * b.x;
  return dfTwoSum(p.x, p.y);
}

vec3 projectLonLatH(float lon, float lat, float h, int mode, float R) {
  if (mode == 1) {
    return vec3(R * lon, R * lat, h);
  }
  if (mode == 2) {
    float cLat = clamp(lat, -1.4835, 1.4835);
    return vec3(R * lon, R * log(tan(PI * 0.25 + cLat * 0.5)), h);
  }
  if (mode == 3) {
    float cosPhi = cos(lat);
    float sinPhi = sin(lat);
    float alpha = acos(clamp(cosPhi * cos(lon * 0.5), -1.0, 1.0));
    float sincA = abs(alpha) < 1e-7 ? 1.0 : sin(alpha) / alpha;
    float x = ((lon + (2.0 * cosPhi * sin(lon * 0.5)) / sincA) * R) * 0.5;
    float y = ((lat + sinPhi / sincA) * R) * 0.5;
    return vec3(x, y, h);
  }
  if (mode == 4) {
    float theta = lat;
    for (int i = 0; i < 20; i++) {
      float denom = 1.0 + cos(theta);
      if (abs(denom) < 1e-7) break;
      theta -= (theta + sin(theta) - ECKERT_DELTA_CONST * sin(lat)) / denom;
    }
    return vec3((lon * (1.0 + cos(theta)) * R) / ECKERT_CONST, (2.0 * theta * R) / ECKERT_CONST, h);
  }
  if (mode == 5) {
    float absLat = abs(lat);
    float theta = asin(min(1.0, (2.0 * absLat) / PI));
    if (abs(lon) < 1e-6 || abs(theta - PI * 0.5) < 1e-6) {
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
    float Q = A * A + G;
    float AA = A * A;
    float PP = P * P;
    float denom = PP + AA;
    float xTerm = max(0.0, pow(A * (G - PP), 2.0) - denom * (G * G - PP));
    float yTerm = max(0.0, (AA + 1.0) * denom - Q * Q);
    float x = (sign(lon) * PI * R * (A * (G - PP) + sqrt(xTerm))) / denom;
    float y = (sign(lat) * PI * R * abs(P * Q - A * sqrt(yTerm))) / denom;
    return vec3(x, y, h);
  }
  if (mode == 6) {
    // Emulated double-float (df64) arithmetic for smooth conicEquidistant
    float sp1 = PI / 6.0;
    float sp2 = PI / 3.0;
    float n = (cos(sp1) - cos(sp2)) / (sp2 - sp1);
    float G = cos(sp1) / n + sp1;
    vec2 rho0 = vec2(G, 0.0);
    float theta = n * lon;
    vec2 rho = dfSub(vec2(G, 0.0), vec2(lat, 0.0));
    float s = sin(theta);
    float c = cos(theta);
    vec2 rhoS = dfMul(rho, vec2(s, 0.0));
    vec2 rhoC = dfMul(rho, vec2(c, 0.0));
    vec2 dRho = dfSub(rho0, rhoC);
    vec2 xDf = dfMul(rhoS, vec2(R, 0.0));
    vec2 yDf = dfMul(dRho, vec2(R, 0.0));
    return vec3(xDf.x + xDf.y, yDf.x + yDf.y, h);
  }
  // mode == 0: globe (ECEF)
  float r = R + h;
  float cosLat = cos(lat);
  return vec3(r * cosLat * cos(lon), r * cosLat * sin(lon), r * sin(lat));
}

vec3 projectInput(vec3 p, int mode, float R, int isLonLat, float zCoeff) {
  if (mode == 0) {
    if (isLonLat == 1) {
      return projectLonLatH(p.x, p.y, p.z, 0, R);
    }
    return p;
  }
  if (isLonLat == 1) {
    return projectLonLatH(p.x, p.y, p.z * zCoeff, mode, R);
  }
  float r = length(p);
  if (r < 1.0) r = R;
  float lon = atan(p.y, p.x);
  float lat = asin(clamp(p.z / r, -1.0, 1.0));
  float h = (r - R) * zCoeff;
  return projectLonLatH(lon, lat, h, mode, R);
}

vec3 computeProjectedScenePos(
  vec3 p,
  int startMode,
  int endMode,
  float blendT,
  float R,
  int isLonLat,
  float zCoeff
) {
  vec3 s = projectInput(p, startMode, R, isLonLat, zCoeff);
  vec3 projected = s;
  if (blendT > 0.0 && startMode != endMode) {
    vec3 e = projectInput(p, endMode, R, isLonLat, zCoeff);
    projected = mix(s, e, blendT);
  }
  // ECEF (X, Y, Z) -> Y-up scene coordinates (X, Z, -Y)
  return vec3(projected.x, projected.z, -projected.y);
}
`,n=`
uniform vec3 u_color;
uniform int u_useVertexColor;
uniform sampler2D u_map;
uniform int u_hasMap;
uniform int u_enableLighting;
uniform float u_ambientIntensity;
uniform float u_lightIntensity;
uniform vec3 u_lightDir;
uniform float u_opacity;
uniform int u_maskUnderSaddle;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vWorldPos;
varying float vSaddleMask;

void main(void) {
  if (u_maskUnderSaddle == 1 && vSaddleMask > 0.5) {
    discard;
  }
  vec3 baseColor = u_hasMap == 1
    ? texture2D(u_map, vUv).rgb
    : (u_useVertexColor == 1 ? vColor : u_color);
  if (u_enableLighting == 1) {
    vec3 dx = dFdx(vWorldPos);
    vec3 dy = dFdy(vWorldPos);
    vec3 n = cross(dx, dy);
    float nLen = length(n);
    float diff = nLen > 1e-4 ? abs(dot(n / nLen, normalize(u_lightDir))) : 1.0;
    float shade = clamp(u_ambientIntensity + u_lightIntensity * diff, 0.0, 1.6);
    gl_FragColor = vec4(baseColor * shade, u_opacity);
  } else {
    gl_FragColor = vec4(baseColor, u_opacity);
  }
}
`;export{t as n,e as r,n as t};