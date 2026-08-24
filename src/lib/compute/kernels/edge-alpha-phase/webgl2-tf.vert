precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;

uniform usampler2D u_records;
uniform usampler2D u_modeDenseIndexes;
uniform usampler2D u_years;
uniform usampler2D u_modeAlphaTable;
uniform vec4 u_uniforms; // totalEdges, yearCount, denseModeCount, terrestrialModeBits
uniform vec4 u_texSize;  // recordsTexWidth, recordsTexHeight, modeDenseTexWidth, modeDenseTexHeight

out vec4 outPhase;

void main() {
	int vertexIndex = gl_VertexID;
	int totalEdges = int(u_uniforms.x);
	int yearCount = int(u_uniforms.y);

	int yearIndex = vertexIndex / totalEdges;
	int edgeIndex = vertexIndex % totalEdges;

	int recordsTexWidth = int(u_texSize.x);
	int modeDenseTexWidth = int(u_texSize.z);
	int recordsX = edgeIndex % recordsTexWidth;
	int recordsY = edgeIndex / recordsTexWidth;
	int modeDenseX = edgeIndex % modeDenseTexWidth;
	int modeDenseY = edgeIndex / modeDenseTexWidth;

	if (edgeIndex < 0 || edgeIndex >= totalEdges || yearIndex < 0 || yearIndex >= yearCount) {
		outPhase = vec4(0.0, -1.0, 0.0, 1.0);
		return;
	}

	uint year = texelFetch(u_years, ivec2(yearIndex, 0), 0).r;
	uvec4 record = texelFetch(u_records, ivec2(recordsX, recordsY), 0);
	uint yearsPacked = record.z;
	uint yearBegin = yearsPacked & 0xffffu;
	uint yearEnd = (yearsPacked >> 16u) & 0xffffu;

	if (year < yearBegin || year > yearEnd) {
		outPhase = vec4(0.0, -1.0, 0.0, 1.0);
		return;
	}

	uint azimuthBits = record.y;
	float degrees = (float(azimuthBits) / 36000.0) * 360.0;
	float azimuthRadians = degrees * 0.017453292519943295;

	uint denseModeIndex = texelFetch(u_modeDenseIndexes, ivec2(modeDenseX, modeDenseY), 0).r;
	uint terrestrialModeBits = uint(u_uniforms.w);
	if (((terrestrialModeBits >> denseModeIndex) & 1u) == 0u) {
		outPhase = vec4(0.0, -1.0, 0.0, 1.0);
		return;
	}

	uint alphaBits = texelFetch(u_modeAlphaTable, ivec2(int(denseModeIndex), yearIndex), 0).r;
	float alpha = uintBitsToFloat(alphaBits);

	outPhase = vec4(azimuthRadians, alpha, float(denseModeIndex) + 0.5, 1.0);
}
