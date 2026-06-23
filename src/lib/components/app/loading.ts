/** One step shown while a dataset is being loaded explicitly. */
export interface LoadingStep {
	readonly label: string;
	readonly detail: string;
	readonly state: 'done' | 'active' | 'pending';
}
