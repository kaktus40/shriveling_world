precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_cityMatrices;
uniform sampler2D u_city_dict;
uniform sampler2D u_city_links;
uniform vec4 u_uniforms;
uniform vec4 u_alphaParams;

out vec4 outRimEcef;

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

float interpolateAlpha(int cityIndex, float azimuth, float roadAlpha, float attenuation) {
	vec2 range = texelFetch(u_city_dict, ivec2(cityIndex, 0), 0).rg;
	int first = int(range.r);
	int last = int(range.g);

	if (first < 0 || last < first) return roadAlpha;

	float infAzimuth = azimuth - TWO_PI;
	float infAlpha = roadAlpha;
	float supAzimuth = azimuth + TWO_PI;
	float supAlpha = roadAlpha;
	float deltaInf = TWO_PI;
	float deltaSup = TWO_PI;

	for (int i = first; i <= last; i++) {
		vec2 link = texelFetch(u_city_links, ivec2(i, 0), 0).rg;
		float linkAzimuth = link.x;
		float linkAlpha = link.y;

		float infDistance = mod(azimuth - linkAzimuth, TWO_PI);
		if (infDistance < deltaInf) {
			deltaInf = infDistance;
			infAzimuth = azimuth - infDistance;
			infAlpha = linkAlpha;
		}
		float supDistance = mod(linkAzimuth - azimuth, TWO_PI);
		if (supDistance < deltaSup) {
			deltaSup = supDistance;
			supAzimuth = azimuth + supDistance;
			supAlpha = linkAlpha;
		}
	}

	if (deltaInf > attenuation) {
		infAzimuth = azimuth - attenuation;
		infAlpha = roadAlpha;
	}
	if (deltaSup > attenuation) {
		supAzimuth = azimuth + attenuation;
		supAlpha = roadAlpha;
	}

	float t = (azimuth - infAzimuth) / (supAzimuth - infAzimuth);
	t = clamp(t, 0.0, 1.0);
	t = t * t * (3.0 - 2.0 * t);
	return infAlpha + t * (supAlpha - infAlpha);
}

void main() {
	int vertexIndex = gl_VertexID;
	int totalRays = int(u_uniforms.x);
	if (vertexIndex >= totalRays) {
		gl_Position = vec4(0.0);
		gl_PointSize = 1.0;
		return;
	}

	int azimuthSampleCount = int(u_uniforms.z);
	int cityIndex = vertexIndex / azimuthSampleCount;
	int sampleIndex = vertexIndex % azimuthSampleCount;

	float azimuthRadians = (float(sampleIndex) * TWO_PI) / float(azimuthSampleCount);
	float coneLengthMeters = u_uniforms.w;
	float roadAlpha = u_alphaParams.x;
	float attenuationRadians = u_alphaParams.y;

	float alphaRadians = interpolateAlpha(cityIndex, azimuthRadians, roadAlpha, attenuationRadians);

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
	gl_Position = vec4(0.0);
	gl_PointSize = 1.0;
}
