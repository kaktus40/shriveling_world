import type { StaticTownPrecompute } from '$lib/domain/precompute';

export const PROFILE_NAMES = ['webgl2', 'webgpu'] as const;
export const ALGORITHM_NAMES = ['bidirectional', 'exhaustive'] as const;

export type ProfileName = typeof PROFILE_NAMES[number];
export type AlgorithmName = typeof ALGORITHM_NAMES[number];
export type StageName = 'pipeline-prepare' | 'alpha-precompute' | 'raw-cones' | 'intersections' | 'final-cones' | 'total';

export interface StageDurations {
	readonly pipelinePrepareMs: number;
	readonly alphaPrecomputeMs: number;
	readonly rawConesMs: number;
	readonly intersectionsMs: number;
	readonly finalConesMs: number;
	readonly totalMs: number;
}

export interface RunSample {
	readonly year: number;
	readonly coneLengthMeters: number;
	readonly profile: ProfileName;
	readonly algorithm: AlgorithmName;
	readonly stabilityLimit: number;
	readonly stageDurations: StageDurations;
	readonly rawConeCount: number;
	readonly intersectionCount: number;
	readonly finalGeometryCount: number;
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
	readonly kind: 'profile' | 'algorithm';
	readonly stage: 'raw-cones' | 'intersections' | 'intersections-debug-neighbor' | 'intersections-debug-face' | 'intersections-debug-tested' | 'final-cones';
	readonly year: number;
	readonly coneLengthMeters: number;
	readonly profile: ProfileName;
	readonly otherProfile: ProfileName;
	readonly algorithm: AlgorithmName;
	readonly otherAlgorithm: AlgorithmName;
	readonly stabilityLimit: number;
	readonly otherStabilityLimit: number;
	readonly stats: DiffStats;
}

export interface AggregateDurationRow {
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
	readonly profile: ProfileName;
	readonly algorithm: AlgorithmName;
	readonly stabilityLimit: number;
	readonly stage: StageName;
	readonly durationMs: number;
}

export interface AggregateComparisonRow {
	readonly kind: 'profile' | 'algorithm';
	readonly stage: 'raw-cones' | 'intersections' | 'intersections-debug-neighbor' | 'intersections-debug-face' | 'intersections-debug-tested' | 'final-cones';
	readonly profile: ProfileName;
	readonly otherProfile: ProfileName;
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
	readonly restrictionMode: string;
	readonly generatedAtIso: string;
	readonly runs: readonly RunSample[];
	readonly durationMeasurements: readonly DurationMeasurement[];
	readonly comparisons: readonly ComparisonSample[];
	readonly durationSummary: readonly AggregateDurationRow[];
	readonly comparisonSummary: readonly AggregateComparisonRow[];
}

function average(values: readonly number[]): number {
	if (values.length === 0) return 0;
	return values.reduce((sum, value) => sum + value, 0) / values.length;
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

export function compareNumericArrays(left: ArrayLike<number>, right: ArrayLike<number>, tolerance = 1e-5): DiffStats {
	if (left.length !== right.length) {
		throw new Error(`comparison length mismatch: ${left.length} !== ${right.length}`);
	}
	let maxAbs = 0;
	let mismatchCount = 0;
	let firstMismatchIndex: number | null = null;
	const deltas: number[] = [];
	for (let index = 0; index < left.length; index += 1) {
		const delta = Math.abs((left[index] ?? 0) - (right[index] ?? 0));
		deltas.push(delta);
		if (delta > maxAbs) maxAbs = delta;
		if (delta > tolerance) {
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

export function buildCompactPairInvariants(staticTown: StaticTownPrecompute, cityCount: number, neighborLimit: number): Float32Array {
	const compact = new Float32Array(cityCount * neighborLimit * 2);
	for (let cityA = 0; cityA < cityCount; cityA += 1) {
		const start = cityA * neighborLimit;
		for (let neighborIndex = 0; neighborIndex < neighborLimit; neighborIndex += 1) {
			const cityB = staticTown.overlapCandidates[start + neighborIndex];
			if (cityB === 0xffffffff) continue;
			const sourceOffset = (cityA * cityCount + cityB) * 4;
			compact[(start + neighborIndex) * 2] = staticTown.cityPairInvariants[sourceOffset] ?? 0;
			compact[(start + neighborIndex) * 2 + 1] = staticTown.cityPairInvariants[sourceOffset + 1] ?? 0;
		}
	}
	return compact;
}

export function groupDurations(runs: readonly RunSample[]): AggregateDurationRow[] {
	const buckets = new Map<string, number[]>();
	const meta = new Map<string, Omit<AggregateDurationRow, 'minMs' | 'maxMs' | 'meanMs' | 'stdDevMs' | 'sampleCount'>>();
	for (const run of runs) {
		for (const [stage, value] of Object.entries(run.stageDurations) as Array<[StageName, number]>) {
			const key = `${run.profile}|${run.algorithm}|${run.stabilityLimit}|${stage}|${run.coneLengthMeters}`;
			const list = buckets.get(key) ?? [];
			list.push(value);
			buckets.set(key, list);
			meta.set(key, {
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
	const buckets = new Map<string, number[]>();
	const meta = new Map<string, Omit<AggregateComparisonRow, 'minAbs' | 'maxAbs' | 'meanAbs' | 'stdDevAbs' | 'sampleCount'>>();
	for (const comparison of comparisons) {
		const key = [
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
		const list = buckets.get(key) ?? [];
		list.push(comparison.stats.maxAbs);
		buckets.set(key, list);
		meta.set(key, {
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
			minAbs: Math.min(...values),
			maxAbs: Math.max(...values),
			meanAbs: average(values),
			stdDevAbs: stdDev(values),
			sampleCount: values.length,
		};
	});
}

export function escapeHtml(value: string): string {
	return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function renderMarkdownReport(report: BenchmarkReport): string {
	const lines: string[] = [];
	lines.push('# Phase 2 Synthetic Cone Benchmark', '');
	lines.push('Cone-only benchmark on the synthetic 5000-city dataset. Dataset key is intentionally omitted from the report.', '');
	lines.push(`Cities: ${report.cityCount}`);
	lines.push(`Edges: ${report.edgeCount}`);
	lines.push(`Years: ${report.years.join(', ')}`);
	lines.push(`Azimuth samples: ${report.azimuthSampleCount}`);
	lines.push(`Sector count: ${report.sectorCount}`);
	lines.push(`Neighbor limit: ${report.neighborLimit}`);
	lines.push(`Cone lengths: ${report.coneLengths.join(', ')}`);
	lines.push(`Attenuation radians: ${report.attenuationRadians}`);
	lines.push(`Restriction mode: ${report.restrictionMode}`);
	lines.push(`Profiles: ${PROFILE_NAMES.join(', ')}`);
	lines.push(`Treatments: bidirectional SL32/50/180, exhaustive SL360`, '');
	lines.push('Note: each measured run is preceded by an unmeasured warmup pass; readbacks are executed for validation only and excluded from the timings.', '');

	lines.push('## Raw Samples', '');
	lines.push('| Year | Cone length | Profile | Algorithm | SL | Prep | Alpha | Raw cones | Intersections | Final cones | Total |');
	lines.push('| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
	for (const run of report.runs) {
		lines.push(`| ${run.year} | ${formatNumber(run.coneLengthMeters)} | ${run.profile} | ${run.algorithm} | ${run.stabilityLimit} | ${formatMs(run.stageDurations.pipelinePrepareMs)} | ${formatMs(run.stageDurations.alphaPrecomputeMs)} | ${formatMs(run.stageDurations.rawConesMs)} | ${formatMs(run.stageDurations.intersectionsMs)} | ${formatMs(run.stageDurations.finalConesMs)} | ${formatMs(run.stageDurations.totalMs)} |`);
	}

	lines.push('', '## Duration Summary', '');
	lines.push('| Profile | Algorithm | SL | Stage | Cone length | Min | Max | Mean | Std dev | Samples |');
	lines.push('| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
	for (const row of report.durationSummary) {
		lines.push(`| ${row.profile} | ${row.algorithm} | ${row.stabilityLimit} | ${row.stage} | ${formatNumber(row.coneLengthMeters)} | ${formatMs(row.minMs)} | ${formatMs(row.maxMs)} | ${formatMs(row.meanMs)} | ${formatMs(row.stdDevMs)} | ${row.sampleCount} |`);
	}

	lines.push('', '## Incoherence Summary', '');
	lines.push('| Kind | Stage | Profile | Other profile | Algorithm | Other algorithm | SL | Other SL | Cone length | Min abs | Max abs | Mean abs | Std dev | Samples |');
	lines.push('| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
	for (const row of report.comparisonSummary) {
		lines.push(`| ${row.kind} | ${row.stage} | ${row.profile} | ${row.otherProfile} | ${row.algorithm} | ${row.otherAlgorithm} | ${row.stabilityLimit} | ${row.otherStabilityLimit} | ${formatNumber(row.coneLengthMeters)} | ${row.minAbs.toExponential(3)} | ${row.maxAbs.toExponential(3)} | ${row.meanAbs.toExponential(3)} | ${row.stdDevAbs.toExponential(3)} | ${row.sampleCount} |`);
	}

	lines.push('', '## Worst Comparisons', '');
	for (const comparison of [...report.comparisons].sort((left, right) => right.stats.maxAbs - left.stats.maxAbs).slice(0, 20)) {
		lines.push(`- ${comparison.kind}/${comparison.stage} year=${comparison.year} cone=${formatNumber(comparison.coneLengthMeters)} profile=${comparison.profile} vs ${comparison.otherProfile} algo=${comparison.algorithm}(${comparison.stabilityLimit}) vs ${comparison.otherAlgorithm}(${comparison.otherStabilityLimit}) maxAbs=${comparison.stats.maxAbs.toExponential(3)} meanAbs=${comparison.stats.meanAbs.toExponential(3)} mismatches=${comparison.stats.mismatchCount}`);
	}

	return lines.join('\n');
}

export function renderHtmlReport(report: BenchmarkReport, markdown: string): string {
	return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Phase 2 Synthetic Cone Benchmark</title>
  <style>
    :root { color-scheme: dark; font-family: Inter, ui-sans-serif, system-ui, sans-serif; background: #081114; color: #e7f0ef; }
    body { margin: 0; padding: 24px; }
    main { max-width: 1400px; margin: 0 auto; }
    pre { white-space: pre-wrap; background: rgba(8, 18, 22, 0.94); border: 1px solid rgba(139, 173, 181, 0.2); border-radius: 16px; padding: 20px; overflow: auto; }
  </style>
</head>
<body>
  <main>
    <h1>Phase 2 Synthetic Cone Benchmark</h1>
    <p>${report.cityCount.toLocaleString('en-US')} cities, ${report.edgeCount.toLocaleString('en-US')} edges, ${report.years.length} years.</p>
    <pre>${escapeHtml(markdown)}</pre>
  </main>
</body>
</html>`;
}
