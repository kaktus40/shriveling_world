uniform sampler2D u_depthList;
uniform int u_sectorCount;
uniform int u_depthLimit;
uniform int u_maxNeighbors;
uniform int u_debug;

out vec4 outValue;

void main() {
	int i = int(gl_FragCoord.x);
	int k = int(gl_FragCoord.y);

	if (k == u_maxNeighbors) {
		float emitted = 0.0;
		for (int depth = 0; depth < u_depthLimit; depth++) {
			if (emitted >= float(u_maxNeighbors)) {
				break;
			}
			for (int sector = 0; sector < u_sectorCount; sector++) {
				if (emitted >= float(u_maxNeighbors)) {
					break;
				}
				vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
				if (texel.r < 1e30) {
					emitted += 1.0;
				}
			}
		}
		outValue = vec4(emitted, 0.0, 0.0, 0.0);
		return;
	}

	if (u_debug == 1) {
		if (k >= u_maxNeighbors) {
			outValue = vec4(0.0, 0.0, 1.0, 1.0);
			return;
		}
		float emitted = 0.0;
		for (int depth = 0; depth < u_depthLimit; depth++) {
			if (emitted > float(k)) {
				break;
			}
			for (int sector = 0; sector < u_sectorCount; sector++) {
				if (emitted > float(k)) {
					break;
				}
				vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
				if (texel.r < 1e30) {
					if (emitted == float(k)) {
						outValue = vec4(texel.g, 1.0, float(depth) / float(u_depthLimit), 1.0);
						return;
					}
					emitted += 1.0;
				}
			}
		}
		outValue = vec4(0.0, 0.0, 0.0, 1.0);
		return;
	}

	if (k < u_maxNeighbors) {
		float emitted = 0.0;
		for (int depth = 0; depth < u_depthLimit; depth++) {
			if (emitted > float(k)) {
				break;
			}
			for (int sector = 0; sector < u_sectorCount; sector++) {
				if (emitted > float(k)) {
					break;
				}
				vec4 texel = texelFetch(u_depthList, ivec2(i, sector * u_depthLimit + depth), 0);
				if (texel.r < 1e30) {
					if (emitted == float(k)) {
						outValue = vec4(texel.g, 0.0, 0.0, 0.0);
						return;
					}
					emitted += 1.0;
				}
			}
		}
	}
	outValue = vec4(0.0, 0.0, 0.0, 0.0);
}
