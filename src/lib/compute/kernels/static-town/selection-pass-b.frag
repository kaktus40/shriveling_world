precision highp float;
precision highp sampler2D;

uniform sampler2D u_depthList;
uniform int u_sectorCount;
uniform int u_depthLimit;
uniform int u_maxNeighbors;
uniform int u_stride;

out vec4 fragColor;

void main() {
	int perOrigin = u_stride + 1;
	int texelIndex = int(gl_FragCoord.x);
	int i = texelIndex / perOrigin;
	int k = texelIndex - i * perOrigin;

	if (k == u_stride) {
		uint emitted = 0u;
		for (int slot = 0; slot < u_maxNeighbors; slot++) {
			int sector = slot - (slot / u_sectorCount) * u_sectorCount;
			int depth = slot / u_sectorCount;
			if (depth < u_depthLimit) {
				vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
				if (texel.r < 1e30) {
					emitted++;
				}
			}
		}
		fragColor = vec4(float(emitted), 0.0, 0.0, 0.0);
		return;
	}

	if (k < u_maxNeighbors) {
		int sector = k - (k / u_sectorCount) * u_sectorCount;
		int depth = k / u_sectorCount;
		if (depth < u_depthLimit) {
			vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
			if (texel.r < 1e30) {
				fragColor = vec4(texel.g, 0.0, 0.0, 0.0);
				return;
			}
		}
	}
	fragColor = vec4(0.0, 0.0, 0.0, 0.0);
}
