/** One step shown while a dataset is being loaded explicitly. */
export interface LoadingStep {
	readonly label: string;
	readonly detail: string;
	readonly state: 'done' | 'active' | 'pending';
}

/** Diagnostic emitted while loading or parsing a dataset. */
export interface LoadingIssue {
	readonly level: 'warning' | 'error';
	readonly message: string;
	readonly source?: string;
}

/** Aggregated issue summary used to compact repeated diagnostics. */
export interface LoadingIssueSummary {
	readonly level: 'warning' | 'error';
	readonly message: string;
	readonly count: number;
}

/** Grouped diagnostics used by the loading modal. */
export interface LoadingIssueGroup {
	readonly source: string;
	readonly warnings: number;
	readonly errors: number;
	readonly totalCount: number;
	readonly summaries: readonly LoadingIssueSummary[];
	readonly items: readonly LoadingIssue[];
}
