uniform sampler2D u_depthList;
uniform int u_sectorCount;
uniform int u_depthLimit;
uniform int u_maxNeighbors;
uniform int u_debug;

out vec4 outValue;

void main() {
	int i = int(gl_FragCoord.x);
	int k = int(gl_FragCoord.y);

	if (u_debug == 1) {
		if (k >= u_maxNeighbors) {
			outValue = vec4(0.0, 0.0, 1.0, 1.0);
			return;
		}
		int sector = k - (k / u_sectorCount) * u_sectorCount;
		int depth = k / u_sectorCount;
		if (depth < u_depthLimit) {
			vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
			if (texel.r < 1e30) {
				outValue = vec4(0.0, 1.0, float(depth) / float(u_depthLimit), 1.0);
				return;
			}
		}
		outValue = vec4(1.0, 0.0, 0.0, 1.0);
		return;
	}

	if (k == u_maxNeighbors) {
		float emitted = 0.0;
		for (int slot = 0; slot < u_maxNeighbors; slot++) {
			int sector = slot - (slot / u_sectorCount) * u_sectorCount;
			int depth = slot / u_sectorCount;
			if (depth < u_depthLimit) {
				vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
				if (texel.r < 1e30) {
					emitted += 1.0;
				}
			}
		}
		outValue = vec4(emitted, 0.0, 0.0, 0.0);
		return;
	}

	if (k < u_maxNeighbors) {
		int sector = k - (k / u_sectorCount) * u_sectorCount;
		int depth = k / u_sectorCount;
		if (depth < u_depthLimit) {
			vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
			if (texel.r < 1e30) {
				outValue = vec4(texel.g, 0.0, 0.0, 0.0);
				return;
			}
		}
	}
	outValue = vec4(0.0, 0.0, 0.0, 0.0);
}
