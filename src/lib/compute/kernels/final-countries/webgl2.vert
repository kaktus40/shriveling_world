precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_inputVertices;
uniform vec4 u_uniforms;
uniform vec4 u_projection;
uniform vec4 u_projection_settings_start_a;
uniform vec4 u_projection_settings_start_b;
uniform vec4 u_projection_settings_end_a;
uniform vec4 u_projection_settings_end_b;

out vec3 outProjected;

void main() {
	int vertexIndex = gl_VertexID;
	vec4 geographicVertex = texelFetch(u_inputVertices, ivec2(vertexIndex, 0), 0);
	float heightMeters = geographicVertex.w > 0.5 ? -u_uniforms.z : 0.0;
	vec3 projected = project_display(
		vec3(geographicVertex.x, geographicVertex.y, heightMeters),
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
	outProjected = projected;
	gl_PointSize = 1.0;
}
