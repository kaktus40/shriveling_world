precision highp float;
precision highp int;
precision highp isampler2D;

uniform isampler2D u_cityMatrices;
uniform sampler2D u_roadAlphaRadians;
uniform vec4 u_uniforms;

out vec4 outRimEcef;

mat4 readCityMatrix(int cityIndex) {
	int base = cityIndex * 4;
	return mat4(
		texelFetch(u_cityMatrices, ivec2(base, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 1, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 2, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 3, 0), 0)
	);
}

void main() {
	int vertexIndex = gl_VertexID;
	int totalRays = int(u_uniforms.x);
	if (vertexIndex >= totalRays) {
		gl_PointSize = 1.0;
		return;
	}

	int azimuthSampleCount = int(u_uniforms.z);
	int cityIndex = vertexIndex / azimuthSampleCount;
	int sampleIndex = vertexIndex % azimuthSampleCount;

	float azimuthRadians = (float(sampleIndex) * 6.283185307179586) / float(azimuthSampleCount);
	float alphaRadians = texelFetch(u_roadAlphaRadians, ivec2(cityIndex, 0), 0).r;
	float coneLengthMeters = u_uniforms.w;

	float horizontalLength = coneLengthMeters * cos(alphaRadians);
	vec4 nedDirection = vec4(
		horizontalLength * cos(azimuthRadians),
		horizontalLength * sin(azimuthRadians),
		coneLengthMeters * sin(alphaRadians),
		1.0
	);

	mat4 matrix = readCityMatrix(cityIndex);
	vec4 rimEcef = matrix * nedDirection;

	outRimEcef = rimEcef;
	gl_PointSize = 1.0;
}
