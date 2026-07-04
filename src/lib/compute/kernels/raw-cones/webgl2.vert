precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_cityMatrices;
uniform sampler2D u_cityLinkAzimuths;
uniform sampler2D u_cityLinkAlphas;
uniform sampler2D u_cityLinkRanges;
uniform sampler2D u_cityBaseAlphas;
uniform vec4 u_uniforms;
uniform vec4 u_alphaParams;

out vec4 outRimEcef;

const float PI = 3.141592653589793;
const float TWO_PI = 6.283185307179586;

mat4 readCityMatrix(int cityIndex) {
	int base = cityIndex * 4;
	return mat4(
		texelFetch(u_cityMatrices, ivec2(base, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 1, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 2, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 3, 0), 0)
	);
}

float wrapAzimuth(float a) {
	if (a < 0.0) return a + TWO_PI;
	if (a >= TWO_PI) return a - TWO_PI;
	return a;
}

float angularDistance(float a, float b) {
	float d = abs(a - b);
	return min(d, TWO_PI - d);
}

float interpolateAlpha(int cityIndex, float azimuth, float attenuation) {
	float roadAlpha = texelFetch(u_cityBaseAlphas, ivec2(cityIndex, 0), 0).r;
	vec2 range = texelFetch(u_cityLinkRanges, ivec2(cityIndex, 0), 0).rg;
	int offset = int(range.r);
	int count = int(range.g);

	if (count == 0) return roadAlpha;

	float infAzimuth = -TWO_PI;
	float infAlpha = roadAlpha;
	float supAzimuth = TWO_PI;
	float supAlpha = roadAlpha;
	bool hasInf = false;
	bool hasSup = false;

	for (int i = 0; i < count; i++) {
		float linkAzimuth = wrapAzimuth(texelFetch(u_cityLinkAzimuths, ivec2(offset + i, 0), 0).r);
		float linkAlpha = texelFetch(u_cityLinkAlphas, ivec2(offset + i, 0), 0).r;

		float rawDiff = azimuth - linkAzimuth;
		float diffPlus = rawDiff;
		if (diffPlus > PI) diffPlus -= TWO_PI;
		if (diffPlus < -PI) diffPlus += TWO_PI;

		if (diffPlus <= 0.0) {
			float dist = angularDistance(azimuth, linkAzimuth);
			if (!hasInf || dist < angularDistance(azimuth, infAzimuth)) {
				infAzimuth = linkAzimuth;
				infAlpha = linkAlpha;
				hasInf = true;
			}
		}
		if (diffPlus >= 0.0) {
			float dist = angularDistance(azimuth, linkAzimuth);
			if (!hasSup || dist < angularDistance(azimuth, supAzimuth)) {
				supAzimuth = linkAzimuth;
				supAlpha = linkAlpha;
				hasSup = true;
			}
		}
	}

	if (hasInf && angularDistance(azimuth, infAzimuth) > attenuation) {
		infAzimuth = azimuth - attenuation;
		infAlpha = roadAlpha;
	}
	if (hasSup && angularDistance(azimuth, supAzimuth) > attenuation) {
		supAzimuth = azimuth + attenuation;
		supAlpha = roadAlpha;
	}

	if (!hasInf && hasSup) {
		infAzimuth = supAzimuth - TWO_PI;
		infAlpha = roadAlpha;
	}
	if (hasInf && !hasSup) {
		supAzimuth = infAzimuth + TWO_PI;
		supAlpha = roadAlpha;
	}
	if (!hasInf && !hasSup) return roadAlpha;

	float t = (azimuth - infAzimuth) / (supAzimuth - infAzimuth);
	t = clamp(t, 0.0, 1.0);
	t = t * t * (3.0 - 2.0 * t);
	return infAlpha + t * (supAlpha - infAlpha);
}

void main() {
	int vertexIndex = gl_VertexID;
	int totalRays = int(u_uniforms.x);
	if (vertexIndex >= totalRays) {
		gl_PointSize = 1.0;
		return;
	}

	int azimuthSampleCount = int(u_uniforms.z);
	int cityIndex = vertexIndex / azimuthSampleCount;
	int sampleIndex = vertexIndex % azimuthSampleCount;

	float azimuthRadians = (float(sampleIndex) * TWO_PI) / float(azimuthSampleCount);
	float coneLengthMeters = u_uniforms.w;
	float attenuationRadians = u_alphaParams.y;

	float alphaRadians = interpolateAlpha(cityIndex, azimuthRadians, attenuationRadians);

	float horizontalLength = coneLengthMeters * cos(alphaRadians);
	vec4 nedDirection = vec4(
		horizontalLength * cos(azimuthRadians),
		horizontalLength * sin(azimuthRadians),
		coneLengthMeters * sin(alphaRadians),
		1.0
	);

	mat4 matrix = readCityMatrix(cityIndex);
	vec4 rimEcef = matrix * nedDirection;

	outRimEcef = rimEcef;
	gl_PointSize = 1.0;
}