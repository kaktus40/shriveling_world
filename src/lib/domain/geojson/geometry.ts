import type { LonLatRadians } from './types';

/** Degrees to radians conversion helper. */
export function degreesToRadians(value: number): number {
	return (value * Math.PI) / 180;
}

/** Removes the closing vertex of a GeoJSON ring when present. */
export function openRing(ring: readonly LonLatRadians[]): LonLatRadians[] {
	if (ring.length <= 1) {
		return [...ring];
	}
	const first = ring[0];
	const last = ring[ring.length - 1];
	if (first && last && first[0] === last[0] && first[1] === last[1]) {
		return ring.slice(0, -1);
	}
	return [...ring];
}

/** Densifies a ring by inserting intermediate points on long segments. */
export function densifyRing(ring: readonly LonLatRadians[], maxSegmentRadians: number): LonLatRadians[] {
	const points: LonLatRadians[] = [];
	const source = openRing(ring);
	if (source.length === 0) {
		return points;
	}
	for (let index = 0; index < source.length; index += 1) {
		const start = source[index] ?? source[0];
		const end = source[(index + 1) % source.length] ?? source[0];
		points.push(start);
		const segmentCount = Math.max(1, Math.ceil(distanceRadians(start, end) / maxSegmentRadians));
		for (let step = 1; step < segmentCount; step += 1) {
			const t = step / segmentCount;
			points.push(interpolateLonLat(start, end, t));
		}
	}
	return points;
}

/** Generates a Fibonacci lattice inside the bounding box of a ring. */
export function fibonacciLattice(spacingRadians: number, [lonMin, lonMax, latMin, latMax]: number[]): LonLatRadians[] {
	const safeSpacingRadians = Math.max(Math.PI / 360, spacingRadians);
	const numPoints = Math.max(1, Math.round(((2 * Math.PI) / safeSpacingRadians) ** 2 / Math.PI));
	const goldenRatio = (1 + Math.sqrt(5)) / 2;
	const getLongitude = (index: number): number => (((index / goldenRatio) * 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
	const getLatitude = (index: number): number => Math.acos((2 * index) / numPoints - 1) - Math.PI / 2;
	const getLatitudeIndex = (latitude: number): number =>
		(numPoints * (Math.cos(latitude + Math.PI / 2) + 1)) / 2;

	const indexRange: readonly [number, number] = [
		latMax !== undefined ? Math.ceil(getLatitudeIndex(latMax)) : 0,
		latMin !== undefined ? Math.floor(getLatitudeIndex(latMin)) : numPoints - 1,
	];

	let longitudeInRange: (longitude: number) => boolean;
	if (lonMin === undefined && lonMax === undefined) {
		longitudeInRange = () => true;
	} else if (lonMin === undefined) {
		longitudeInRange = (longitude) => longitude <= (lonMax ?? 0);
	} else if (lonMax === undefined) {
		longitudeInRange = (longitude) => longitude >= lonMin;
	} else if (lonMax >= lonMin) {
		longitudeInRange = (longitude) => longitude >= lonMin && longitude <= lonMax;
	} else {
		longitudeInRange = (longitude) => longitude >= lonMin || longitude <= lonMax;
	}

	const points: LonLatRadians[] = [];
	for (let index = indexRange[0]; index <= indexRange[1]; index += 1) {
		const longitude = getLongitude(index);
		if (longitudeInRange(longitude)) {
			points.push([longitude, getLatitude(index)]);
		}
	}
	return points;
}

/** Generates a Fibonacci-driven set of interior points for polygon triangulation. */
export function generateInteriorPoints(ring: readonly LonLatRadians[], spacingRadians: number): LonLatRadians[] {
	if (ring.length < 3) {
		return [];
	}
	const longitudeValues = ring.map(([longitude]) => longitude);
	const latitudeValues = ring.map(([, latitude]) => latitude);
	const boundingBox: number[] = [
		Math.min(...longitudeValues),
		Math.max(...longitudeValues),
		Math.min(...latitudeValues),
		Math.max(...latitudeValues),
	];
	return fibonacciLattice(spacingRadians, boundingBox).filter((point) => pointInRing(point, ring));
}

/** Tests whether one point lies in the given ring. */
export function pointInRing(point: LonLatRadians, ring: readonly LonLatRadians[]): boolean {
	let inside = false;
	for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
		const current = ring[index];
		const previousPoint = ring[previous];
		if (!current || !previousPoint) {
			continue;
		}
		const intersects =
			(current[1] > point[1]) !== (previousPoint[1] > point[1]) &&
			point[0] <
				((previousPoint[0] - current[0]) * (point[1] - current[1])) /
					(previousPoint[1] - current[1] || 1) +
				current[0];
		if (intersects) {
			inside = !inside;
		}
	}
	return inside;
}

/** Computes the centroid of one triangle expressed as vertex indexes. */
export function triangleCentroid(
	points: readonly LonLatRadians[],
	indexA: number,
	indexB: number,
	indexC: number,
): LonLatRadians {
	const a = points[indexA] ?? [0, 0];
	const b = points[indexB] ?? [0, 0];
	const c = points[indexC] ?? [0, 0];
	return [
		(a[0] + b[0] + c[0]) / 3,
		(a[1] + b[1] + c[1]) / 3,
	];
}

/** Converts geographic positions to a flattened n-vector buffer. */
export function buildNVectorBuffer(ring: readonly LonLatRadians[]): Float32Array {
	const buffer = new Float32Array(ring.length * 4);
	ring.forEach(([longitude, latitude], index) => {
		const cosLatitude = Math.cos(latitude);
		const x = cosLatitude * Math.cos(longitude);
		const y = cosLatitude * Math.sin(longitude);
		const z = Math.sin(latitude);
		const offset = index * 4;
		buffer[offset] = x;
		buffer[offset + 1] = y;
		buffer[offset + 2] = z;
		buffer[offset + 3] = 0;
	});
	return buffer;
}

function distanceRadians(a: LonLatRadians, b: LonLatRadians): number {
	const deltaLongitude = b[0] - a[0];
	const sinA = Math.sin(a[1]);
	const sinB = Math.sin(b[1]);
	const cosA = Math.cos(a[1]);
	const cosB = Math.cos(b[1]);
	const centralAngle = sinA * sinB + cosA * cosB * Math.cos(deltaLongitude);
	return Math.acos(Math.min(1, Math.max(-1, centralAngle)));
}

function interpolateLonLat(a: LonLatRadians, b: LonLatRadians, t: number): LonLatRadians {
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
