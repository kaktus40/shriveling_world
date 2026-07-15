// Combined raw+final cone shader — WebGL2 transform feedback (T3)
// Consumes rawRimEcef + tPays + tCones, applies restriction,
// projects via project_display_from_ecef (prepended from shared/projection/webgl2.glsl),
// and outputs positions + per-ray rim UVs.

precision highp float;
precision highp int;
precision highp sampler2D;

#define TWO_PI 6.283185307179586

layout(location = 0) in float a_tPays;
layout(location = 1) in float a_tCones;

uniform sampler2D u_cityMatrices;
uniform sampler2D u_rawRimEcef;
uniform vec2 u_rawRimTextureSize;
uniform vec4 u_uniforms;
uniform vec4 u_coneParams;
uniform vec4 u_projection;
uniform vec4 u_projection_settings_start_a;
uniform vec4 u_projection_settings_start_b;
uniform vec4 u_projection_settings_end_a;
uniform vec4 u_projection_settings_end_b;

out vec4 outGeometry;
out vec2 outRimUv;

vec3 readCitySummit(int cityIndex) {
	int base = cityIndex * 4;
	return texelFetch(u_cityMatrices, ivec2(base + 3, 0), 0).xyz;
}

vec3 readRawRim(int rimIndex) {
	int texWidth = int(u_rawRimTextureSize.x);
	int row = rimIndex / texWidth;
	int col = rimIndex % texWidth;
	return texelFetch(u_rawRimEcef, ivec2(col, row), 0).xyz;
}

vec2 ecefToUv(float x, float y, float z) {
	float radius = sqrt(x * x + y * y + z * z);
	if (radius <= 0.0) {
		return vec2(0.5, 0.5);
	}
	float longitude = atan(-y, x);
	float latitude = asin(clamp(z / radius, -1.0, 1.0));
	return vec2(longitude / TWO_PI + 0.5, latitude / PI + 0.5);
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

	float userScale = u_coneParams.y;
	float earthRadius = u_coneParams.z;

	vec3 rawRim = readRawRim(vertexIndex);
	vec3 summit = readCitySummit(cityIndex);
	vec3 direction = normalize(rawRim - summit);
	float tRaw = length(rawRim - summit);

	float tPaysRay = a_tPays;
	float tConesRay = a_tCones;

	float tEffectif = tRaw;
	if (restrictionMode == 1) {
		tEffectif = min(tRaw, tConesRay);
	} else if (restrictionMode == 2) {
		tEffectif = min(tRaw, tPaysRay);
	} else if (restrictionMode == 3) {
		tEffectif = min(tRaw, min(tPaysRay, tConesRay));
	}

	vec3 finalRim = summit + direction * tEffectif;

	float globeRadius = u_projection.w;
	int projInit = int(u_projection.x);
	int projEnd = int(u_projection.y);
	float percent = u_projection.z;

	vec3 refStart = u_projection_settings_start_a.xyz;
	float sp1Start = u_projection_settings_start_a.w;
	float sp2Start = u_projection_settings_start_b.x;
	float zzStart = u_projection_settings_start_b.y;

	vec3 refEnd = u_projection_settings_end_a.xyz;
	float sp1End = u_projection_settings_end_a.w;
	float sp2End = u_projection_settings_end_b.x;
	float zzEnd = u_projection_settings_end_b.y;

	vec3 projected = project_display_from_ecef(
		finalRim, globeRadius, earthRadius,
		refStart, sp1Start, sp2Start, zzStart,
		refEnd, sp1End, sp2End, zzEnd,
		projInit, projEnd, percent
	);

	vec3 scaled = projected * userScale;
	outGeometry = vec4(scaled, 1.0);

	vec2 rimUv = ecefToUv(finalRim.x, finalRim.y, finalRim.z);
	outRimUv = rimUv;
	gl_Position = vec4(0.0);
	gl_PointSize = 1.0;
}
