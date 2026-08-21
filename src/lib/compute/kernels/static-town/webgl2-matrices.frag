precision highp float;
precision highp sampler2D;

uniform sampler2D u_cityLonLat;
uniform vec4 u_uniforms; // cityCount, earthRadiusMeters, sectorCount, reserved

out vec4 fragColor;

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

void main() {
	int cityCount = int(u_uniforms.x);
	float radius = u_uniforms.y;

	int texelIndex = int(gl_FragCoord.x);
	int cityIndex = texelIndex / 4;
	int row = texelIndex - cityIndex * 4;

	if (cityIndex >= cityCount) discard;

	vec2 city = readCityLonLat(cityIndex);

	if (row == 0) fragColor = vec4(nedNorth(city.x, city.y), 0.0);
	else if (row == 1) fragColor = vec4(nedEast(city.x), 0.0);
	else if (row == 2) fragColor = vec4(nedDown(city.x, city.y), 0.0);
	else fragColor = vec4(sphericalToCartesian(city.x, city.y, radius), 1.0);
}
