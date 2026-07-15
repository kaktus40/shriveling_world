precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_cityLonLat;
uniform vec4 u_uniforms; // cityCount, earthRadiusMeters, sectorCount, reserved

out vec4 outCityMatrix0;
out vec4 outCityMatrix1;
out vec4 outCityMatrix2;
out vec4 outCityMatrix3;
out vec4 outPairInvariant;
flat out uint outPairSectorIndex;
out vec4 outCurveA;
out vec4 outCurveP;
out vec4 outCurveQ;
out vec4 outCurveB;

const float TWO_PI = 6.283185307179586;

vec2 readCityLonLat(int cityIndex) {
	return texelFetch(u_cityLonLat, ivec2(cityIndex, 0), 0).rg;
}

vec3 sphericalToCartesian(float lon, float lat, float radius) {
	float cosLat = cos(lat);
	return vec3(
		radius * cosLat * cos(lon),
		radius * sin(lat),
		radius * cosLat * sin(lon)
	);
}

vec3 nedNorth(float lon, float lat) {
	return normalize(vec3(-sin(lat) * cos(lon), -sin(lat) * sin(lon), cos(lat)));
}

vec3 nedEast(float lon) {
	return normalize(vec3(-sin(lon), cos(lon), 0.0));
}

vec3 nedDown(float lon, float lat) {
	return normalize(vec3(-cos(lat) * cos(lon), -cos(lat) * sin(lon), -sin(lat)));
}

float angularDistance(vec2 origin, vec2 destination) {
	float deltaLon = destination.x - origin.x;
	float centralAngle = sin(origin.y) * sin(destination.y) + cos(origin.y) * cos(destination.y) * cos(deltaLon);
	return acos(clamp(centralAngle, -1.0, 1.0));
}

float azimuth(vec2 origin, vec2 destination) {
	if (origin.x == destination.x && origin.y == destination.y) return 0.0;
	float deltaLon = destination.x - origin.x;
	float y = sin(deltaLon) * cos(destination.y);
	float x = cos(origin.y) * sin(destination.y) - sin(origin.y) * cos(destination.y) * cos(deltaLon);
	float angle = atan(y, x);
	return angle >= 0.0 ? angle : angle + TWO_PI;
}

vec3 midpointOnSphere(vec3 left, vec3 right, vec3 fallback, float radius) {
	vec3 sumPoint = left + right;
	if (length(sumPoint) == 0.0) return fallback;
	return normalize(sumPoint) * radius;
}

void main() {
	int cityCount = int(u_uniforms.x);
	float radius = u_uniforms.y;
	int sectorCount = int(u_uniforms.z);
	int pairIndex = gl_VertexID;
	int originIndex = pairIndex / cityCount;
	int destinationIndex = pairIndex % cityCount;

	vec2 origin = readCityLonLat(originIndex);
	vec2 destination = readCityLonLat(destinationIndex);

	if (pairIndex < cityCount) {
		vec2 city = readCityLonLat(pairIndex);
		outCityMatrix0 = vec4(nedNorth(city.x, city.y), 0.0);
		outCityMatrix1 = vec4(nedEast(city.x), 0.0);
		outCityMatrix2 = vec4(nedDown(city.x, city.y), 0.0);
		outCityMatrix3 = vec4(sphericalToCartesian(city.x, city.y, radius), 1.0);
	}

	float forwardAzimuth = azimuth(origin, destination);
	float reverseAzimuth = azimuth(destination, origin);
	float theta = angularDistance(origin, destination);
	outPairInvariant = vec4(forwardAzimuth, reverseAzimuth, theta, 0.0);
	outPairSectorIndex = uint(min(sectorCount - 1, int(floor((forwardAzimuth * float(sectorCount)) / TWO_PI))));

	vec3 pointA = sphericalToCartesian(origin.x, origin.y, radius);
	vec3 pointB = sphericalToCartesian(destination.x, destination.y, radius);
	vec3 midpoint = originIndex == destinationIndex ? pointA : midpointOnSphere(pointA, pointB, pointA, radius);
	vec3 pointP = originIndex == destinationIndex ? pointA : midpointOnSphere(pointA, midpoint, pointA, radius);
	vec3 pointQ = originIndex == destinationIndex ? pointB : midpointOnSphere(midpoint, pointB, pointB, radius);
	outCurveA = vec4(pointA, 1.0);
	outCurveP = vec4(pointP, 1.0);
	outCurveQ = vec4(pointQ, 1.0);
	outCurveB = vec4(pointB, 1.0);
	gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
	gl_PointSize = 1.0;
}
