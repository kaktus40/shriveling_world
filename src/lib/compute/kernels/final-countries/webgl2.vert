uniform vec4 u_uniforms;
uniform vec4 u_projection;
uniform vec4 u_projection_settings_start_a;
uniform vec4 u_projection_settings_start_b;
uniform vec4 u_projection_settings_end_a;
uniform vec4 u_projection_settings_end_b;

layout(location = 0) in vec3 a_vertex;

out vec3 tf_projectedVertex;

void main() {
	vec3 projected = project_display(
		a_vertex,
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
