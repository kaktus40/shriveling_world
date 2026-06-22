/** Timing sample for a compute stage. */
export interface StageTimingSample {
	readonly stage: string;
	readonly startedAt: number;
	readonly completedAt: number;
	readonly durationMs: number;
}

/** Measures the duration of a synchronous or async stage. */
export async function measureStage<T>(
	stage: string,
	run: () => Promise<T> | T,
): Promise<{ result: T; sample: StageTimingSample }> {
	const startedAt = Date.now();
	const result = await Promise.resolve(run());
	const completedAt = Date.now();
	return {
		result,
		sample: {
			stage,
			startedAt,
			completedAt,
			durationMs: completedAt - startedAt,
		},
	};
}
