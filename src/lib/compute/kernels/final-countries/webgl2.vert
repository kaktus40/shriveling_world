uniform vec4 u_uniforms;
uniform vec4 u_projection;
uniform vec4 u_projection_settings_a;
uniform vec4 u_projection_settings_b;

layout(location = 0) in vec3 a_vertex;

out vec3 tf_projectedVertex;

void main() {
	vec3 projected = project_display(
		a_vertex,
		u_uniforms.w,
		u_uniforms.y,
		u_projection_settings_a.xyz,
		u_projection_settings_a.w,
		u_projection_settings_b.x,
		int(u_projection.x),
		int(u_projection.y),
		u_projection.z,
		u_projection_settings_b.y
	);
	tf_projectedVertex = projected;
	gl_Position = vec4(0.0);
}
