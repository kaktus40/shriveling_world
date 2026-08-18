uniform sampler2D u_pairTable;
uniform usampler2D u_edgePairIndexes;
uniform vec4 u_uniforms; // textureWidth, totalEdges, pairTableWidth, unused

out vec2 outExtracted;

void main() {
	float textureWidth = u_uniforms.x;
	float totalEdges = u_uniforms.y;
	float pairTableWidth = u_uniforms.z;

	float edge = (gl_FragCoord.y - 0.5) * textureWidth + (gl_FragCoord.x - 0.5);
	if (edge >= totalEdges) {
		outExtracted = vec2(0.0, 0.0);
		return;
	}

	int edgeX = int(mod(edge, textureWidth));
	int edgeY = int(floor(edge / textureWidth));
	uint pairIndex = texelFetch(u_edgePairIndexes, ivec2(edgeX, edgeY), 0).r;

	int pairX = int(mod(float(pairIndex), pairTableWidth));
	int pairY = int(floor(float(pairIndex) / pairTableWidth));
	vec2 pair = texelFetch(u_pairTable, ivec2(pairX, pairY), 0).rg;

	outExtracted = pair;
}