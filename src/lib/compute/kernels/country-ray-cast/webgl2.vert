#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_city_data;
uniform sampler2D u_contour_meta;
uniform sampler2D u_contour_nvectors;
uniform int u_azimuth_sample_count;

out float out_tpays;

const float TWO_PI = 6.283185307179586;
const float EPSILON = 1e-10;
const float EARTH_RADIUS_METERS = 6371000.0;

vec3 lon_lat_to_nvector(float lon, float lat) {
	float cos_lat = cos(lat);
	return vec3(cos_lat * cos(lon), cos_lat * sin(lon), sin(lat));
}

vec3 local_east(vec3 n) {
	float norm = length(vec2(-n.y, n.x));
	if (norm > EPSILON) {
		return vec3(-n.y / norm, n.x / norm, 0.0);
	}
	return vec3(1.0, 0.0, 0.0);
}

vec3 local_north(vec3 n, vec3 east) {
	return vec3(
		n.y * east.z - n.z * east.y,
		n.z * east.x - n.x * east.z,
		n.x * east.y - n.y * east.x
	);
}

vec3 great_circle_normal(vec3 n, vec3 north, vec3 east, float bearing) {
	vec3 d = cos(bearing) * north + sin(bearing) * east;
	vec3 gc = vec3(
		n.y * d.z - n.z * d.y,
		n.z * d.x - n.x * d.z,
		n.x * d.y - n.y * d.x
	);
	float norm = length(gc);
	if (norm < EPSILON) {
		return vec3(0.0, 0.0, 1.0);
	}
	return gc / norm;
}

float ndistance(vec3 a, vec3 b) {
	return acos(clamp(dot(a, b), -1.0, 1.0));
}

float bearing_between(vec3 north, vec3 east, vec3 point) {
	float s_theta = dot(point, east);
	float c_theta = dot(point, north);
	float angle = atan(s_theta, c_theta);
	return angle >= 0.0 ? angle : angle + TWO_PI;
}

void main() {
	int ray_index = gl_VertexID;
	int city_count = textureSize(u_city_data, 0).x;
	if (city_count <= 0 || u_azimuth_sample_count <= 0) {
		out_tpays = 0.0;
		gl_Position = vec4(0.0);
		gl_PointSize = 1.0;
		return;
	}

	int city_index = ray_index / u_azimuth_sample_count;
	int sample_index = ray_index - city_index * u_azimuth_sample_count;
	if (city_index < 0 || city_index >= city_count) {
		out_tpays = 0.0;
		gl_Position = vec4(0.0);
		gl_PointSize = 1.0;
		return;
	}

	vec4 city_data = texelFetch(u_city_data, ivec2(city_index, 0), 0);
	int contour_index = int(round(city_data.z));
	if (contour_index < 0) {
		out_tpays = 1.0 / 0.0;
		gl_Position = vec4(0.0);
		gl_PointSize = 1.0;
		return;
	}

	vec4 contour_meta = texelFetch(u_contour_meta, ivec2(contour_index, 0), 0);
	int contour_offset = int(round(contour_meta.x));
	int contour_size = int(round(contour_meta.y));
	if (contour_size < 3) {
		out_tpays = 1.0 / 0.0;
		gl_Position = vec4(0.0);
		gl_PointSize = 1.0;
		return;
	}

	vec3 city_n = lon_lat_to_nvector(city_data.x, city_data.y);
	vec3 east = local_east(city_n);
	vec3 north = local_north(city_n, east);
	float bearing = float(sample_index) * TWO_PI / float(u_azimuth_sample_count);
	vec3 gc_normal = great_circle_normal(city_n, north, east, bearing);
	float half_sample_radians = 3.141592653589793 / float(u_azimuth_sample_count);
	float min_distance_radians = 1.0 / 0.0;

	for (int edge_idx = 0; edge_idx < 8192; edge_idx += 1) {
		if (edge_idx >= contour_size) {
			break;
		}
		int a_index = contour_offset + edge_idx;
		int b_index = contour_offset + ((edge_idx + 1) % contour_size);
		vec3 a = texelFetch(u_contour_nvectors, ivec2(a_index, 0), 0).xyz;
		vec3 b = texelFetch(u_contour_nvectors, ivec2(b_index, 0), 0).xyz;
		vec3 ab = b - a;
		float denom = dot(ab, gc_normal);
		if (abs(denom) < EPSILON) {
			continue;
		}
		float k = -dot(a, gc_normal) / denom;
		if (k < 0.0 || k > 1.0) {
			continue;
		}
		vec3 intersect = normalize(a + k * ab);
		float azimuth = bearing_between(north, east, intersect);
		float delta = azimuth - bearing;
		if (delta > 3.141592653589793) delta -= TWO_PI;
		if (delta < -3.141592653589793) delta += TWO_PI;
		if (abs(delta) > half_sample_radians) {
			continue;
		}
		float dist = ndistance(city_n, intersect);
		if (dist < min_distance_radians) {
			min_distance_radians = dist;
		}
	}

	out_tpays = min_distance_radians * EARTH_RADIUS_METERS;
	gl_Position = vec4(0.0);
	gl_PointSize = 1.0;
}
