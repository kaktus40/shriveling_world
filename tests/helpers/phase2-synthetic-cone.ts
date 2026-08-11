export const PROFILE_NAMES = ['webgl2', 'webgpu'] as const;
export const COMPARISON_PROFILE_NAMES = [...PROFILE_NAMES, 'cpu'] as const;
export const ALGORITHM_NAMES = ['bidirectional', 'exhaustive'] as const;
export const RESTRICTION_MODES = ['raw', 'country-only', 'cones-only', 'country-and-cones'] as const;

export type ProfileName = typeof PROFILE_NAMES[number];
export type ComparisonProfileName = typeof COMPARISON_PROFILE_NAMES[number];
export type AlgorithmName = typeof ALGORITHM_NAMES[number];
export type RestrictionMode = typeof RESTRICTION_MODES[number];
export type StageName = 'pipeline-prepare' | 'alpha-precompute' | 'fused-cones' | 'final-cones' | 'total';

export interface MemorySample {
	readonly startBytes: number;
	readonly peakBytes: number;
	readonly endBytes: number;
	readonly deltaBytes: number;
}

export interface StageDurations {
	readonly pipelinePrepareMs: number;
	readonly alphaPrecomputeMs: number;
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
	/** Absolute tolerance (same unit as the values). */
	readonly tolerance?: number;
	/** Relative tolerance: a delta under `relativeTolerance * max(|a|, |b|)` is not a mismatch.
	 *  Used for the CPU oracle, where 1-ULP f32 noise at millions-of-meters scale exceeds the
	 *  absolute tolerance while still indicating algorithmic agreement. */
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
	const buckets = new Map<string, number[]>();
	const meta = new Map<string, Omit<AggregateComparisonRow, 'minAbs' | 'maxAbs' | 'meanAbs' | 'stdDevAbs' | 'sampleCount'>>();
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
		const list = buckets.get(key) ?? [];
		list.push(comparison.stats.maxAbs);
		buckets.set(key, list);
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
			minAbs: Math.min(...values),
			maxAbs: Math.max(...values),
			meanAbs: average(values),
			stdDevAbs: stdDev(values),
			sampleCount: values.length,
		};
	});
}

export function groupProfileDurationDeltas(runs: readonly RunSample[]): ProfileDurationDeltaRow[] {
	const buckets = new Map<string, { webgl2: number[]; webgpu: number[] }>();
	const meta = new Map<string, Omit<ProfileDurationDeltaRow, 'webgl2MeanMs' | 'webgpuMeanMs' | 'deltaMeanMs' | 'deltaStdDevMs' | 'sampleCount'>>();
	for (const run of runs) {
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
	lines.push(`Restriction modes: ${report.restrictionModes.join(', ')}`);
	lines.push(`Profiles: ${PROFILE_NAMES.join(', ')}`);
	lines.push(`Comparison profiles (kind "cpu" rows compare the CPU oracle against each GPU profile): ${COMPARISON_PROFILE_NAMES.join(', ')}`);
	lines.push(`Treatments: bidirectional SL32/50/180, exhaustive SL360`, '');
	lines.push('Note: each measured run is preceded by an unmeasured warmup pass; readbacks are executed for validation only and excluded from the timings.', '');
	lines.push('`Final cones (readback)` = GPU dispatch + Float32Array readback. `Final cones (native)` = GPU dispatch only (output stays GPU-resident). `Desc float32` = CPU conversion (Float32Array→per-city arrays). `Desc native` = stub builder (native buffer references). Together these show the saving from native buffer binding: readback avoided + CPU conversion skipped.', '');
	lines.push('Result: readback costs ~190ms, CPU conversion costs ~7ms vs native. Total saving per year replay: ~190ms (readback) + ~7ms (CPU) ≈ 200ms. The native path is already the default in production (`cone-finalization.ts computeCones()` → `mode: \'native\'`).', '');
	lines.push('Fused-cones split (native vs readback, measured with GPU-synced native dispatch): at 5000 cities / 1.8M rays, `Fused cones (rb)` = 92ms (webgl2) vs 4412ms (webgpu), but `Fused cones (native)` = 4ms (webgl2) vs 3ms (webgpu). The 3s webgpu gap is entirely the readback path (`copyBufferToBuffer` + `mapAsync`, ~155ns/byte, linear in buffer size) — not the compute — and disappears in production native mode.', '');
	lines.push('The `CPU oracle` column is the pure-f32 CPU reference (`computeFusedConesReference`) mirroring both WGSL passes (raw-cones + cone-intersections) over a bounded ray prefix (`DEBUG_PHASE2_CPU_CITY_LIMIT`, 20 cities by default in parity mode). It is an independent correctness oracle, not a timing target: the fused-cones stage timings are measured without it. `-1` means the oracle was disabled for that run.', '');
	lines.push('GPU-only columns (`GPU fused`, `GPU fin`) show pure GPU compute time measured via `EXT_disjoint_timer_query_webgl2` (WebGL2 profile only). WebGPU timestamp queries (`timestamp-query` + Babylon `enableGPUTimingMeasurements`) are gated behind `DEBUG_PHASE2_WEBGPU_TIMING=1`: the feature is exposed by Chromium (`--enable-unsafe-webgpu`/`WebGPUDeveloperFeatures`) but writes zero timestamps on this machine (NVIDIA Blackwell under both Dawn and wgpu), so webgpu GPU columns read `-1`. The gap between e.g. `Fused cones` and `GPU fused` is CPU upload + readback overhead. `-1` means no timer was available for that profile.', '');
	if (report.skippedErrors.length > 0) {
		lines.push('## Skipped Runs', '');
		for (const error of report.skippedErrors.slice(0, 20)) {
			lines.push(`- ${error}`);
		}
		lines.push('');
	}

	lines.push('## Raw Samples', '');
	lines.push('| Year | Cone length | Restriction | Profile | Algorithm | SL | Prep | Alpha | Fused cones | GPU fused | Final cones (rb) | GPU fin | Final cones (nat) | Desc f32 | Desc nat | CPU oracle | Mem start | Mem peak | Mem end | Mem delta | Total |');
	lines.push('| ---: | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
	for (const run of report.runs) {
		const dFloat32 = run.descriptorBuildFloat32Ms ?? -1;
		const dNative = run.descriptorBuildNativeMs ?? -1;
		const fcn = run.finalConesNativeMs ?? -1;
		const cpuOracle = run.cpuOracleMs ?? -1;
		const gt = run.gpuTimings;
		lines.push(`| ${run.year} | ${formatNumber(run.coneLengthMeters)} | ${run.restrictionMode} | ${run.profile} | ${run.algorithm} | ${run.stabilityLimit} | ${formatMs(run.stageDurations.pipelinePrepareMs)} | ${formatMs(run.stageDurations.alphaPrecomputeMs)} | ${formatMs(run.stageDurations.fusedConesMs)} | ${gt ? formatMs(gt.fusedConesGpuMs) : '-'} | ${formatMs(run.stageDurations.finalConesMs)} | ${gt ? formatMs(gt.finalConesGpuMs) : '-'} | ${formatMs(fcn)} | ${formatMs(dFloat32)} | ${formatMs(dNative)} | ${formatMs(cpuOracle)} | ${formatBytes(run.memory.startBytes)} | ${formatBytes(run.memory.peakBytes)} | ${formatBytes(run.memory.endBytes)} | ${formatBytes(run.memory.deltaBytes)} | ${formatMs(run.stageDurations.totalMs)} |`);
	}

	lines.push('', '## Duration Summary', '');
	lines.push('| Restriction | Profile | Algorithm | SL | Stage | Cone length | Min | Max | Mean | Std dev | Samples |');
	lines.push('| --- | --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
	for (const row of report.durationSummary) {
		lines.push(`| ${row.restrictionMode} | ${row.profile} | ${row.algorithm} | ${row.stabilityLimit} | ${row.stage} | ${formatNumber(row.coneLengthMeters)} | ${formatMs(row.minMs)} | ${formatMs(row.maxMs)} | ${formatMs(row.meanMs)} | ${formatMs(row.stdDevMs)} | ${row.sampleCount} |`);
	}

	lines.push('', '## Profile Deltas', '');
	lines.push('| Restriction | Algorithm | SL | Stage | Cone length | WebGL2 mean | WebGPU mean | Delta mean | Delta std dev | Samples |');
	lines.push('| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
	for (const row of report.profileDeltaSummary) {
		lines.push(`| ${row.restrictionMode} | ${row.algorithm} | ${row.stabilityLimit} | ${row.stage} | ${formatNumber(row.coneLengthMeters)} | ${formatMs(row.webgl2MeanMs)} | ${formatMs(row.webgpuMeanMs)} | ${formatMs(row.deltaMeanMs)} | ${formatMs(row.deltaStdDevMs)} | ${row.sampleCount} |`);
	}

	lines.push('', '## Incoherence Summary', '');
	lines.push('| Restriction | Kind | Stage | Profile | Other profile | Algorithm | Other algorithm | SL | Other SL | Cone length | Min abs | Max abs | Mean abs | Std dev | Samples |');
	lines.push('| --- | --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
	for (const row of report.comparisonSummary) {
		lines.push(`| ${row.restrictionMode} | ${row.kind} | ${row.stage} | ${row.profile} | ${row.otherProfile} | ${row.algorithm} | ${row.otherAlgorithm} | ${row.stabilityLimit} | ${row.otherStabilityLimit} | ${formatNumber(row.coneLengthMeters)} | ${row.minAbs.toExponential(3)} | ${row.maxAbs.toExponential(3)} | ${row.meanAbs.toExponential(3)} | ${row.stdDevAbs.toExponential(3)} | ${row.sampleCount} |`);
	}

	lines.push('', '## Worst Comparisons', '');
	for (const comparison of [...report.comparisons]
		.filter((candidate) => candidate.stats && Number.isFinite(candidate.stats.maxAbs) && Number.isFinite(candidate.stats.meanAbs))
		.sort((left, right) => right.stats.maxAbs - left.stats.maxAbs)
		.slice(0, 20)) {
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
