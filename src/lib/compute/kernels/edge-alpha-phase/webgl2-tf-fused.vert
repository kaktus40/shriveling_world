precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
precision highp samplerBuffer;

uniform usampler2D u_records;
uniform usampler2D u_modeDenseIndexes;
uniform usampler2D u_years;
uniform usampler2D u_modeAlphaTable;
uniform samplerBuffer u_pairwiseTable;  // azimuth_bits (u32), distance_radians (f32) per pair
uniform samplerBuffer u_edgePairIndexes; // origin * cityCount + dest per edge
uniform vec4 u_uniforms; // totalEdges, yearCount, denseModeCount, terrestrialModeBits
uniform vec4 u_texSize;  // recordsTexWidth, recordsTexHeight, modeDenseTexWidth, modeDenseTexHeight

out vec4 outPhase;

float azimuthBitsToRadians(uint azimuthBits) {
    float degrees = (float(azimuthBits) / 36000.0) * 360.0;
    return degrees * 0.017453292519943295;
}

uint unpackYearBegin(uint packed) {
    return packed & 0xffffu;
}

uint unpackYearEnd(uint packed) {
    return (packed >> 16u) & 0xffffu;
}

void main() {
    int vertexIndex = gl_VertexID;
    int totalEdges = int(u_uniforms.x);
    int yearCount = int(u_uniforms.y);

    int yearIndex = vertexIndex / totalEdges;
    int edgeIndex = vertexIndex % totalEdges;

    if (edgeIndex < 0 || edgeIndex >= totalEdges || yearIndex < 0 || yearIndex >= yearCount) {
        outPhase = vec4(0.0, -1.0, 0.0, 1.0);
        return;
    }

    // Read year from years texture
    uint year = texelFetch(u_years, ivec2(yearIndex, 0), 0).r;

    // Read record from texture
    int recordsTexWidth = int(u_texSize.x);
    int recordsX = edgeIndex % recordsTexWidth;
    int recordsY = edgeIndex / recordsTexWidth;
    uvec4 record = texelFetch(u_records, ivec2(recordsX, recordsY), 0);
    uint yearsPacked = record.z;
    uint yearBegin = unpackYearBegin(yearsPacked);
    uint yearEnd = unpackYearEnd(yearsPacked);

    if (year < yearBegin || year > yearEnd) {
        outPhase = vec4(0.0, -1.0, 0.0, 1.0);
        return;
    }

    // Read edge_pair_indexes to get pair index
    int pair = int(texelFetch(u_edgePairIndexes, edgeIndex, 0).r);

    // Read azimuthBits from pairwise table buffer (via samplerBuffer)
    // pairwiseTable is a buffer of u32 pairs: [azimuth_bits, distance_radians_as_u32] per pair
    uint azimuthBits = texelFetch(u_pairwiseTable, pair * 2, 0).r;

    float azimuthRadians = azimuthBitsToRadians(azimuthBits);

    uint denseModeIndex = texelFetch(u_modeDenseIndexes, ivec2(edgeIndex, 0), 0).r;
    uint terrestrialModeBits = uint(u_uniforms.w);
    if (((terrestrialModeBits >> denseModeIndex) & 1u) == 0u) {
        outPhase = vec4(0.0, -1.0, 0.0, 1.0);
        return;
    }

    uint alphaBits = texelFetch(u_modeAlphaTable, ivec2(int(denseModeIndex), yearIndex), 0).r;
    float alpha = uintBitsToFloat(alphaBits);

    outPhase = vec4(azimuthRadians, alpha, float(denseModeIndex) + 0.5, 1.0);
}