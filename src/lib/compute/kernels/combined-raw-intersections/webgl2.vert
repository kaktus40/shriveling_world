precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;

#define UNUSED_INDEX 0xffffffffu

uniform sampler2D u_cityMatrices;
uniform sampler2D u_roadAlphaRadians;
uniform usampler2D u_overlapCandidates;
uniform usampler2D u_overlapCandidateCounts;
uniform vec4 u_uniforms;

out vec4 outCiseledRimEcef;
#ifdef DEBUG_INTERSECTION_METADATA
out float outIntersectionDistance;
flat out uvec4 outIntersectionMeta;
#endif

const float TWO_PI = 6.283185307179586;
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
	return texelFetch(u_roadAlphaRadians, ivec2(cityIndex, 0), 0).r;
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

bool isPreferredIntersection(
	float distanceMeters, uint neighborCityIndex, uint faceIndex,
	float bestDistanceMeters, uint winningNeighborCityIndex, uint winningFaceIndex
) {
	return distanceMeters < bestDistanceMeters ||
		(distanceMeters == bestDistanceMeters &&
		 winningNeighborCityIndex != UNUSED_INDEX &&
		 (neighborCityIndex < winningNeighborCityIndex ||
		  (neighborCityIndex == winningNeighborCityIndex && faceIndex < winningFaceIndex)));
}

void main() {
	int vertexIndex = gl_VertexID;
	int cityCount = int(u_uniforms.y);
	int azimuthSampleCount = int(u_uniforms.z);
	int neighborLimit = int(u_uniforms.x);
	float coneLengthMeters = u_uniforms.w;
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

	int neighborStart = cityIndex * neighborLimit;
	uint neighborCount = texelFetch(u_overlapCandidateCounts, ivec2(cityIndex, 0), 0).r;

	for (int ni = 0; ni < int(neighborCount); ni++) {
		uint neighborIndex = texelFetch(u_overlapCandidates, ivec2(neighborStart + ni, 0), 0).r;
		if (neighborIndex == UNUSED_INDEX || neighborIndex >= uint(cityCount)) {
			continue;
		}

		vec3 neighborSummit = readCitySummit(int(neighborIndex));
		float neighborAlpha = computeAlphaRadians(int(neighborIndex));

		for (int fi = 0; fi < azimuthSampleCount; fi++) {
			int nextFi = (fi + 1) % azimuthSampleCount;

			vec3 faceRim0 = computeRawRimPoint(int(neighborIndex), fi, neighborAlpha, coneLengthMeters, azimuthSampleCount);
			vec3 faceRim1 = computeRawRimPoint(int(neighborIndex), nextFi, neighborAlpha, coneLengthMeters, azimuthSampleCount);

			float distance = intersectRayTriangleDoubleSided(
				rayOrigin, rayDirection,
				neighborSummit, faceRim0, faceRim1,
				bestDistance
			);
			testedCount++;

			if (distance > 0.0 && isPreferredIntersection(distance, neighborIndex, uint(fi), bestDistance, winningNeighbor, winningFace)) {
				bestDistance = distance;
				winningNeighbor = neighborIndex;
				winningFace = uint(fi);
			}
		}
	}

	vec3 ciseledRim = rayOrigin + rayDirection * bestDistance;
	outCiseledRimEcef = vec4(ciseledRim, 1.0);
#ifdef DEBUG_INTERSECTION_METADATA
	outIntersectionDistance = bestDistance;
	outIntersectionMeta = uvec4(winningNeighbor, winningFace, testedCount, 0u);
#endif
	gl_PointSize = 1.0;
}
