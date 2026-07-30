/** Tracks the year currently warming in the UI. */
export interface WarmingYearTracker {
	begin(year: number | null): number;
	settle(token: number): void;
	get(): number | null;
}

/** Creates a tiny race-safe tracker for the currently warming year. */
export function createWarmingYearTracker(onChange?: (year: number | null) => void): WarmingYearTracker {
	let warmingYear: number | null = null;
	let token = 0;

	return {
		begin(year: number | null): number {
			if (year === null) {
				warmingYear = null;
				onChange?.(warmingYear);
				return token;
			}
			token += 1;
			warmingYear = year;
			onChange?.(warmingYear);
			return token;
		},
		settle(requestToken: number): void {
			if (requestToken === token) {
				warmingYear = null;
				onChange?.(warmingYear);
			}
		},
		get(): number | null {
			return warmingYear;
		},
	};
}
