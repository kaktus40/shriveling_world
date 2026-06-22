#version 300 es

precision highp float;
precision highp int;

uniform vec4 u_uniforms;
uniform vec4 u_projection;
uniform vec4 u_projection_settings_start_a;
uniform vec4 u_projection_settings_start_b;
uniform vec4 u_projection_settings_end_a;
uniform vec4 u_projection_settings_end_b;
uniform int u_finalConeRestrictionMode;

layout(location = 0) in vec4 a_ciseledConeRimEcef;
layout(location = 1) in vec4 a_townBoundaryAngular;
layout(location = 2) in vec4 a_townBoundaryEcef;
layout(location = 3) in vec4 a_rawConeRimEcef;

out vec4 tf_finalConeGeometryEcef;

void main() {
	float earthRadiusMeters = u_uniforms.x;
	float globeRadius = u_uniforms.w;
	vec3 sourcePoint = a_ciseledConeRimEcef.xyz;
	bool useRawSource = u_finalConeRestrictionMode == 0 || u_finalConeRestrictionMode == 1;
	if (useRawSource) {
		sourcePoint = a_rawConeRimEcef.xyz;
	}
	float sourceDistanceMeters = length(sourcePoint);
	float boundaryDistanceMeters = a_townBoundaryAngular.z * earthRadiusMeters;
	vec3 selectedPoint = sourcePoint;
	bool useBoundary = u_finalConeRestrictionMode == 1 || u_finalConeRestrictionMode == 3;
	if (useBoundary && a_townBoundaryAngular.w > 0.0 && boundaryDistanceMeters > 0.0 && boundaryDistanceMeters < sourceDistanceMeters) {
		selectedPoint = a_townBoundaryEcef.xyz;
	}
	vec3 projected = project_display_from_ecef(
		selectedPoint,
		globeRadius,
		earthRadiusMeters,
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
	tf_finalConeGeometryEcef = vec4(projected, 1.0);
	gl_Position = vec4(0.0);
}
