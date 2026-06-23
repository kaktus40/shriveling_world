/** Summary shown after an explicit dataset load. */
export interface DatasetLoadSummary {
	readonly datasetKey: string;
	readonly cityCount: number;
	readonly edgeCount: number;
	readonly countryCount: number | null;
	readonly errorCount: number;
	readonly warmingReady: boolean;
}
