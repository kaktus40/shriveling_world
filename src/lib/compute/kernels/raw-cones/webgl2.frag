precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;

#define TWO_PI 6.283185307179586

uniform sampler2D u_cityMatrices;
uniform sampler2D u_cityLinks;
uniform usampler2D u_cityPrevLinkIndexBySample;
uniform usampler2D u_cityNextLinkIndexBySample;
uniform vec4 u_uniforms;
uniform vec4 u_coneParams;

out vec4 outRawRimEcef;

vec3 readCitySummit(int cityIndex) {
	int base = cityIndex * 4;
	return texelFetch(u_cityMatrices, ivec2(base + 3, 0), 0).xyz;
}

float readCityLinkAzimuth(int linkIndex) {
	return texelFetch(u_cityLinks, ivec2(linkIndex * 2, 0), 0).r;
}

uint readCityPrevLinkIndex(int cityIndex, int sampleIndex) {
	return texelFetch(u_cityPrevLinkIndexBySample, ivec2(sampleIndex, cityIndex), 0).r;
}

uint readCityNextLinkIndex(int cityIndex, int sampleIndex) {
	return texelFetch(u_cityNextLinkIndexBySample, ivec2(sampleIndex, cityIndex), 0).r;
}

float positiveMod(float value, float modulus) {
	float r = mod(value, modulus);
	if (r < 0.0) {
		r += modulus;
	}
	return r;
}

float smoothstep01(float t) {
	return t * t * (3.0 - 2.0 * t);
}

float getRawConeAzimuthRadians(int sampleIndex, int azimuthSampleCount) {
	return float(sampleIndex) * TWO_PI / float(azimuthSampleCount);
}

vec3 buildRawConeLocalNedDirection(float azimuthRadians, float alphaRadians, float coneLengthMeters) {
	float horizontalLength = coneLengthMeters * cos(alphaRadians);
	return vec3(
		horizontalLength * cos(azimuthRadians),
		horizontalLength * sin(azimuthRadians),
		coneLengthMeters * sin(alphaRadians)
	);
}

float selectConeAlpha(int cityIndex, int sampleIndex, float azimuthRadians, float roadAlpha, float attenuationRadians) {
	uint prevLinkIndex = readCityPrevLinkIndex(cityIndex, sampleIndex);
	uint nextLinkIndex = readCityNextLinkIndex(cityIndex, sampleIndex);
	if (prevLinkIndex == 0xffffffffu || nextLinkIndex == 0xffffffffu) {
		return roadAlpha;
	}

float prevLink = readCityLinkAzimuth(int(prevLinkIndex));
float nextLink = readCityLinkAzimuth(int(nextLinkIndex));

	float infAzimuth = azimuthRadians - TWO_PI;
float infAlpha = roadAlpha;
	float supAzimuth = azimuthRadians + TWO_PI;
float supAlpha = roadAlpha;
	float deltaInf = TWO_PI;
	float deltaSup = TWO_PI;

  float prevDistance = positiveMod(azimuthRadians - prevLink, TWO_PI);
	if (prevDistance < deltaInf) {
		deltaInf = prevDistance;
		infAzimuth = azimuthRadians - prevDistance;
        infAlpha = roadAlpha;
	}
  float nextDistance = positiveMod(nextLink - azimuthRadians, TWO_PI);
	if (nextDistance < deltaSup) {
		deltaSup = nextDistance;
		supAzimuth = azimuthRadians + nextDistance;
        supAlpha = roadAlpha;
	}

	if (deltaInf > attenuationRadians) {
		infAzimuth = azimuthRadians - attenuationRadians;
		infAlpha = roadAlpha;
	}
	if (deltaSup > attenuationRadians) {
		supAzimuth = azimuthRadians + attenuationRadians;
		supAlpha = roadAlpha;
	}

	float t = clamp((azimuthRadians - infAzimuth) / max(supAzimuth - infAzimuth, 1e-6), 0.0, 1.0);
	return infAlpha + smoothstep01(t) * (supAlpha - infAlpha);
}

void main() {
	int totalRays = int(u_uniforms.x);
	int cityCount = int(u_uniforms.y);
	int azimuthSampleCount = int(u_uniforms.z);
	float roadAlpha = u_uniforms.w;
	float coneLengthMeters = u_coneParams.x;
	float attenuationRadians = u_coneParams.y;
	int texWidth = int(u_coneParams.z);
	int texHeight = int(u_coneParams.w);

	int x = int(gl_FragCoord.x);
	int y = int(gl_FragCoord.y);
	if (x < 0 || y < 0 || x >= texWidth || y >= texHeight) {
		discard;
	}
	int rayIndex = y * texWidth + x;
	if (rayIndex >= totalRays) {
		discard;
	}

	int cityIndex = rayIndex / azimuthSampleCount;
	int sampleIndex = rayIndex % azimuthSampleCount;
	if (cityIndex >= cityCount || sampleIndex >= azimuthSampleCount) {
		discard;
	}

	float azimuthRadians = getRawConeAzimuthRadians(sampleIndex, azimuthSampleCount);
	float alphaRadians = selectConeAlpha(cityIndex, sampleIndex, azimuthRadians, roadAlpha, attenuationRadians);
	vec3 local = buildRawConeLocalNedDirection(azimuthRadians, alphaRadians, coneLengthMeters);
	vec3 summit = readCitySummit(cityIndex);
	int matrixBase = cityIndex * 4;
	vec3 cityMatrixNorth = texelFetch(u_cityMatrices, ivec2(matrixBase + 0, 0), 0).xyz;
	vec3 cityMatrixEast = texelFetch(u_cityMatrices, ivec2(matrixBase + 1, 0), 0).xyz;
	vec3 cityMatrixDown = texelFetch(u_cityMatrices, ivec2(matrixBase + 2, 0), 0).xyz;
	vec3 rawRim = cityMatrixNorth * local.x + cityMatrixEast * local.y + cityMatrixDown * local.z + summit;

	outRawRimEcef = vec4(rawRim, 1.0);
}
