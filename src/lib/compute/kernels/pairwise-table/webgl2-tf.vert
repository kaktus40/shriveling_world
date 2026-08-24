#version 300 es
precision highp float;
precision highp int;

uniform sampler2D u_cityLonLat;
uniform vec4 u_uniforms; // cityCount, azimuthCellCount, unused, unused

out vec2 outPair;

const float TWO_PI = 6.283185307179586;
const float RAD_TO_DEG = 57.29577951308232;

float azimuthBits(vec2 origin, vec2 destination, float cellCount) {
	float deltaLongitude = destination.y - origin.y;
	float y = sin(deltaLongitude) * cos(destination.x);
	float x = cos(origin.x) * sin(destination.x) - sin(origin.x) * cos(destination.x) * cos(deltaLongitude);
	float raw = atan(y, x);
	float positive = raw >= 0.0 ? raw : raw + TWO_PI;
	float bits = positive * RAD_TO_DEG * 100.0;
	return clamp(round(bits), 0.0, cellCount - 1.0);
}

float pairDistance(vec2 origin, vec2 destination) {
	float deltaLongitude = destination.y - origin.y;
	float centralAngle = sin(origin.x) * sin(destination.x) + cos(origin.x) * cos(destination.x) * cos(deltaLongitude);
	return acos(clamp(centralAngle, -1.0, 1.0));
}

void main() {
	float cityCount = u_uniforms.x;
	float cellCount = u_uniforms.y;

	float pairIndex = float(gl_VertexID);
	float originIndex = floor(pairIndex / cityCount);
	float destinationIndex = mod(pairIndex, cityCount);

	if (originIndex >= cityCount || destinationIndex >= cityCount || originIndex == destinationIndex) {
		outPair = vec2(0.0, 0.0);
		gl_Position = vec4(0.0);
		return;
	}

	vec2 origin = texelFetch(u_cityLonLat, ivec2(int(originIndex), 0), 0).xy;
	vec2 destination = texelFetch(u_cityLonLat, ivec2(int(destinationIndex), 0), 0).xy;
	outPair = vec2(pairDistance(origin, destination), azimuthBits(origin, destination, cellCount));
	gl_Position = vec4(0.0);
}
