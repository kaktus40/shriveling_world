uniform sampler2D u_pairTable;
uniform int u_cityCount;
uniform int u_sectorCount;
uniform int u_depthLimit;

out vec4 outValue;

const float AZIMUTH_CELL_COUNT = 36000.0;
const int MAX_SECTORS = 36;
const int MAX_DEPTH = 34;

int sectorOfAzimuthBits(float azimuthBits, int sectorCount) {
	return min(sectorCount - 1, int(floor((azimuthBits * float(sectorCount)) / AZIMUTH_CELL_COUNT)));
}

bool lessCandidate(float leftDistance, uint leftDestination, float rightDistance, uint rightDestination) {
	return leftDistance < rightDistance || (leftDistance == rightDistance && leftDestination < rightDestination);
}

void main() {
	int i = int(gl_FragCoord.x);
	int row = int(gl_FragCoord.y);
	int sectorCount = u_sectorCount;
	int depthLimit = u_depthLimit;
	int s = row / depthLimit;
	int d = row % depthLimit;
	if (i >= u_cityCount || s >= sectorCount) {
		outValue = vec4(1e30, -1.0, 0.0, 0.0);
		return;
	}

	float bestDistances[MAX_DEPTH];
	uint bestDestinations[MAX_DEPTH];
	int candidateCount = 0;
	for (int depth = 0; depth < MAX_DEPTH; depth++) {
		bestDistances[depth] = 1e30;
		bestDestinations[depth] = 4294967295u;
	}

	float localMax = 0.0;
	for (int j = 0; j < u_cityCount; j++) {
		if (j == i) continue;
		vec2 pair = texelFetch(u_pairTable, ivec2(j, i), 0).rg;
		float distance = pair.r;
		float azimuthBits = pair.g;
		int destinationSector = sectorOfAzimuthBits(azimuthBits, sectorCount);
		if (destinationSector != s) continue;
		if (distance > localMax) localMax = distance;
		if (candidateCount < depthLimit) {
			bestDistances[candidateCount] = distance;
			bestDestinations[candidateCount] = uint(j);
			candidateCount++;
			int insertIndex = candidateCount - 1;
			for (int step = 0; step < depthLimit; step++) {
				if (insertIndex == 0) break;
				int previous = insertIndex - 1;
				if (lessCandidate(bestDistances[insertIndex], bestDestinations[insertIndex], bestDistances[previous], bestDestinations[previous])) {
					float tmpDistance = bestDistances[previous];
					uint tmpDestination = bestDestinations[previous];
					bestDistances[previous] = bestDistances[insertIndex];
					bestDestinations[previous] = bestDestinations[insertIndex];
					bestDistances[insertIndex] = tmpDistance;
					bestDestinations[insertIndex] = tmpDestination;
					insertIndex = previous;
				} else {
					break;
				}
			}
		} else {
			int last = depthLimit - 1;
			if (lessCandidate(distance, uint(j), bestDistances[last], bestDestinations[last])) {
				bestDistances[last] = distance;
				bestDestinations[last] = uint(j);
				int insertIndex = last;
				for (int step = 0; step < depthLimit; step++) {
					if (insertIndex == 0) break;
					int previous = insertIndex - 1;
					if (lessCandidate(bestDistances[insertIndex], bestDestinations[insertIndex], bestDistances[previous], bestDestinations[previous])) {
						float tmpDistance = bestDistances[previous];
						uint tmpDestination = bestDestinations[previous];
						bestDistances[previous] = bestDistances[insertIndex];
						bestDestinations[previous] = bestDestinations[insertIndex];
						bestDistances[insertIndex] = tmpDistance;
						bestDestinations[insertIndex] = tmpDestination;
						insertIndex = previous;
					} else {
						break;
					}
				}
			}
		}
	}

	float outDistance = d < candidateCount ? bestDistances[d] : 1e30;
	float outDestination = d < candidateCount ? float(bestDestinations[d]) : -1.0;
	outValue = vec4(outDistance, outDestination, localMax, 0.0);
}