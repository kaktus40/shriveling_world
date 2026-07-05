precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;

#define UNUSED_INDEX 0xffffffffu
uniform sampler2D u_cityMatrices;
uniform float u_roadAlpha;
uniform usampler2D u_overlapCandidates;
uniform usampler2D u_overlapCandidateCounts;
uniform sampler2D u_pairInvariants;
uniform vec4 u_uniforms;
uniform float u_stabilityLimit;

out vec4 outRawRimEcef;
out float outTCones;
#ifdef DEBUG_INTERSECTION_METADATA
out float outWinningNeighborCityIndex;
out float outWinningFaceIndex;
out float outTestedFaceCount;
#endif

const float TWO_PI = 6.283185307179586;
const float PI = 3.141592653589793;
const float RAY_TRIANGLE_DETERMINANT_EPSILON = 1e-7;
const float RAY_ORIGIN_EPSILON_METERS = 1e-5;

mat4 readCityMatrix(int cityIndex) {
	int base = cityIndex * 4;
	return mat4(
		texelFetch(u_cityMatrices, ivec2(base, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 1, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 2, 0), 0),
		texelFetch(u_cityMatrices, ivec2(base + 3, 0), 0)
	);
}

vec3 readCitySummit(int cityIndex) {
	int base = cityIndex * 4;
	return vec3(texelFetch(u_cityMatrices, ivec2(base + 3, 0), 0).xyz);
}

float computeAlphaRadians(int cityIndex) {
	return u_roadAlpha;
}

vec3 computeRawRimPoint(int cityIdx, int sampleIdx, float alphaRadians, float coneLengthMeters, int azimuthSampleCount) {
	float azimuthRadians = (float(sampleIdx) * TWO_PI) / float(azimuthSampleCount);
	float horizontalLength = coneLengthMeters * cos(alphaRadians);
	vec4 nedDirection = vec4(
		horizontalLength * cos(azimuthRadians),
		horizontalLength * sin(azimuthRadians),
		coneLengthMeters * sin(alphaRadians),
		1.0
	);
	mat4 matrix = readCityMatrix(cityIdx);
	return (matrix * nedDirection).xyz;
}

float intersectRayTriangleDoubleSided(
	vec3 rayOrigin, vec3 rayDirection,
	vec3 vertex0, vec3 vertex1, vec3 vertex2,
	float maximumDistanceMeters
) {
	vec3 edge1 = vertex1 - vertex0;
	vec3 edge2 = vertex2 - vertex0;
	vec3 p = cross(rayDirection, edge2);
	float determinant = dot(edge1, p);
	if (abs(determinant) <= RAY_TRIANGLE_DETERMINANT_EPSILON) {
		return -1.0;
	}
	float inverseDeterminant = 1.0 / determinant;
	vec3 translated = rayOrigin - vertex0;
	float u = dot(translated, p) * inverseDeterminant;
	if (u < 0.0 || u > 1.0) {
		return -1.0;
	}
	vec3 q = cross(translated, edge1);
	float v = dot(rayDirection, q) * inverseDeterminant;
	if (v < 0.0 || u + v > 1.0) {
		return -1.0;
	}
	float distanceMeters = dot(edge2, q) * inverseDeterminant;
	if (distanceMeters > RAY_ORIGIN_EPSILON_METERS && distanceMeters <= maximumDistanceMeters) {
		return distanceMeters;
	}
	return -1.0;
}

int safeMod(int value, int modulus) {
	int r = value % modulus;
	if (r < 0) r += modulus;
	return r;
}

void testNeighborFace(
	vec3 rayOrigin, vec3 rayDirection, vec3 neighborSummit,
	int neighborIndex, int fi, float neighborAlpha, float coneLengthMeters, int azimuthSampleCount,
	inout float bestDistance, inout uint bestFace,
	inout int stableSteps, float stabilityLimit
) {
	int nextFi = (fi + 1) % azimuthSampleCount;
	vec3 faceRim0 = computeRawRimPoint(neighborIndex, fi, neighborAlpha, coneLengthMeters, azimuthSampleCount);
	vec3 faceRim1 = computeRawRimPoint(neighborIndex, nextFi, neighborAlpha, coneLengthMeters, azimuthSampleCount);

	float d = intersectRayTriangleDoubleSided(
		rayOrigin, rayDirection,
		neighborSummit, faceRim0, faceRim1,
		bestDistance
	);

	if (d > 0.0) {
		if (d < bestDistance) {
			bestDistance = d;
			bestFace = uint(fi);
			stableSteps = 0;
		} else {
			stableSteps++;
		}
	}
}

void walkFaces(
	vec3 rayOrigin, vec3 rayDirection, vec3 neighborSummit,
	int neighborIndex, float neighborAlpha, float coneLengthMeters, int azimuthSampleCount,
	int startFace, int direction,
	inout float bestDistance, inout uint bestFace,
	inout uint testedCount, float stabilityLimit,
	inout bool earlyExit
) {
	int stableSteps = 0;
	int fi = startFace;

	for (int step = 0; step < azimuthSampleCount; step++) {
		testNeighborFace(
			rayOrigin, rayDirection, neighborSummit,
			neighborIndex, fi, neighborAlpha, coneLengthMeters, azimuthSampleCount,
			bestDistance, bestFace, stableSteps, stabilityLimit
		);
		testedCount++;

		if (float(stableSteps) > stabilityLimit) {
			earlyExit = true;
			break;
		}

		fi = safeMod(fi + direction, azimuthSampleCount);
		if (fi == startFace) break;
	}
}

void main() {
	int vertexIndex = gl_VertexID;
	int cityCount = int(u_uniforms.y);
	int azimuthSampleCount = int(u_uniforms.z);
	int neighborLimit = int(u_uniforms.x);
	float coneLengthMeters = u_uniforms.w;
	float stabilityLimit = u_stabilityLimit;
	int totalRays = cityCount * azimuthSampleCount;

	if (vertexIndex >= totalRays) {
		gl_PointSize = 1.0;
		return;
	}

	int cityIndex = vertexIndex / azimuthSampleCount;
	int sampleIndex = vertexIndex % azimuthSampleCount;

	if (cityIndex >= cityCount || sampleIndex >= azimuthSampleCount) {
		gl_PointSize = 1.0;
		return;
	}

	float alphaRadians = computeAlphaRadians(cityIndex);
	vec3 rawRimPoint = computeRawRimPoint(cityIndex, sampleIndex, alphaRadians, coneLengthMeters, azimuthSampleCount);

	vec3 rayOrigin = readCitySummit(cityIndex);
	vec3 rayDirection = normalize(rawRimPoint - rayOrigin);
	float rawDistance = length(rawRimPoint - rayOrigin);

	float bestDistance = rawDistance;
	uint winningNeighbor = UNUSED_INDEX;
	uint winningFace = UNUSED_INDEX;
	uint testedCount = 0u;

	float phiA = (float(sampleIndex) * TWO_PI) / float(azimuthSampleCount);

	int neighborStart = cityIndex * neighborLimit;
	uint neighborCount = texelFetch(u_overlapCandidateCounts, ivec2(cityIndex, 0), 0).r;

	for (int ni = 0; ni < int(neighborCount); ni++) {
		uint neighborIndex = texelFetch(u_overlapCandidates, ivec2(neighborStart + ni, 0), 0).r;
		if (neighborIndex == UNUSED_INDEX || neighborIndex >= uint(cityCount)) {
			continue;
		}

		vec3 neighborSummit = readCitySummit(int(neighborIndex));
		float neighborAlpha = computeAlphaRadians(int(neighborIndex));

		// Read pair invariants: gammaAB (azimuth A->B), gammaBA (azimuth B->A)
		vec2 inv = texelFetch(u_pairInvariants, ivec2(neighborStart + ni, 0), 0).rg;
		float gammaAB = inv.r;
		float gammaBA = inv.g;

		float delta = phiA - gammaAB;
		if (delta > PI) delta -= TWO_PI;
		if (delta < -PI) delta += TWO_PI;
		float phiB0 = mod(gammaBA - delta, TWO_PI);
		if (phiB0 < 0.0) phiB0 += TWO_PI;

		int startFace = int(floor(phiB0 * float(azimuthSampleCount) / TWO_PI));
		startFace = safeMod(startFace, azimuthSampleCount);

		float deltaToGammaBA = gammaBA - phiB0;
		if (deltaToGammaBA > PI) deltaToGammaBA -= TWO_PI;
		if (deltaToGammaBA < -PI) deltaToGammaBA += TWO_PI;
		int forwardDir = (deltaToGammaBA >= 0.0) ? 1 : -1;

		float fwdBest = bestDistance;
		uint fwdWinFace = winningFace;
		uint fwdTested = 0u;
		bool earlyExit = false;
		walkFaces(
			rayOrigin, rayDirection, neighborSummit,
			int(neighborIndex), neighborAlpha, coneLengthMeters, azimuthSampleCount,
			startFace, forwardDir,
			fwdBest, fwdWinFace, fwdTested, u_stabilityLimit,
			earlyExit
		);
		testedCount += fwdTested;
		if (fwdBest < bestDistance) {
			bestDistance = fwdBest;
			winningNeighbor = neighborIndex;
			winningFace = fwdWinFace;
		}

		int backwardStart = safeMod(startFace - forwardDir, azimuthSampleCount);
		float bwdBest = bestDistance;
		uint bwdWinFace = winningFace;
		uint bwdTested = 0u;
		walkFaces(
			rayOrigin, rayDirection, neighborSummit,
			int(neighborIndex), neighborAlpha, coneLengthMeters, azimuthSampleCount,
			backwardStart, -forwardDir,
			bwdBest, bwdWinFace, bwdTested, u_stabilityLimit,
			earlyExit
		);
		testedCount += bwdTested;
		if (bwdBest < bestDistance) {
			bestDistance = bwdBest;
			winningNeighbor = neighborIndex;
			winningFace = bwdWinFace;
		}

		if (earlyExit) {
			for (int faceIndex = 0; faceIndex < azimuthSampleCount; faceIndex++) {
				int nextFaceIndex = (faceIndex + 1) % azimuthSampleCount;
				vec3 faceRim0 = computeRawRimPoint(int(neighborIndex), faceIndex, neighborAlpha, coneLengthMeters, azimuthSampleCount);
				vec3 faceRim1 = computeRawRimPoint(int(neighborIndex), nextFaceIndex, neighborAlpha, coneLengthMeters, azimuthSampleCount);
				float d = intersectRayTriangleDoubleSided(
					rayOrigin, rayDirection,
					neighborSummit, faceRim0, faceRim1,
					bestDistance
				);
				if (d > 0.0 && d < bestDistance) {
					bestDistance = d;
					winningNeighbor = neighborIndex;
					winningFace = uint(faceIndex);
				}
				testedCount++;
			}
		}
	}

	outRawRimEcef = vec4(rawRimPoint, 1.0);
	outTCones = bestDistance;
	#ifdef DEBUG_INTERSECTION_METADATA
	outWinningNeighborCityIndex = float(winningNeighbor);
	outWinningFaceIndex = float(winningFace);
	outTestedFaceCount = float(testedCount);
	#endif
	gl_PointSize = 1.0;
}
