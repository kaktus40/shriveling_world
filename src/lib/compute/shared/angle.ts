const PI = Math.PI;
const TWO_PI = 2 * Math.PI;

export function positiveModulo(value: number, modulus: number): number {
	const remainder = value % modulus;
	return remainder < 0 ? remainder + modulus : remainder;
}

export function positiveAngle(angleRadians: number): number {
	return positiveModulo(angleRadians, TWO_PI);
}

export function signedAngleDelta(angleRadians: number): number {
	return positiveModulo(angleRadians + PI, TWO_PI) - PI;
}

export function shiftAngleNear(angleRadians: number, referenceRadians: number): number {
	let shifted = angleRadians;
	while (shifted - referenceRadians > PI) {
		shifted -= TWO_PI;
	}
	while (referenceRadians - shifted > PI) {
		shifted += TWO_PI;
	}
	return shifted;
}

export function isAngleInsideContinuousInterval(angleRadians: number, minRadians: number, maxRadians: number): boolean {
	const centerRadians = (minRadians + maxRadians) / 2;
	const shifted = shiftAngleNear(angleRadians, centerRadians);
	return shifted >= minRadians && shifted <= maxRadians;
}
