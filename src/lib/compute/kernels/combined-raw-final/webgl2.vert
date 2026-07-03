precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_cityMatrices;
uniform sampler2D u_roadAlphaRadians;
uniform vec4 u_uniforms;
uniform vec4 u_projection;
uniform vec4 u_projection_settings_start_a;
uniform vec4 u_projection_settings_start_b;
uniform vec4 u_projection_settings_end_a;
uniform vec4 u_projection_settings_end_b;

out vec4 outGeometry;
out vec2 outRimUv;

const float TWO_PI = 6.283185307179586;
const float ECEF_TO_APP_SCALE = 3.092569184552592e-7;

mat4 readCityMatrix(int cityIndex) {
	int base = cityIndex * 4;
	return mat4(
		texelFetch(u_cityMatrices, ivec2(base, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 1, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 2, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 3, 0), 0)
	);
}

vec2 ecefToUv(float x, float y, float z) {
	float radius = sqrt(x * x + y * y + z * z);
	if (radius <= 0.0) {
		return vec2(0.5, 0.5);
	}
	float longitude = atan(-y, x);
	float latitude = asin(clamp(z / radius, -1.0, 1.0));
	return vec2(longitude / TWO_PI + 0.5, latitude / 3.141592653589793 + 0.5);
}

void main() {
	int vertexIndex = gl_VertexID;
	int cityCount = int(u_uniforms.y);
	int azimuthSampleCount = int(u_uniforms.z);
	float coneLengthMeters = u_uniforms.w;
	int totalRays = cityCount * azimuthSampleCount;

	if (vertexIndex >= totalRays) {
		gl_PointSize = 1.0;
		return;
	}

	int cityIndex = vertexIndex / azimuthSampleCount;
	int sampleIndex = vertexIndex % azimuthSampleCount;

	if (cityIndex >= cityCount || sampleIndex >= azimuthSampleCount) {
		gl_PointSize = 1.0;
		return;
	}

	float azimuthRadians = (float(sampleIndex) * TWO_PI) / float(azimuthSampleCount);
	float alphaRadians = texelFetch(u_roadAlphaRadians, ivec2(cityIndex, 0), 0).r;

	float horizontalLength = coneLengthMeters * cos(alphaRadians);
	vec4 nedDirection = vec4(
		horizontalLength * cos(azimuthRadians),
		horizontalLength * sin(azimuthRadians),
		coneLengthMeters * sin(alphaRadians),
		1.0
	);

	mat4 matrix = readCityMatrix(cityIndex);
	vec4 rimEcef = matrix * nedDirection;
	vec4 scaled = rimEcef * ECEF_TO_APP_SCALE;

	outGeometry = vec4(scaled.xyz, 1.0);

	vec2 rimUv = ecefToUv(scaled.x, scaled.y, scaled.z);
	outRimUv = rimUv;
	gl_PointSize = 1.0;
}
