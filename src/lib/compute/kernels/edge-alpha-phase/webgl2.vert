uniform usampler2D u_records;
uniform usampler2D u_modeDenseIndexes;
uniform usampler2D u_years;
uniform usampler2D u_modeAlphaTable;
uniform vec4 u_uniforms; // totalEdges, yearCount, denseModeCount, terrestrialModeBits
uniform vec4 u_tile;     // tileOffset, tileWidth, unused, unused
uniform vec4 u_texSize;  // recordsTexWidth, recordsTexHeight, modeDenseTexWidth, modeDenseTexHeight

out vec4 outPhase;

void main() {
	float totalEdges = u_uniforms.x;
	float yearCount = u_uniforms.y;

	float edgeIndex = (gl_FragCoord.x - 0.5) + u_tile.x;
	float yearIndex = gl_FragCoord.y - 0.5;

	int recordsTexWidth = int(u_texSize.x);
	int modeDenseTexWidth = int(u_texSize.z);
	int recordsX = int(edgeIndex) % recordsTexWidth;
	int recordsY = int(edgeIndex) / recordsTexWidth;
	int modeDenseX = int(edgeIndex) % modeDenseTexWidth;
	int modeDenseY = int(edgeIndex) / modeDenseTexWidth;

	if (edgeIndex < 0.0 || edgeIndex >= totalEdges || yearIndex < 0.0 || yearIndex >= yearCount) {
		outPhase = vec4(0.0, -1.0, 0.0, 1.0);
		return;
	}

	uint year = texelFetch(u_years, ivec2(int(yearIndex), 0), 0).r;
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

	uint alphaBits = texelFetch(u_modeAlphaTable, ivec2(int(denseModeIndex), int(yearIndex)), 0).r;
	float alpha = uintBitsToFloat(alphaBits);

	outPhase = vec4(azimuthRadians, alpha, float(denseModeIndex) + 0.5, 1.0);
}
