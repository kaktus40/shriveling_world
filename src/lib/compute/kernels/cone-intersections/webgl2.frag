precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;

#define UNUSED_INDEX 0xffffffffu
#ifndef TWO_PI
#define TWO_PI 6.283185307179586
#endif
#ifndef PI
#define PI 3.141592653589793
#endif
#define RAY_TRIANGLE_DETERMINANT_EPSILON 1e-7
#define RAY_ORIGIN_EPSILON_METERS 1e-5

uniform sampler2D u_cityMatrices;
uniform sampler2D u_rawRimEcef;
uniform usampler2D u_overlapCandidates;
uniform usampler2D u_overlapCandidateCounts;
uniform vec4 u_uniforms;
uniform float u_algorithmMode;
uniform vec2 u_rawRimTextureSize;

out vec4 outFused;

vec3 readCitySummit(int cityIndex) {
	int base = cityIndex * 4;
	return vec3(texelFetch(u_cityMatrices, ivec2(base + 3, 0), 0).xyz);
}

vec2 readCityLatLon(int cityIndex) {
	vec3 position = normalize(readCitySummit(cityIndex));
	return vec2(asin(clamp(position.y, -1.0, 1.0)), atan(position.z, position.x));
}

vec3 readCityRim(int rimIndex) {
	int texWidth = int(u_rawRimTextureSize.x);
	int row = rimIndex / texWidth;
	int col = rimIndex % texWidth;
	return vec3(texelFetch(u_rawRimEcef, ivec2(col, row), 0).xyz);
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

vec2 readPairInvariants(int originCityIndex, int destinationCityIndex) {
	vec2 origin = readCityLatLon(originCityIndex);
	vec2 destination = readCityLatLon(destinationCityIndex);
	float deltaLongitude = destination.y - origin.y;
	float forwardAzimuthY = sin(deltaLongitude) * cos(destination.x);
	float forwardAzimuthX = cos(origin.x) * sin(destination.x) - sin(origin.x) * cos(destination.x) * cos(deltaLongitude);
	float forwardAzimuthRaw = atan(forwardAzimuthY, forwardAzimuthX);
	float forwardAzimuth = (forwardAzimuthRaw >= 0.0) ? forwardAzimuthRaw : forwardAzimuthRaw + TWO_PI;
	float reverseDeltaLongitude = -deltaLongitude;
	float reverseAzimuthY = sin(reverseDeltaLongitude) * cos(origin.x);
	float reverseAzimuthX = cos(destination.x) * sin(origin.x) - sin(destination.x) * cos(origin.x) * cos(reverseDeltaLongitude);
	float reverseAzimuthRaw = atan(reverseAzimuthY, reverseAzimuthX);
	float reverseAzimuth = (reverseAzimuthRaw >= 0.0) ? reverseAzimuthRaw : reverseAzimuthRaw + TWO_PI;
	return vec2(forwardAzimuth, reverseAzimuth);
}

void runExhaustive(
	vec3 rayOrigin, vec3 rayDirection, float rawDistance,
	int cityIndex, int cityCount,
	int azimuthSampleCount, int neighborLimit,
	inout float bestDistance, inout uint winningFace,
	inout uint testedCount, inout uint winningNeighbor
) {
	int neighborStart = cityIndex * neighborLimit;
	uint neighborCount = texelFetch(u_overlapCandidateCounts, ivec2(cityIndex, 0), 0).r;

	for (int ni = 0; ni < int(neighborCount); ni++) {
		uint neighborIndex = texelFetch(u_overlapCandidates, ivec2(neighborStart + ni, 0), 0).r;
		if (neighborIndex == UNUSED_INDEX || neighborIndex >= uint(cityCount)) {
			continue;
		}

		vec3 neighborSummit = readCitySummit(int(neighborIndex));
		int neighborRimBase = int(neighborIndex) * azimuthSampleCount;

		for (int fi = 0; fi < azimuthSampleCount; fi++) {
			int nextFi = (fi + 1) % azimuthSampleCount;
			vec3 rim0 = readCityRim(neighborRimBase + fi);
			vec3 rim1 = readCityRim(neighborRimBase + nextFi);

			float d = intersectRayTriangleDoubleSided(
				rayOrigin, rayDirection,
				neighborSummit, rim0, rim1,
				bestDistance
			);
			testedCount++;

			if (d > 0.0 && d < bestDistance) {
				bestDistance = d;
				winningFace = uint(fi);
				winningNeighbor = neighborIndex;
			}
		}
	}
}

void main() {
	int texWidth = int(u_rawRimTextureSize.x);
	int texHeight = int(u_rawRimTextureSize.y);

	int x = int(gl_FragCoord.x);
	int y = int(gl_FragCoord.y);
	if (x < 0 || y < 0 || x >= texWidth || y >= texHeight) {
		discard;
	}
	int rayIndex = y * texWidth + x;
	int totalRays = int(u_uniforms.x);
	if (rayIndex >= totalRays) {
		discard;
	}

	int cityCount = int(u_uniforms.y);
	int azimuthSampleCount = int(u_uniforms.z);
	int neighborLimit = int(u_uniforms.w);

	int cityIndex = rayIndex / azimuthSampleCount;
	int sampleIndex = rayIndex % azimuthSampleCount;
	if (cityIndex >= cityCount || sampleIndex >= azimuthSampleCount) {
		discard;
	}

	vec3 rayOrigin = readCitySummit(cityIndex);
	vec3 rawRimPoint = texelFetch(u_rawRimEcef, ivec2(x, y), 0).xyz;
	vec3 rayDirection = normalize(rawRimPoint - rayOrigin);
	float rawDistance = length(rawRimPoint - rayOrigin);

	float bestDistance = rawDistance;
	uint winningNeighbor = UNUSED_INDEX;
	uint winningFace = UNUSED_INDEX;
	uint testedCount = 0u;

	runExhaustive(
		rayOrigin, rayDirection, rawDistance,
		cityIndex, cityCount, azimuthSampleCount, neighborLimit,
		bestDistance, winningFace, testedCount, winningNeighbor
	);

	outFused = vec4(rawRimPoint, bestDistance);
}