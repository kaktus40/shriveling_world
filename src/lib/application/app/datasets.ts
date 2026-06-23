import { ingestDataset, prepareDataset, type PreparedDataset, type SourceDataset } from '$lib/domain/data';

/** Reduced dataset used by the app shell to validate the explicit loading flow. */
export const REDUCED_APP_DATASET_KEY = 'demo-reduced';

/** Creates the built-in reduced dataset for the app shell. */
export function createReducedAppDataset(): SourceDataset {
	return {
		datasetKey: REDUCED_APP_DATASET_KEY,
		cities: [
			{
				code: 'AMS',
				name: 'Amsterdam',
				latitudeDegrees: 52.3676,
				longitudeDegrees: 4.9041,
				yearlyRoadAlphaDegrees: { 2024: 8, 2025: 9 },
			},
			{
				code: 'BRU',
				name: 'Brussels',
				latitudeDegrees: 50.8503,
				longitudeDegrees: 4.3517,
				yearlyRoadAlphaDegrees: { 2024: 10, 2025: 12 },
			},
		],
		edges: [{ originCode: 'AMS', destinationCode: 'BRU' }],
	};
}

/** Ingests and prepares the reduced app dataset. */
export function loadReducedAppDataset(): PreparedDataset {
	return prepareDataset(ingestDataset(createReducedAppDataset()));
}
