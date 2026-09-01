#version 300 es
precision highp float;
precision highp int;

uniform sampler2D u_cityMatrices;
uniform vec4 u_uniforms; // edgeCount, earthRadiusMeters, unused, unused
in vec2 a_edgePair; // (origin city index, destination city index)

out vec4 outControlA;
out vec4 outControlP;
out vec4 outControlQ;
out vec4 outControlB;

// Column-major 4x4 NED->ECEF matrix laid out as a RGBA32F texture with
// width = cityCount and height = 4; texel (city, row) is the row-th column of
// the matrix, so row 3 holds the city position in ECEF meters.
vec3 readCityPosition(int cityIndex) {
	return texelFetch(u_cityMatrices, ivec2(cityIndex, 3), 0).xyz;
}

// Re-projects a chord point back onto the sphere of the given radius.
vec3 projectToSphere(vec3 point, float radius) {
	float lengthSquared = dot(point, point);
	if (lengthSquared <= 1e-24) {
		return vec3(0.0);
	}
	return point * (radius / sqrt(lengthSquared));
}

void main() {
	int origin = int(a_edgePair.x);
	int destination = int(a_edgePair.y);

	vec3 a = readCityPosition(origin);
	vec3 b = readCityPosition(destination);
	vec3 delta = b - a;
	vec3 ptemp = a + delta * 0.25;
	vec3 qtemp = a + delta * 0.75;
	vec3 p = projectToSphere(ptemp, u_uniforms.y);
	vec3 q = projectToSphere(qtemp, u_uniforms.y);

	outControlA = vec4(a, 1.0);
	outControlP = vec4(p, 1.0);
	outControlQ = vec4(q, 1.0);
	outControlB = vec4(b, 1.0);
	gl_Position = vec4(0.0);
}