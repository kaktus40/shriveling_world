precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_full_pair_invariants;
uniform usampler2D u_overlap_candidates;
uniform usampler2D u_overlap_candidate_counts;
uniform vec2 u_uniforms; // cityCount, neighborLimit

out vec2 outCompactPairInvariant;

void main() {
	int cityCount = int(u_uniforms.x);
	int neighborLimit = int(u_uniforms.y);
	int index = gl_VertexID;
	int cityIndex = index / neighborLimit;
	int candidateIndex = index % neighborLimit;
	if (cityIndex >= cityCount) {
		outCompactPairInvariant = vec2(0.0);
		gl_Position = vec4(0.0);
		return;
	}

	uint candidateCount = texelFetch(u_overlap_candidate_counts, ivec2(cityIndex, 0), 0).r;
	if (candidateIndex >= int(candidateCount)) {
		outCompactPairInvariant = vec2(0.0);
		gl_Position = vec4(0.0);
		return;
	}

	uint neighborIndex = texelFetch(u_overlap_candidates, ivec2(index, 0), 0).r;
	if (neighborIndex >= uint(cityCount)) {
		outCompactPairInvariant = vec2(0.0);
		gl_Position = vec4(0.0);
		return;
	}

	int sourceIndex = cityIndex * cityCount + int(neighborIndex);
	vec4 source = texelFetch(u_full_pair_invariants, ivec2(sourceIndex, 0), 0);
	outCompactPairInvariant = source.xy;
	gl_Position = vec4(0.0);
}
