import type { IngestedDataset, SourceDataset } from './types';

function assert(condition: boolean, message: string): void {
	if (!condition) {
		throw new Error(message);
	}
}

/** Validates the raw dataset structure and preserves the source records. */
export function ingestDataset(source: SourceDataset): IngestedDataset {
	assert(source.datasetKey.trim().length > 0, 'datasetKey must not be empty');
	assert(source.cities.length > 0, 'dataset must contain at least one city');

	const seenCodes = new Set<string>();
	for (const city of source.cities) {
		assert(city.code.trim().length > 0, 'city code must not be empty');
		assert(!seenCodes.has(city.code), `duplicate city code: ${city.code}`);
		seenCodes.add(city.code);
	}

	for (const edge of source.edges) {
		assert(seenCodes.has(edge.originCode), `unknown origin city code: ${edge.originCode}`);
		assert(seenCodes.has(edge.destinationCode), `unknown destination city code: ${edge.destinationCode}`);
	}

	return {
		datasetKey: source.datasetKey.trim(),
		cities: source.cities.map((city) => ({
			...city,
			code: city.code.trim(),
			name: city.name.trim(),
		})),
		edges: source.edges.map((edge) => ({
			...edge,
			originCode: edge.originCode.trim(),
			destinationCode: edge.destinationCode.trim(),
		})),
	};
}

