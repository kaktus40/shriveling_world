precision highp float;
precision highp int;
precision highp sampler2D;

layout(location = 0) in float a_tCones;
layout(location = 1) in vec4 a_rawRimEcef;

uniform sampler2D u_cityMatrices;
uniform vec4 u_uniforms;
uniform vec4 u_projection;
uniform vec4 u_projection_settings_start_a;
uniform vec4 u_projection_settings_start_b;
uniform vec4 u_projection_settings_end_a;
uniform vec4 u_projection_settings_end_b;

out vec4 outGeometry;
out vec2 outRimUv;

const float ECEF_TO_APP_SCALE = 3.092569184552592e-7;

vec3 readCitySummit(int cityIndex) {
	int base = cityIndex * 4;
	return vec3(texelFetch(u_cityMatrices, ivec2(base + 3, 0), 0).xyz);
}

vec2 ecefToUv(float x, float y, float z) {
	float radius = sqrt(x * x + y * y + z * z);
	if (radius <= 0.0) {
		return vec2(0.5, 0.5);
	}
	float longitude = atan(-y, x);
	float latitude = asin(clamp(z / radius, -1.0, 1.0));
	return vec2(longitude / 6.283185307179586 + 0.5, latitude / 3.141592653589793 + 0.5);
}

void main() {
	int vertexIndex = gl_VertexID;
	int totalRays = int(u_uniforms.x);
	if (vertexIndex >= totalRays) {
		gl_Position = vec4(0.0);
		gl_PointSize = 1.0;
		return;
	}

	int cityCount = int(u_uniforms.y);
	int azimuthSampleCount = int(u_uniforms.z);
	int restrictionMode = int(u_uniforms.w);

	int cityIndex = vertexIndex / azimuthSampleCount;
	int sampleIndex = vertexIndex % azimuthSampleCount;

	if (cityIndex >= cityCount || sampleIndex >= azimuthSampleCount) {
		gl_Position = vec4(0.0);
		gl_PointSize = 1.0;
		return;
	}

	bool useRaw = restrictionMode == 0 || restrictionMode == 2;
	vec3 summit = readCitySummit(cityIndex);
	vec3 rawRim = a_rawRimEcef.xyz;
	vec3 rimEcef = useRaw ? rawRim : summit + normalize(rawRim - summit) * a_tCones;
	vec4 scaled = vec4(rimEcef * ECEF_TO_APP_SCALE, 1.0);

	outGeometry = vec4(scaled.xyz, 1.0);

	vec2 rimUv = ecefToUv(scaled.x, scaled.y, scaled.z);
	outRimUv = rimUv;
	gl_Position = vec4(0.0);
	gl_PointSize = 1.0;
}
