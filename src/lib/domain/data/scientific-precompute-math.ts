/**
 * Computes the scientific transport alpha based on maximum available speed and target speed.
 * Formula: alpha = atan(sqrt((maxSpeed / speed)^2 - 1))
 */
export function computeTransportAlpha(maxSpeed: number, speed: number): number {
	if (speed <= 0) {
		return Math.PI / 2; // Maximum steepness if there is no speed
	}
	const ratio = maxSpeed / speed;
	const squaredDiff = ratio * ratio - 1;
	// Max with 0 to prevent issues from float precision (like ratio slightly < 1)
	const angle = Math.atan(Math.sqrt(Math.max(0, squaredDiff)));
	return angle;
}
