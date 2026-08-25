export const PROFILE_NAMES = ['webgl2', 'webgpu'] as const;
export const COMPARISON_PROFILE_NAMES = [...PROFILE_NAMES, 'cpu'] as const;
export const ALGORITHM_NAMES = ['bidirectional', 'exhaustive'] as const;
export const RESTRICTION_MODES = ['raw', 'country-only', 'cones-only', 'country-and-cones'] as const;

export type ProfileName = typeof PROFILE_NAMES[number];
export type ComparisonProfileName = typeof COMPARISON_PROFILE_NAMES[number];
export type AlgorithmName = typeof ALGORITHM_NAMES[number];
export type RestrictionMode = typeof RESTRICTION_MODES[number];
export type StageName = 'pipeline-prepare' | 'curves' | 'fused-cones' | 'final-cones' | 'total';

export interface MemorySample {
	readonly startBytes: number;
	readonly peakBytes: number;
	readonly endBytes: number;
	readonly deltaBytes: number;
}

export interface StageDurations {
	readonly pipelinePrepareMs: number;
	readonly curvesMs: number;
	readonly fusedConesMs: number;
	readonly finalConesMs: number;
	readonly totalMs: number;
}

export interface RunSample {
	readonly year: number;
	readonly coneLengthMeters: number;
	readonly restrictionMode: RestrictionMode;
	readonly profile: ProfileName;
	readonly algorithm: AlgorithmName;
	readonly stabilityLimit: number;
	readonly stageDurations: StageDurations;
	readonly fusedConesCount: number;
	readonly finalGeometryCount: number;
	readonly descriptorBuildFloat32Ms?: number;
	readonly descriptorBuildNativeMs?: number;
	readonly finalConesNativeMs?: number;
	readonly cpuOracleMs?: number;
	readonly gpuTimings?: { readonly fusedConesGpuMs: number; readonly finalConesGpuMs: number };
	readonly memory: MemorySample;
}

export interface DiffStats {
	readonly sampleCount: number;
	readonly mismatchCount: number;
	readonly maxAbs: number;
	readonly meanAbs: number;
	readonly stdDevAbs: number;
	readonly firstMismatchIndex: number | null;
}

export interface ComparisonSample {
	readonly kind: 'profile' | 'algorithm' | 'cpu';
	readonly stage: 'fused-cones' | 'intersections-debug-neighbor' | 'intersections-debug-face' | 'intersections-debug-tested' | 'final-cones';
	readonly year: number;
	readonly coneLengthMeters: number;
	readonly restrictionMode: RestrictionMode;
	readonly profile: ComparisonProfileName;
	readonly otherProfile: ComparisonProfileName;
	readonly algorithm: AlgorithmName;
	readonly otherAlgorithm: AlgorithmName;
	readonly stabilityLimit: number;
	readonly otherStabilityLimit: number;
	readonly stats: DiffStats;
}

export interface AggregateDurationRow {
	readonly restrictionMode: RestrictionMode;
	readonly profile: ProfileName;
	readonly algorithm: AlgorithmName;
	readonly stabilityLimit: number;
	readonly stage: StageName;
	readonly coneLengthMeters: number;
	readonly minMs: number;
	readonly maxMs: number;
	readonly meanMs: number;
	readonly stdDevMs: number;
	readonly sampleCount: number;
}

export interface DurationMeasurement {
	readonly year: number;
	readonly coneLengthMeters: number;
	readonly restrictionMode: RestrictionMode;
	readonly profile: ProfileName;
	readonly algorithm: AlgorithmName;
	readonly stabilityLimit: number;
	readonly stage: StageName;
	readonly durationMs: number;
}

export interface AggregateComparisonRow {
	readonly kind: 'profile' | 'algorithm' | 'cpu';
	readonly stage: 'fused-cones' | 'intersections-debug-neighbor' | 'intersections-debug-face' | 'intersections-debug-tested' | 'final-cones';
	readonly restrictionMode: RestrictionMode;
	readonly profile: ComparisonProfileName;
	readonly otherProfile: ComparisonProfileName;
	readonly algorithm: AlgorithmName;
	readonly otherAlgorithm: AlgorithmName;
	readonly stabilityLimit: number;
	readonly otherStabilityLimit: number;
	readonly coneLengthMeters: number;
	readonly minAbs: number;
	readonly maxAbs: number;
	readonly meanAbs: number;
	readonly stdDevAbs: number;
	readonly sampleCount: number;
	readonly comparedSamples: number;
	readonly mismatchCount: number;
}

export interface ProfileDurationDeltaRow {
	readonly restrictionMode: RestrictionMode;
	readonly algorithm: AlgorithmName;
	readonly stabilityLimit: number;
	readonly stage: StageName;
	readonly coneLengthMeters: number;
	readonly webgl2MeanMs: number;
	readonly webgpuMeanMs: number;
	readonly deltaMeanMs: number;
	readonly deltaStdDevMs: number;
	readonly sampleCount: number;
}

export interface BenchmarkReport {
	readonly cityCount: number;
	readonly edgeCount: number;
	readonly yearCount: number;
	readonly years: readonly number[];
	readonly azimuthSampleCount: number;
	readonly sectorCount: number;
	readonly neighborLimit: number;
	readonly coneLengths: readonly number[];
	readonly attenuationRadians: number;
	readonly restrictionModes: readonly RestrictionMode[];
	readonly generatedAtIso: string;
	readonly runs: readonly RunSample[];
	readonly skippedErrors: readonly string[];
	readonly durationMeasurements: readonly DurationMeasurement[];
	readonly comparisons: readonly ComparisonSample[];
	readonly durationSummary: readonly AggregateDurationRow[];
	readonly comparisonSummary: readonly AggregateComparisonRow[];
	readonly profileDeltaSummary: readonly ProfileDurationDeltaRow[];
}

function average(values: readonly number[]): number {
	if (values.length === 0) return 0;
	return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function formatBytes(value: number): string {
	if (!Number.isFinite(value)) return 'n/a';
	if (value === 0) return '0 B';
	const abs = Math.abs(value);
	const units = ['B', 'KiB', 'MiB', 'GiB'];
	let unitIndex = 0;
	let scaled = abs;
	while (scaled >= 1024 && unitIndex < units.length - 1) {
		scaled /= 1024;
		unitIndex += 1;
	}
	const prefix = value < 0 ? '-' : '';
	return `${prefix}${scaled.toFixed(2)} ${units[unitIndex]}`;
}

function stdDev(values: readonly number[]): number {
	if (values.length === 0) return 0;
	const mean = average(values);
	const variance = average(values.map((value) => (value - mean) ** 2));
	return Math.sqrt(variance);
}

export function formatMs(value: number): string {
	return `${value.toLocaleString('en-US')} ms`;
}

export function formatNumber(value: number): string {
	return value.toLocaleString('en-US');
}

export interface NumericCompareOptions {
	readonly tolerance?: number;
	readonly relativeTolerance?: number;
}

export function compareNumericArrays(
	left: ArrayLike<number> | undefined | null,
	right: ArrayLike<number> | undefined | null,
	tolerance = 1e-5,
	options?: NumericCompareOptions,
): DiffStats {
	if (!left || !right) {
		return {
			sampleCount: 0,
			mismatchCount: 0,
			maxAbs: 0,
			meanAbs: 0,
			stdDevAbs: 0,
			firstMismatchIndex: null,
		};
	}
	if (left.length !== right.length) {
		throw new Error(`comparison length mismatch: ${left.length} !== ${right.length}`);
	}
	const relativeTolerance = options?.relativeTolerance ?? 0;
	let maxAbs = 0;
	let mismatchCount = 0;
	let firstMismatchIndex: number | null = null;
	const deltas: number[] = [];
	for (let index = 0; index < left.length; index += 1) {
		const leftValue = left[index] ?? 0;
		const rightValue = right[index] ?? 0;
		const delta = Math.abs(leftValue - rightValue);
		deltas.push(delta);
		if (delta > maxAbs) maxAbs = delta;
		const relativeScale = Math.max(Math.abs(leftValue), Math.abs(rightValue));
		if (delta > tolerance && delta > relativeTolerance * relativeScale) {
			mismatchCount += 1;
			if (firstMismatchIndex === null) firstMismatchIndex = index;
		}
	}
	return {
		sampleCount: left.length,
		mismatchCount,
		maxAbs,
		meanAbs: average(deltas),
		stdDevAbs: stdDev(deltas),
		firstMismatchIndex,
	};
}
export function groupDurations(runs: readonly RunSample[]): AggregateDurationRow[] {
	const buckets = new Map<string, number[]>();
	const meta = new Map<string, Omit<AggregateDurationRow, 'minMs' | 'maxMs' | 'meanMs' | 'stdDevMs' | 'sampleCount'>>();
	for (const run of runs) {
		for (const [stage, value] of Object.entries(run.stageDurations) as Array<[StageName, number]>) {
			const key = `${run.restrictionMode}|${run.profile}|${run.algorithm}|${run.stabilityLimit}|${stage}|${run.coneLengthMeters}`;
			const list = buckets.get(key) ?? [];
			list.push(value);
			buckets.set(key, list);
			meta.set(key, {
				restrictionMode: run.restrictionMode,
				profile: run.profile,
				algorithm: run.algorithm,
				stabilityLimit: run.stabilityLimit,
				stage,
				coneLengthMeters: run.coneLengthMeters,
			});
		}
	}
	return [...buckets.entries()].map(([key, values]) => {
		const info = meta.get(key)!;
		return {
			...info,
			minMs: Math.min(...values),
			maxMs: Math.max(...values),
			meanMs: average(values),
			stdDevMs: stdDev(values),
			sampleCount: values.length,
		};
	});
}

export function flattenDurations(runs: readonly RunSample[]): DurationMeasurement[] {
	const measurements: DurationMeasurement[] = [];
	for (const run of runs) {
		for (const [stage, durationMs] of Object.entries(run.stageDurations) as Array<[StageName, number]>) {
		measurements.push({
			year: run.year,
			coneLengthMeters: run.coneLengthMeters,
			restrictionMode: run.restrictionMode,
			profile: run.profile,
				algorithm: run.algorithm,
				stabilityLimit: run.stabilityLimit,
				stage,
				durationMs,
			});
		}
	}
	return measurements;
}

export function groupComparisons(comparisons: readonly ComparisonSample[]): AggregateComparisonRow[] {
	const buckets = new Map<string, { maxAbs: number[]; meanAbs: number[]; stdDevAbs: number[] }>();
	const mismatchBuckets = new Map<string, number>();
	const comparedBuckets = new Map<string, number>();
	const meta = new Map<string, Omit<AggregateComparisonRow, 'minAbs' | 'maxAbs' | 'meanAbs' | 'stdDevAbs' | 'sampleCount' | 'comparedSamples' | 'mismatchCount'>>();
	for (const comparison of comparisons) {
		const key = [
			comparison.restrictionMode,
			comparison.kind,
			comparison.stage,
			comparison.profile,
			comparison.otherProfile,
			comparison.algorithm,
			comparison.otherAlgorithm,
			comparison.stabilityLimit,
			comparison.otherStabilityLimit,
			comparison.coneLengthMeters,
		].join('|');
		const list = buckets.get(key) ?? { maxAbs: [], meanAbs: [], stdDevAbs: [] };
		list.maxAbs.push(comparison.stats.maxAbs);
		list.meanAbs.push(comparison.stats.meanAbs);
		list.stdDevAbs.push(comparison.stats.stdDevAbs);
		buckets.set(key, list);
		mismatchBuckets.set(key, (mismatchBuckets.get(key) ?? 0) + comparison.stats.mismatchCount);
		comparedBuckets.set(key, (comparedBuckets.get(key) ?? 0) + comparison.stats.sampleCount);
		meta.set(key, {
			restrictionMode: comparison.restrictionMode,
			kind: comparison.kind,
			stage: comparison.stage,
			profile: comparison.profile,
			otherProfile: comparison.otherProfile,
			algorithm: comparison.algorithm,
			otherAlgorithm: comparison.otherAlgorithm,
			stabilityLimit: comparison.stabilityLimit,
			otherStabilityLimit: comparison.otherStabilityLimit,
			coneLengthMeters: comparison.coneLengthMeters,
		});
	}
	return [...buckets.entries()].map(([key, values]) => {
		const info = meta.get(key)!;
		return {
			...info,
			minAbs: Math.min(...values.maxAbs),
			maxAbs: Math.max(...values.maxAbs),
			meanAbs: average(values.meanAbs),
			stdDevAbs: average(values.stdDevAbs),
			sampleCount: values.maxAbs.length,
			comparedSamples: comparedBuckets.get(key) ?? 0,
			mismatchCount: mismatchBuckets.get(key) ?? 0,
		};
	});
}

export function groupProfileDurationDeltas(runs: readonly RunSample[]): ProfileDurationDeltaRow[] {
	const buckets = new Map<string, { webgl2: number[]; webgpu: number[] }>();
	const meta = new Map<string, Omit<ProfileDurationDeltaRow, 'webgl2MeanMs' | 'webgpuMeanMs' | 'deltaMeanMs' | 'deltaStdDevMs' | 'sampleCount'>>();
	for (const run of runs) {
		if (run.profile !== 'webgl2' && run.profile !== 'webgpu') continue;
		for (const [stage, durationMs] of Object.entries(run.stageDurations) as Array<[StageName, number]>) {
			const key = `${run.restrictionMode}|${run.algorithm}|${run.stabilityLimit}|${stage}|${run.coneLengthMeters}`;
			const entry = buckets.get(key) ?? { webgl2: [], webgpu: [] };
			entry[run.profile].push(durationMs);
			buckets.set(key, entry);
			meta.set(key, {
				restrictionMode: run.restrictionMode,
				algorithm: run.algorithm,
				stabilityLimit: run.stabilityLimit,
				stage,
				coneLengthMeters: run.coneLengthMeters,
			});
		}
	}
	return [...buckets.entries()]
		.filter(([, entry]) => entry.webgl2.length > 0 && entry.webgpu.length > 0)
		.map(([key, entry]) => {
			const info = meta.get(key)!;
			return {
				...info,
				webgl2MeanMs: average(entry.webgl2),
				webgpuMeanMs: average(entry.webgpu),
				deltaMeanMs: average(entry.webgpu) - average(entry.webgl2),
				deltaStdDevMs: stdDev(entry.webgpu.map((value, index) => value - (entry.webgl2[index] ?? 0))),
				sampleCount: Math.min(entry.webgl2.length, entry.webgpu.length),
			};
		});
}
