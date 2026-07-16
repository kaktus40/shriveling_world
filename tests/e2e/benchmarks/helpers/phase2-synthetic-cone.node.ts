import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function readSyntheticDatasetFiles(targetDir: string): { name: string; text: string }[] {
	return ['cities.csv', 'transport_modes.csv', 'transport_mode_speed.csv', 'transport_network.csv', 'population.csv', 'countries.geojson']
		.map((name) => ({ name, text: readFileSync(resolve(targetDir, name), 'utf8') }));
}

export async function ensureSynthetic5000Dataset(
	targetDir: string,
	cityCountPerCountry: number,
	minEdgesPerCity: number,
	maxEdgesPerCity: number,
	airEdgeRatio: number,
	seed: number,
): Promise<void> {
	const scriptUrl = pathToFileURL(resolve(process.cwd(), 'scripts', 'generate-synthetic-dataset.mjs')).href;
	const { generateSyntheticDataset, exportDatasetToFiles } = await import(scriptUrl);
	const dataset = generateSyntheticDataset(cityCountPerCountry, minEdgesPerCity, maxEdgesPerCity, airEdgeRatio, seed);
	const edgeCounts = new Map<number, number>();
	for (const edge of dataset.edges) {
		edgeCounts.set(edge.originIndex, (edgeCounts.get(edge.originIndex) ?? 0) + 1);
	}
	for (let cityIndex = 0; cityIndex < dataset.cities.length; cityIndex += 1) {
		const count = edgeCounts.get(cityIndex) ?? 0;
		if (count < minEdgesPerCity) {
			throw new Error(`synthetic dataset city ${cityIndex} has only ${count} edges`);
		}
	}
	await exportDatasetToFiles(dataset, targetDir);
}
