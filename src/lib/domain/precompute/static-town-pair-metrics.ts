const TWO_PI = Math.PI * 2;

function clamp(value: number, minValue: number, maxValue: number): number {
	return Math.min(maxValue, Math.max(minValue, value));
}

function readCityPosition(cityNed2EcefMatrices: Float32Array, cityIndex: number): [number, number, number] {
	const offset = cityIndex * 16;
	return [
		cityNed2EcefMatrices[offset + 12] ?? 0,
		cityNed2EcefMatrices[offset + 13] ?? 0,
		cityNed2EcefMatrices[offset + 14] ?? 0,
	];
}

function normalize(vector: [number, number, number]): [number, number, number] {
	const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
	return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function toLatitudeLongitude(position: [number, number, number]): { readonly latitudeRadians: number; readonly longitudeRadians: number } {
	const unit = normalize(position);
	return {
		latitudeRadians: Math.asin(clamp(unit[1], -1, 1)),
		longitudeRadians: Math.atan2(unit[2], unit[0]),
	};
}

export function computePairDistanceAndAzimuthFromMatrices(
	cityNed2EcefMatrices: Float32Array,
	originCityIndex: number,
	destinationCityIndex: number,
): { readonly distanceRadians: number; readonly forwardAzimuthRadians: number } {
	const originPosition = readCityPosition(cityNed2EcefMatrices, originCityIndex);
	const destinationPosition = readCityPosition(cityNed2EcefMatrices, destinationCityIndex);
	const origin = toLatitudeLongitude(originPosition);
	const destination = toLatitudeLongitude(destinationPosition);
	const deltaLongitude = destination.longitudeRadians - origin.longitudeRadians;
	const sinOriginLatitude = Math.sin(origin.latitudeRadians);
	const sinDestinationLatitude = Math.sin(destination.latitudeRadians);
	const cosOriginLatitude = Math.cos(origin.latitudeRadians);
	const cosDestinationLatitude = Math.cos(destination.latitudeRadians);
	const centralAngle =
		sinOriginLatitude * sinDestinationLatitude +
		cosOriginLatitude * cosDestinationLatitude * Math.cos(deltaLongitude);
	const y = Math.sin(deltaLongitude) * Math.cos(destination.latitudeRadians);
	const x =
		Math.cos(origin.latitudeRadians) * Math.sin(destination.latitudeRadians) -
		Math.sin(origin.latitudeRadians) * Math.cos(destination.latitudeRadians) * Math.cos(deltaLongitude);
	const forwardAzimuth = (() => {
		const angle = Math.atan2(y, x);
		return angle >= 0 ? angle : angle + TWO_PI;
	})();
	return {
		distanceRadians: Math.acos(clamp(centralAngle, -1, 1)),
		forwardAzimuthRadians: forwardAzimuth,
	};
}

export function buildNeighborCandidateDataFromMatrices(
	cityNed2EcefMatrices: Float32Array,
	originCityIndex: number,
	cityCount: number,
	sectorCount: number,
): {
	destinationIndexes: number[];
	azimuths: number[];
	distances: number[];
	sectorIndexes: number[];
} {
	const destinationIndexes: number[] = [];
	const azimuths: number[] = [];
	const distances: number[] = [];
	const sectorIndexes: number[] = [];
	for (let destinationCityIndex = 0; destinationCityIndex < cityCount; destinationCityIndex += 1) {
		if (originCityIndex === destinationCityIndex) continue;
		const pair = computePairDistanceAndAzimuthFromMatrices(cityNed2EcefMatrices, originCityIndex, destinationCityIndex);
		destinationIndexes.push(destinationCityIndex);
		azimuths.push(pair.forwardAzimuthRadians);
		distances.push(pair.distanceRadians);
		sectorIndexes.push(Math.min(sectorCount - 1, Math.floor((pair.forwardAzimuthRadians * sectorCount) / TWO_PI)));
	}
	return { destinationIndexes, azimuths, distances, sectorIndexes };
}
