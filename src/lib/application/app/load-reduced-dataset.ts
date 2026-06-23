import { ingestDataset, prepareDataset, type PreparedDataset } from '$lib/domain/data';
import { createReducedAppDataset } from './datasets';

/** Progress callback used while loading the reduced dataset. */
export type AppReducedDatasetLoadProgress = (phaseIndex: number) => void | Promise<void>;

/** Loads and prepares the built-in reduced dataset used by the app shell. */
export async function loadReducedAppDataset(
	onProgress?: AppReducedDatasetLoadProgress,
): Promise<PreparedDataset> {
	const source = createReducedAppDataset();
	await onProgress?.(0);
	const ingested = ingestDataset(source);
	await onProgress?.(1);
	const prepared = prepareDataset(ingested);
	await onProgress?.(2);
	await onProgress?.(3);
	return prepared;
}
