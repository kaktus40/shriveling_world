precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_countryVertices;
uniform sampler2D u_countryVertexCounts;
uniform vec4 u_uniforms;
uniform float u_maxVertexCount;
uniform vec4 u_projection;
uniform vec4 u_projection_settings_start_a;
uniform vec4 u_projection_settings_start_b;
uniform vec4 u_projection_settings_end_a;
uniform vec4 u_projection_settings_end_b;

layout(location = 0) out vec4 outProjected;
layout(location = 1) out vec4 outMetadata;

void main() {
	ivec2 fragmentCoord = ivec2(gl_FragCoord.xy);
	uint countryIndex = uint(fragmentCoord.y);
	uint vertexIndex = uint(fragmentCoord.x);
	uint countryCount = uint(u_uniforms.x + 0.5);
	uint maxVertexCount = uint(u_maxVertexCount + 0.5);
	if (countryIndex >= countryCount || vertexIndex >= maxVertexCount) {
		outProjected = vec4(0.0);
		outMetadata = vec4(0.0);
		return;
	}

	float countryVertexCount = texelFetch(u_countryVertexCounts, ivec2(int(countryIndex), 0), 0).r;
	if (float(vertexIndex) >= countryVertexCount) {
		outProjected = vec4(0.0);
		outMetadata = vec4(0.0);
		return;
	}

	vec4 geographicVertex = texelFetch(u_countryVertices, ivec2(int(vertexIndex), int(countryIndex)), 0);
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
	outProjected = vec4(projected, 1.0);
	outMetadata = vec4(float(countryIndex), float(vertexIndex), geographicVertex.w, 1.0);
}
