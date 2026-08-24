// Combined fused cone shader — WebGL2 transform feedback with 2D texture
// Reads the fused cones from a 2D RGBA32F texture (xyz = raw rim ECEF, w = tCone restriction),
// plus tPays attribute, applies restriction, projects via project_display_from_ecef,
// and outputs positions + per-ray rim UVs.

precision highp float;
precision highp int;
precision highp sampler2D;

#ifndef PI
#define PI 3.141592653589793
#endif
#ifndef TWO_PI
#define TWO_PI 6.283185307179586
#endif

layout(location = 0) in float a_tPays;

uniform sampler2D u_cityMatrices;
uniform sampler2D u_fusedCones;
uniform vec2 u_fusedConesTextureSize;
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
	return vec3(texelFetch(u_cityMatrices, ivec2(cityIndex, 3), 0).xyz);
}

vec4 readFused(int rayIndex) {
	int texWidth = int(u_fusedConesTextureSize.x);
	int col = rayIndex % texWidth;
	int row = rayIndex / texWidth;
	return texelFetch(u_fusedCones, ivec2(col, row), 0);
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

	vec4 fused = readFused(vertexIndex);
	vec3 rawRim = fused.xyz;
	vec3 summit = readCitySummit(cityIndex);
	vec3 direction = normalize(rawRim - summit);

	float tPaysRay = a_tPays;
	float tConesRay = fused.w;

	float tEffectif = u_coneParams.x;
	if (restrictionMode == 1) {
		tEffectif = min(tEffectif, tConesRay);
	} else if (restrictionMode == 2) {
		tEffectif = min(tEffectif, tPaysRay);
	} else if (restrictionMode == 3) {
		tEffectif = min(tEffectif, min(tPaysRay, tConesRay));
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