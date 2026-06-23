import type { IngestedDataset, PreparedDataset, PreparedCity, PreparedEdge } from './types';

function degreesToRadians(value: number): number {
	return (value * Math.PI) / 180;
}

function createYearValues(cities: readonly { readonly yearlyRoadAlphaDegrees?: Readonly<Record<number, number>> }[]): number[] {
	const years = new Set<number>();
	for (const city of cities) {
		for (const yearKey of Object.keys(city.yearlyRoadAlphaDegrees ?? {})) {
			years.add(Number(yearKey));
		}
	}
	return Array.from(years.values()).sort((left, right) => left - right);
}

/** Converts the ingested dataset into stable, index-based structures. */
export function prepareDataset(dataset: IngestedDataset): PreparedDataset {
	const sortedCities = [...dataset.cities].sort((left, right) => left.code.localeCompare(right.code));
	const cityIndexByCode = new Map<string, number>();
	const cities: PreparedCity[] = sortedCities.map((city, cityIndex) => {
		cityIndexByCode.set(city.code, cityIndex);
		return {
			cityIndex,
			code: city.code,
			name: city.name,
			latitudeRadians: degreesToRadians(city.latitudeDegrees),
			longitudeRadians: degreesToRadians(city.longitudeDegrees),
		};
	});

	const edges: PreparedEdge[] = dataset.edges.map((edge) => ({
		originCityIndex: cityIndexByCode.get(edge.originCode) ?? 0,
		destinationCityIndex: cityIndexByCode.get(edge.destinationCode) ?? 0,
	}));

	const yearlyRoadAlphaRadians = new Map<number, Float32Array>();
	for (const year of createYearValues(dataset.cities)) {
		const values = new Float32Array(cities.length);
		for (const city of dataset.cities) {
			const cityIndex = cityIndexByCode.get(city.code);
			if (cityIndex === undefined) {
				continue;
			}
			const alphaDegrees = city.yearlyRoadAlphaDegrees?.[year];
			values[cityIndex] = degreesToRadians(alphaDegrees ?? 0);
		}
		yearlyRoadAlphaRadians.set(year, values);
	}

	return {
		datasetKey: dataset.datasetKey,
		cities,
		edges,
		cityIndexByCode,
		cityLonLatRadians: Float32Array.from(
			cities.flatMap((city) => [city.longitudeRadians, city.latitudeRadians]),
		),
		yearlyRoadAlphaRadians,
		yearValues: createYearValues(dataset.cities),
	};
}

