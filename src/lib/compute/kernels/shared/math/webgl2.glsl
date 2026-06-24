#define PI 3.1415926535897932384626433832795
#define TWO_PI 6.283185307179586476925286766559
#define ANGULAR_EPSILON 1e-6

float positive_angle(float angleRadians) {
	float remainder = mod(angleRadians, TWO_PI);
	if (remainder < 0.0) {
		remainder += TWO_PI;
	}
	return remainder;
}

int positive_mod_i32(int value, int modulus) {
	int remainder = value % modulus;
	if (remainder < 0) {
		remainder += modulus;
	}
	return remainder;
}

float signed_angle_delta(float angleRadians) {
	return positive_angle(angleRadians + PI) - PI;
}

float shift_angle_near(float angleRadians, float referenceRadians) {
	float shifted = angleRadians;
	while (shifted - referenceRadians > PI) {
		shifted -= TWO_PI;
	}
	while (referenceRadians - shifted > PI) {
		shifted += TWO_PI;
	}
	return shifted;
}

bool is_angle_inside_continuous_interval(float angleRadians, float minRadians, float maxRadians) {
	float centerRadians = (minRadians + maxRadians) * 0.5;
	float shifted = shift_angle_near(angleRadians, centerRadians);
	return shifted >= minRadians && shifted <= maxRadians;
}
