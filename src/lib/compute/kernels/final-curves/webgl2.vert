precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_curveControls;
uniform sampler2D u_speedRatio;
uniform vec4 u_uniforms;
uniform vec4 u_projection;
uniform vec4 u_projection_settings_start_a;
uniform vec4 u_projection_settings_start_b;
uniform vec4 u_projection_settings_end_a;
uniform vec4 u_projection_settings_end_b;

out vec4 outProjected;

vec3 readCurvePoint(int edgeIndex, int pointOffset) {
	return texelFetch(u_curveControls, ivec2(pointOffset, edgeIndex), 0).xyz;
}

vec3 cubicBezier(vec3 a, vec3 p, vec3 q, vec3 b, float t) {
	float u = 1.0 - t;
	return (u * u * u) * a + (3.0 * u * u * t) * p + (3.0 * u * t * t) * q + (t * t * t) * b;
}

void main() {
	int totalSamples = int(u_uniforms.x + 0.5);
	if (gl_VertexID >= totalSamples) {
		outProjected = vec4(0.0);
		gl_Position = vec4(0.0);
		return;
	}

	int curveCount = int(u_uniforms.y + 0.5);
	int pointsPerCurve = int(u_uniforms.z + 0.5);
	if (curveCount <= 0 || pointsPerCurve <= 0) {
		outProjected = vec4(0.0);
		gl_Position = vec4(0.0);
		return;
	}

	int edgeIndex = gl_VertexID / pointsPerCurve;
	int sampleIndex = gl_VertexID % pointsPerCurve;
	if (edgeIndex >= curveCount) {
		outProjected = vec4(0.0);
		gl_Position = vec4(0.0);
		return;
	}

	float t = pointsPerCurve > 1 ? float(sampleIndex) / float(pointsPerCurve - 1) : 0.0;
	float roadAlpha = u_uniforms.w;
	float roadFactor = clamp(roadAlpha / 1.57079632679, 0.0, 1.0);
	vec3 a = readCurvePoint(edgeIndex, 0);
	vec3 p = readCurvePoint(edgeIndex, 1);
	vec3 q = readCurvePoint(edgeIndex, 2);
	vec3 b = readCurvePoint(edgeIndex, 3);
	vec3 curve = cubicBezier(a, p, q, b, t);
	vec3 geographic = ecef_to_geographic(curve, 6371000.0);
	vec3 projected = project_display(
		geographic,
		u_projection.w,
		6371000.0,
		u_projection_settings_start_a.xyz,
		u_projection_settings_start_a.w,
		u_projection_settings_start_b.x,
		u_projection_settings_start_b.y,
		u_projection_settings_end_a.xyz,
		u_projection_settings_end_a.w,
		u_projection_settings_end_b.x,
		u_projection_settings_end_b.y,
		int(u_projection.x),
		int(u_projection.y),
		u_projection.z
	);
	float effectiveSpeedRatio = texelFetch(u_speedRatio, ivec2(edgeIndex, 0), 0).r;
	if (effectiveSpeedRatio == 0.0) effectiveSpeedRatio = 1.0;
	outProjected = vec4(projected * (1.0 + (effectiveSpeedRatio - 1.0) * roadFactor), 1.0);
	gl_Position = vec4(0.0);
}
