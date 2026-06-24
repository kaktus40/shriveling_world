uniform vec4 u_uniforms;
uniform vec4 u_projection;
uniform vec4 u_projection_settings_start_a;
uniform vec4 u_projection_settings_start_b;
uniform vec4 u_projection_settings_end_a;
uniform vec4 u_projection_settings_end_b;

layout(location = 0) in vec3 a_vertex;
layout(location = 1) in float a_extrusion_layer;

out vec3 tf_projectedVertex;

void main() {
	float heightMeters = a_extrusion_layer > 0.5 ? -u_uniforms.z : 0.0;
	vec3 projected = project_display(
		vec3(a_vertex.xy, heightMeters),
		u_uniforms.w,
		u_uniforms.y,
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
	tf_projectedVertex = projected;
	gl_Position = vec4(0.0);
}
