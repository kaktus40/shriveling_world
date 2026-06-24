const PI: f32 = 3.1415926535897932384626433832795;
const ECKERT_CONST: f32 = 2.26750802723822639138;
const ECKERT_ITERATION: i32 = 40;

const EXCKERT_DELTA_CONST: f32 = 2.57079632679489661923;

fn delta_eckert(theta: f32, phi: f32) -> f32 {
	return -(theta + sin(theta) - EXCKERT_DELTA_CONST * sin(phi)) /
		(1.0 + cos(theta));
}

fn project_globe(pos: vec3<f32>, globeRadius: f32, earthRadius: f32) -> vec3<f32> {
	let radius = (earthRadius + pos.z) / earthRadius * globeRadius;
	return vec3<f32>(
		cos(pos.x) * radius * cos(pos.y),
		sin(pos.y) * radius,
		sin(pos.x) * radius * cos(pos.y),
	);
}

fn project_equirectangular(pos: vec3<f32>, globeRadius: f32, earthRadius: f32, reference: vec3<f32>, zzCoeff: f32) -> vec3<f32> {
	return vec3<f32>(
		(pos.x - reference.x) * cos(reference.y) * globeRadius,
		(pos.y - reference.y) * globeRadius,
		(pos.z - reference.z) / earthRadius * globeRadius * zzCoeff,
	);
}

fn project_mercator(pos: vec3<f32>, globeRadius: f32, earthRadius: f32, lambda0: f32, zzCoeff: f32) -> vec3<f32> {
	return vec3<f32>(
		(pos.x - lambda0) * globeRadius,
		log(tan(PI / 4.0 + pos.y / 2.0)) * globeRadius,
		pos.z / earthRadius * globeRadius * zzCoeff,
	);
}

fn project_winkel_tripel(pos: vec3<f32>, globeRadius: f32, earthRadius: f32, reference: vec3<f32>, zzCoeff: f32) -> vec3<f32> {
	let cosPhi = cos(pos.y);
	let sinPhi = sin(pos.y);
	let alpha = acos(cosPhi * cos(pos.x / 2.0));
	let cardinalAlpha = select(sin(alpha) / alpha, 1.0, abs(alpha) < 0.0000001);
	return vec3<f32>(
		((pos.x - reference.x) * cos(reference.y) + 2.0 * cosPhi * sin(pos.x / 2.0) / cardinalAlpha) * globeRadius / 2.0,
		((pos.y - reference.y) + sinPhi / cardinalAlpha) * globeRadius / 2.0,
		(pos.z - reference.z) / earthRadius * globeRadius * zzCoeff,
	);
}

fn project_eckert_vi(pos: vec3<f32>, globeRadius: f32, earthRadius: f32, reference: vec3<f32>, zzCoeff: f32) -> vec3<f32> {
	var theta = reference.y;
	var i: i32 = 0;
	for (i = 0; i < ECKERT_ITERATION; i = i + 1) {
		theta = theta + delta_eckert(theta, pos.y);
	}
	return vec3<f32>(
		(pos.x - reference.x) * (1.0 + cos(theta)) / ECKERT_CONST * globeRadius,
		2.0 * theta / ECKERT_CONST * globeRadius,
		(pos.z - reference.z) / earthRadius * globeRadius * zzCoeff,
	);
}

fn project_van_der_grinten_i(pos: vec3<f32>, globeRadius: f32, earthRadius: f32, reference: vec3<f32>, zzCoeff: f32) -> vec3<f32> {
	var result = vec3<f32>(0.0);
	result.z = (pos.z - reference.z) / earthRadius * globeRadius * zzCoeff;
	let theta = asin(abs(2.0 * pos.y / PI));
	if (abs(pos.x - reference.x) < 0.000001 || abs(theta - PI / 2.0) < 0.000001) {
		result.y = sign(pos.y) * PI * globeRadius * tan(theta / 2.0);
	} else if (abs(pos.y) < 0.000001) {
		result.x = (pos.x - reference.x) * globeRadius;
	} else {
		let A = 0.5 * abs(PI / (pos.x - reference.x) - (pos.x - reference.x) / PI);
		let sinTheta = sin(theta);
		let cosTheta = cos(theta);
		let G = cosTheta / (sinTheta + cosTheta - 1.0);
		let P = G * (2.0 / sinTheta - 1.0);
		let Q = A * A + G;
		let A_A = A * A;
		let P_P = P * P;
		let denominateur = P_P + A_A;
		result.x = sign(pos.x - reference.x) * PI * globeRadius / denominateur *
			(A * (G - P_P) +
			sqrt(max(0.0, pow(A * (G - P_P), 2.0) - (P_P + A_A) * (G * G - P_P))));
		result.y = sign(pos.y) * PI * globeRadius / denominateur *
			abs(P * Q - A * sqrt(max(0.0, (A_A + 1.0) * denominateur - Q * Q)));
	}
	return result;
}

fn project_conic_equidistant(pos: vec3<f32>, globeRadius: f32, earthRadius: f32, reference: vec3<f32>, standardParallel1: f32, standardParallel2: f32, zzCoeff: f32) -> vec3<f32> {
	let n = (cos(standardParallel1) - cos(standardParallel2)) /
		(standardParallel2 - standardParallel1);
	let G = cos(standardParallel1) / n + standardParallel1;
	let rho0 = G - reference.y;
	let theta = n * (pos.x - reference.x);
	let rho = G - pos.y;
	return vec3<f32>(
		rho * sin(theta) * globeRadius,
		(rho0 - rho * cos(theta)) * globeRadius,
		(pos.z - reference.z) / earthRadius * globeRadius * zzCoeff,
	);
}

fn project_display(
	pos: vec3<f32>,
	globeRadius: f32,
	earthRadius: f32,
	referenceStart: vec3<f32>,
	standardParallel1Start: f32,
	standardParallel2Start: f32,
	zzCoeffStart: f32,
	referenceEnd: vec3<f32>,
	standardParallel1End: f32,
	standardParallel2End: f32,
	zzCoeffEnd: f32,
	projectionInit: i32,
	projectionEnd: i32,
	percent: f32,
) -> vec3<f32> {
	var initVec: vec3<f32>;
	var endVec: vec3<f32>;
	if (projectionInit == 0) {
		initVec = project_globe(pos, globeRadius, earthRadius);
	} else if (projectionInit == 1) {
		initVec = project_equirectangular(pos, globeRadius, earthRadius, referenceStart, zzCoeffStart);
	} else if (projectionInit == 2) {
		initVec = project_mercator(pos, globeRadius, earthRadius, referenceStart.x, zzCoeffStart);
	} else if (projectionInit == 3) {
		initVec = project_winkel_tripel(pos, globeRadius, earthRadius, referenceStart, zzCoeffStart);
	} else if (projectionInit == 4) {
		initVec = project_eckert_vi(pos, globeRadius, earthRadius, referenceStart, zzCoeffStart);
	} else if (projectionInit == 5) {
		initVec = project_van_der_grinten_i(pos, globeRadius, earthRadius, referenceStart, zzCoeffStart);
	} else {
		initVec = project_conic_equidistant(pos, globeRadius, earthRadius, referenceStart, standardParallel1Start, standardParallel2Start, zzCoeffStart);
	}
	if (projectionEnd == 0) {
		endVec = project_globe(pos, globeRadius, earthRadius);
	} else if (projectionEnd == 1) {
		endVec = project_equirectangular(pos, globeRadius, earthRadius, referenceEnd, zzCoeffEnd);
	} else if (projectionEnd == 2) {
		endVec = project_mercator(pos, globeRadius, earthRadius, referenceEnd.x, zzCoeffEnd);
	} else if (projectionEnd == 3) {
		endVec = project_winkel_tripel(pos, globeRadius, earthRadius, referenceEnd, zzCoeffEnd);
	} else if (projectionEnd == 4) {
		endVec = project_eckert_vi(pos, globeRadius, earthRadius, referenceEnd, zzCoeffEnd);
	} else if (projectionEnd == 5) {
		endVec = project_van_der_grinten_i(pos, globeRadius, earthRadius, referenceEnd, zzCoeffEnd);
	} else {
		endVec = project_conic_equidistant(pos, globeRadius, earthRadius, referenceEnd, standardParallel1End, standardParallel2End, zzCoeffEnd);
	}
	return mix(initVec, endVec, percent / 100.0);
}

fn ecef_to_geographic(pos: vec3<f32>, earthRadius: f32) -> vec3<f32> {
	let radius = length(pos);
	if (radius <= 0.0) {
		return vec3<f32>(0.0);
	}
	let longitude = atan2(pos.y, pos.x);
	let latitude = asin(clamp(pos.z / radius, -1.0, 1.0));
	return vec3<f32>(longitude, latitude, radius - earthRadius);
}

fn project_display_from_ecef(
	pos: vec3<f32>,
	globeRadius: f32,
	earthRadius: f32,
	referenceStart: vec3<f32>,
	standardParallel1Start: f32,
	standardParallel2Start: f32,
	zzCoeffStart: f32,
	referenceEnd: vec3<f32>,
	standardParallel1End: f32,
	standardParallel2End: f32,
	zzCoeffEnd: f32,
	projectionInit: i32,
	projectionEnd: i32,
	percent: f32,
) -> vec3<f32> {
	let geographic = ecef_to_geographic(pos, earthRadius);
	return project_display(
		geographic,
		globeRadius,
		earthRadius,
		referenceStart,
		standardParallel1Start,
		standardParallel2Start,
		zzCoeffStart,
		referenceEnd,
		standardParallel1End,
		standardParallel2End,
		zzCoeffEnd,
		projectionInit,
		projectionEnd,
		percent,
	);
}
