const PI: f32 = 3.1415926535897932384626433832795;
const TWO_PI: f32 = 6.283185307179586476925286766559;
const ANGULAR_EPSILON: f32 = 1e-6;

fn positive_angle(angle_radians: f32) -> f32 {
	var remainder = angle_radians % TWO_PI;
	if (remainder < 0.0) {
		remainder = remainder + TWO_PI;
	}
	return remainder;
}

fn positive_mod_i32(value: i32, modulus: i32) -> i32 {
	var remainder = value % modulus;
	if (remainder < 0) {
		remainder = remainder + modulus;
	}
	return remainder;
}

fn signed_angle_delta(angle_radians: f32) -> f32 {
	return positive_angle(angle_radians + PI) - PI;
}

fn shift_angle_near(angle_radians: f32, reference_radians: f32) -> f32 {
	var shifted = angle_radians;
	while (shifted - reference_radians > PI) {
		shifted = shifted - TWO_PI;
	}
	while (reference_radians - shifted > PI) {
		shifted = shifted + TWO_PI;
	}
	return shifted;
}

fn is_angle_inside_continuous_interval(angle_radians: f32, min_radians: f32, max_radians: f32) -> bool {
	let center_radians = (min_radians + max_radians) * 0.5;
	let shifted = shift_angle_near(angle_radians, center_radians);
	return shifted >= min_radians && shifted <= max_radians;
}
