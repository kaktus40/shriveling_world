import { pointInRing } from '../../geojson/geometry';
import type { CountryContour, LonLatRadians } from '../../geojson/types';
import { EARTH_RADIUS_METERS } from '../../../compute/shared/constants';

const TWO_PI = Math.PI * 2;
const EPSILON = 1e-10;

export interface TpaysCpuInput {
	readonly cityLonLatRadians: Float32Array;
	readonly cityCount: number;
	readonly contours: readonly CountryContour[];
	readonly countryContourNVectorBuffer: Float32Array;
	readonly countryContourOffsets: Int32Array;
	readonly countryContourSizes: Int32Array;
	readonly azimuthSampleCount: number;
}

function lonLatRadiansToNVector(lon: number, lat: number): [number, number, number] {
	const cosLat = Math.cos(lat);
	return [cosLat * Math.cos(lon), cosLat * Math.sin(lon), Math.sin(lat)];
}

function localReferential(n: [number, number, number]): {
	north: [number, number, number];
	east: [number, number, number];
} {
	const eastNorm = Math.hypot(-n[1], n[0]);
	const east: [number, number, number] =
		eastNorm > EPSILON
			? [-n[1] / eastNorm, n[0] / eastNorm, 0]
			: [1, 0, 0];
	const north: [number, number, number] = [
		n[1] * east[2] - n[2] * east[1],
		n[2] * east[0] - n[0] * east[2],
		n[0] * east[1] - n[1] * east[0],
	];
	return { north, east };
}

function greatCircleNormal(
	n: [number, number, number],
	north: [number, number, number],
	east: [number, number, number],
	bearing: number,
): [number, number, number] {
	const d0 = Math.cos(bearing) * north[0] + Math.sin(bearing) * east[0];
	const d1 = Math.cos(bearing) * north[1] + Math.sin(bearing) * east[1];
	const d2 = Math.cos(bearing) * north[2] + Math.sin(bearing) * east[2];
	const gc0 = n[1] * d2 - n[2] * d1;
	const gc1 = n[2] * d0 - n[0] * d2;
	const gc2 = n[0] * d1 - n[1] * d0;
	const gcnorm = Math.hypot(gc0, gc1, gc2);
	if (gcnorm < EPSILON) return [0, 0, 1];
	return [gc0 / gcnorm, gc1 / gcnorm, gc2 / gcnorm];
}

function ndistance(a: [number, number, number], b: [number, number, number]): number {
	let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
	if (dot > 1) dot = 1;
	if (dot < -1) dot = -1;
	return Math.acos(dot);
}

function bearingBetween(
	north: [number, number, number],
	east: [number, number, number],
	point: [number, number, number],
): number {
	const sTheta = point[0] * east[0] + point[1] * east[1] + point[2] * east[2];
	const cTheta = point[0] * north[0] + point[1] * north[1] + point[2] * north[2];
	const angle = Math.atan2(sTheta, cTheta);
	return angle >= 0 ? angle : angle + TWO_PI;
}

function buildCityToContourMap(
	cityLonLatRadians: Float32Array,
	cityCount: number,
	contours: readonly CountryContour[],
): Int32Array {
	const map = new Int32Array(cityCount);
	map.fill(-1);
	for (let cityIdx = 0; cityIdx < cityCount; cityIdx += 1) {
		const cityPoint: LonLatRadians = [cityLonLatRadians[cityIdx * 2], cityLonLatRadians[cityIdx * 2 + 1]];
		for (let contourIdx = 0; contourIdx < contours.length; contourIdx += 1) {
			const ring = contours[contourIdx]?.ring;
			if (ring && pointInRing(cityPoint, ring)) {
				map[cityIdx] = contourIdx;
				break;
			}
		}
	}
	return map;
}

export function computeTpaysCpu(input: TpaysCpuInput): Float32Array {
	const { cityCount, contours, countryContourNVectorBuffer, countryContourOffsets, countryContourSizes, azimuthSampleCount } =
		input;
	const cityLonLatRadians = input.cityLonLatRadians;
	const rayCount = cityCount * azimuthSampleCount;
	const tPays = new Float32Array(rayCount);
	tPays.fill(Infinity);

	const cityToContour = buildCityToContourMap(cityLonLatRadians, cityCount, contours);

	const cityNVectors: [number, number, number][] = [];
	const cityReferentials: { north: [number, number, number]; east: [number, number, number] }[] = [];

	for (let cityIdx = 0; cityIdx < cityCount; cityIdx += 1) {
		const lon = cityLonLatRadians[cityIdx * 2];
		const lat = cityLonLatRadians[cityIdx * 2 + 1];
		const nvec = lonLatRadiansToNVector(lon, lat);
		cityNVectors.push(nvec);
		cityReferentials.push(localReferential(nvec));
	}

	for (let cityIdx = 0; cityIdx < cityCount; cityIdx += 1) {
		const contourIdx = cityToContour[cityIdx];
		if (contourIdx < 0) continue;

		const cityN = cityNVectors[cityIdx];
		const { north, east } = cityReferentials[cityIdx];

		const contourOffset = countryContourOffsets[contourIdx];
		const contourSize = countryContourSizes[contourIdx];

		if (contourSize < 3) continue;

		const halfSampleRadians = Math.PI / azimuthSampleCount;



		for (let sampleIdx = 0; sampleIdx < azimuthSampleCount; sampleIdx += 1) {
			const bearing = (sampleIdx * TWO_PI) / azimuthSampleCount;
			const gcNormal = greatCircleNormal(cityN, north, east, bearing);

			let minDistanceRadians = Infinity;

			for (let edgeIdx = 0; edgeIdx < contourSize; edgeIdx += 1) {
				const aOffset = (contourOffset + edgeIdx) * 4;
				const bOffset = (contourOffset + ((edgeIdx + 1) % contourSize)) * 4;

				const a: [number, number, number] = [
					countryContourNVectorBuffer[aOffset],
					countryContourNVectorBuffer[aOffset + 1],
					countryContourNVectorBuffer[aOffset + 2],
				];
				const b: [number, number, number] = [
					countryContourNVectorBuffer[bOffset],
					countryContourNVectorBuffer[bOffset + 1],
					countryContourNVectorBuffer[bOffset + 2],
				];

				const dx = b[0] - a[0];
				const dy = b[1] - a[1];
				const dz = b[2] - a[2];

				const denom = dx * gcNormal[0] + dy * gcNormal[1] + dz * gcNormal[2];
				if (Math.abs(denom) < EPSILON) continue;

				const k = -(a[0] * gcNormal[0] + a[1] * gcNormal[1] + a[2] * gcNormal[2]) / denom;
				if (k < 0 || k > 1) continue;

				const ix = a[0] + k * dx;
				const iy = a[1] + k * dy;
				const iz = a[2] + k * dz;
				const iNorm = Math.hypot(ix, iy, iz);
				if (iNorm < EPSILON) continue;
				const intersect: [number, number, number] = [ix / iNorm, iy / iNorm, iz / iNorm];

				const az = bearingBetween(north, east, intersect);
				let delta = az - bearing;
				if (delta > Math.PI) delta -= TWO_PI;
				if (delta < -Math.PI) delta += TWO_PI;
				if (Math.abs(delta) > halfSampleRadians) continue;

				const dist = ndistance(cityN, intersect);
				if (dist < minDistanceRadians) {
					minDistanceRadians = dist;
				}
			}

			if (Number.isFinite(minDistanceRadians)) {
				tPays[cityIdx * azimuthSampleCount + sampleIdx] = minDistanceRadians * EARTH_RADIUS_METERS;
			}
		}
	}

	return tPays;
}
